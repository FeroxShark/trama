// El menú Compartir de Android: el manifest (`share_target`) manda un POST a `./compartir` y esto lo ataja, guarda lo recibido en el
// celular (IndexedDB) y redirige a la app, que pregunta en qué chat ponerlo (src/compartir/).
// NO cachea nada ni toca ningún otro pedido: la página, los eventos y el /rpc van a la red como si este archivo no existiera, así que
// actualizar Trama se ve al instante. Lo prueban tests/compartir.test.ts y scripts/prueba-compartir.mjs.
"use strict";

const BASE = "trama-compartido";
const ALMACEN = "pendiente";
const CLAVE = "ultimo";
// Los topes: los mismos de src/compartir/logica.ts y electron/imagenes.ts (lo controla el test).
const VIVE_MS = 3600000;
const TOPE_ARCHIVOS = 20;
const TOPE_ARCHIVO = 25 * 1024 * 1024;
/** Una foto puede pesar más: la app la achica antes de ponerla en la caja. */
const TOPE_IMAGEN = 50 * 1024 * 1024;
const TOPE_TOTAL = 100 * 1024 * 1024;
const TOPE_TEXTO = 100000;
const ESPERA_MOTOR_MS = 6000;

// Lo que se ve sin la app (la PC no contesta): los mismos textos que `compartir.*` de src/i18n (lo controla el test).
const TEXTOS = {
  es: {
    "compartir.sinMotor": "La PC no contesta. Lo que compartiste quedó guardado en el celular: abrí Trama antes de una hora y vas a poder elegir el chat.",
    "compartir.sinSesion": "Todavía no abriste sesión. Lo que compartiste quedó guardado en el celular: entrá a Trama antes de una hora y vas a poder elegir el chat.",
    "compartir.noSePudo": "No se pudo guardar lo que compartiste. Probá de nuevo.",
    "compartir.reintentar": "Abrir Trama",
  },
  en: {
    "compartir.sinMotor": "Your computer is not answering. What you shared is saved on this phone: open Trama within an hour and you can pick the chat.",
    "compartir.sinSesion": "You are not signed in yet. What you shared is saved on this phone: sign in to Trama within an hour and you can pick the chat.",
    "compartir.noSePudo": "What you shared could not be saved. Try again.",
    "compartir.reintentar": "Open Trama",
  },
};

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(Promise.all([self.clients.claim(), vencer().catch(() => {})])));

self.addEventListener("fetch", (e) => {
  const destino = new URL("compartir", self.registration.scope);
  const url = new URL(e.request.url);
  // Todo lo demás pasa de largo: sin `respondWith`, el navegador lo pide como siempre.
  if (e.request.method !== "POST" || url.origin !== destino.origin || url.pathname !== destino.pathname) return;
  e.respondWith(recibir(e.request));
});

/** Sin barras, sin caracteres de control ni de los que dan vuelta el texto, sin puntos adelante y con un largo razonable. */
function nombreLimpio(nombre) {
  const n = String(nombre || "")
    .split(/[\\/]/)
    .pop()
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069<>:"|?*]/g, "")
    .replace(/^[.\s]+|\s+$/g, "");
  if (!n) return "archivo";
  if (n.length <= 120) return n;
  const ext = /\.[^.]{1,12}$/.exec(n);
  return n.slice(0, 120 - (ext ? ext[0].length : 0)) + (ext ? ext[0] : "");
}

/** Lo que llegó en el formulario, con los topes puestos. */
function armar(forma, ahora) {
  let cortado = false;
  const texto = (k) => {
    const v = forma.get(k);
    if (typeof v !== "string") return "";
    if (v.length <= TOPE_TEXTO) return v;
    cortado = true;
    return v.slice(0, TOPE_TEXTO);
  };
  const archivos = [];
  const rechazados = [];
  let total = 0;
  for (const f of forma.getAll("archivos")) {
    if (typeof f === "string" || !f || !f.size) continue;
    const nombre = nombreLimpio(f.name);
    const tipo = String(f.type || "").slice(0, 100);
    if (archivos.length >= TOPE_ARCHIVOS) rechazados.push({ nombre, motivo: "muchos" });
    else if (f.size > (tipo.startsWith("image/") ? TOPE_IMAGEN : TOPE_ARCHIVO) || total + f.size > TOPE_TOTAL) rechazados.push({ nombre, motivo: "grande" });
    else {
      total += f.size;
      archivos.push({ nombre, tipo, datos: f });
    }
  }
  const c = { cuando: ahora, titulo: texto("titulo"), texto: texto("texto"), url: texto("url"), archivos, rechazados: rechazados.slice(0, TOPE_ARCHIVOS), cortado };
  return c.titulo || c.texto || c.url || archivos.length || rechazados.length ? c : null;
}

function abrirBase() {
  return new Promise((ok, mal) => {
    const p = indexedDB.open(BASE, 1);
    p.onupgradeneeded = () => p.result.createObjectStore(ALMACEN);
    p.onsuccess = () => ok(p.result);
    p.onerror = () => mal(p.error);
  });
}

/** Una operación sobre lo guardado, resuelta cuando la transacción quedó escrita. */
async function con(modo, hacer) {
  const db = await abrirBase();
  try {
    return await new Promise((ok, mal) => {
      const tx = db.transaction(ALMACEN, modo);
      const r = hacer(tx.objectStore(ALMACEN));
      tx.oncomplete = () => ok(r.result);
      tx.onerror = tx.onabort = () => mal(tx.error);
    });
  } finally {
    db.close();
  }
}

/** Borra lo que nadie usó en una hora. */
async function vencer() {
  const c = await con("readonly", (s) => s.get(CLAVE));
  if (c && !(Date.now() - c.cuando < VIVE_MS)) await con("readwrite", (s) => s.delete(CLAVE));
}

/** Si la PC está y deja entrar: `null` (sí), `"compartir.sinSesion"` o `"compartir.sinMotor"`. */
async function motor() {
  const corte = new AbortController();
  const reloj = setTimeout(() => corte.abort(), ESPERA_MOTOR_MS);
  try {
    const r = await fetch(new URL("favicon.svg", self.registration.scope), { cache: "no-store", signal: corte.signal });
    return r.ok ? null : r.status === 401 || r.status === 403 ? "compartir.sinSesion" : "compartir.sinMotor";
  } catch {
    return "compartir.sinMotor";
  } finally {
    clearTimeout(reloj);
  }
}

/** La página mínima para cuando la app no se puede abrir: sólo texto fijo, nada de lo compartido. */
function aviso(clave) {
  const idioma = /^es/i.test(self.navigator.language || "") ? "es" : "en";
  const t = TEXTOS[idioma];
  return new Response(
    `<!doctype html><html lang="${idioma}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark light"><title>Trama</title></head>` +
      `<body style="font:1.1rem/1.5 system-ui,sans-serif;margin:20vh auto;max-width:30rem;padding:0 1.5rem"><h1>Trama</h1><p>${t[clave]}</p>` +
      `<p><a href="${self.registration.scope}">${t["compartir.reintentar"]}</a></p></body></html>`,
    { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } },
  );
}

async function recibir(pedido) {
  const inicio = self.registration.scope;
  // El menú Compartir no tiene página de origen: un formulario de otro sitio sí, y no se guarda nada.
  if (pedido.referrer && pedido.referrer !== "about:client" && !pedido.referrer.startsWith(inicio)) return Response.redirect(inicio, 303);
  try {
    const c = armar(await pedido.formData(), Date.now());
    // Lo de antes sin usar se reemplaza: queda sólo lo último que se compartió.
    if (c) await con("readwrite", (s) => s.put(c, CLAVE));
  } catch {
    return aviso("compartir.noSePudo");
  }
  const falta = await motor();
  return falta ? aviso(falta) : Response.redirect(inicio, 303);
}
