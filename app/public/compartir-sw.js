// El menú Compartir de Android: el manifest (`share_target`) manda un POST a `./compartir` y esto lo ataja, guarda lo recibido en el
// celular (IndexedDB) y redirige a la app, que pregunta en qué chat ponerlo (src/compartir/).
// NO cachea nada ni toca ningún otro pedido: la página, los eventos y el /rpc van a la red como si este archivo no existiera, así que
// actualizar Trama se ve al instante. Lo prueban tests/compartir.test.ts y scripts/prueba-compartir.mjs.
"use strict";

const BASE = "trama-compartido";
const ALMACEN = "pendiente";
/** Cuántos compartidos sin ubicar se guardan a la vez: uno nuevo no pisa a los de antes. */
const PENDIENTES_MAX = 5;
// Los topes: los mismos de src/compartir/logica.ts y electron/imagenes.ts (lo controla el test).
const VIVE_MS = 3600000;
const TOPE_ARCHIVOS = 20;
const TOPE_ARCHIVO = 25 * 1024 * 1024;
/** Una foto puede pesar más: la app la achica antes de ponerla en la caja. */
const TOPE_IMAGEN = 50 * 1024 * 1024;
const TOPE_TOTAL = 100 * 1024 * 1024;
/** Un video también puede pesar más (la app lo achica): hasta el total. */
const TOPE_VIDEO = TOPE_TOTAL;
const TOPE_TEXTO = 100000;
/** El envío entero: los archivos, los textos y las cabeceras de cada parte. Pasado esto se deja de leer. */
const TOPE_ENVIO = TOPE_TOTAL + 2 * 1024 * 1024;
/** Desde este Chrome, Android manda lo compartido a nombre de la propia app (`Origin`); antes lo mandaba con `Origin: null`. */
const CHROME_CON_ORIGEN = 156;
const ESPERA_MOTOR_MS = 6000;

// Lo que se ve sin la app (la PC no contesta): los mismos textos que `compartir.*` de src/i18n (lo controla el test).
const TEXTOS = {
  es: {
    "compartir.sinMotor": "La PC no contesta. Lo que compartiste quedó guardado en el celular: abrí Trama antes de una hora y vas a poder elegir el chat.",
    "compartir.sinSesion": "Todavía no abriste sesión. Lo que compartiste quedó guardado en el celular: entrá a Trama antes de una hora y vas a poder elegir el chat.",
    "compartir.noSePudo": "No se pudo guardar lo que compartiste. Probá de nuevo.",
    "compartir.reintentar": "Abrir Trama",
    "compartir.ajeno": "No se guardó nada: esto no vino del menú Compartir del celular.",
    "compartir.muyGrande": "No se guardó nada: es demasiado grande. El tope son 100 MB.",
    "compartir.lleno": "No se guardó: hay demasiadas cosas compartidas sin ubicar. Abrí Trama, elegí un chat o descartalas, y compartí de nuevo.",
  },
  en: {
    "compartir.sinMotor": "Your computer is not answering. What you shared is saved on this phone: open Trama within an hour and you can pick the chat.",
    "compartir.sinSesion": "You are not signed in yet. What you shared is saved on this phone: sign in to Trama within an hour and you can pick the chat.",
    "compartir.noSePudo": "What you shared could not be saved. Try again.",
    "compartir.reintentar": "Open Trama",
    "compartir.ajeno": "Nothing was saved: this did not come from the phone's Share menu.",
    "compartir.muyGrande": "Nothing was saved: it is too large. The limit is 100 MB.",
    "compartir.lleno": "Not saved: too many shared things are waiting. Open Trama, pick a chat or discard them, and share again.",
  },
};

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(Promise.all([self.clients.claim(), vencer().catch(() => {})])));

// Lo vencido se borra cada vez que el navegador despierta este archivo y en cada visita a Trama, sin esperar a que la app abra. Si en
// esa hora no se entra ni se comparte nada, queda en el celular hasta la próxima vez: un service worker no tiene reloj propio.
vencer().catch(() => {});

self.addEventListener("fetch", (e) => {
  if (e.request.mode === "navigate") e.waitUntil(vencer().catch(() => {}));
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
    else if (f.size > (tipo.startsWith("image/") ? TOPE_IMAGEN : tipo.startsWith("video/") ? TOPE_VIDEO : TOPE_ARCHIVO) || total + f.size > TOPE_TOTAL) rechazados.push({ nombre, motivo: "grande" });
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
  for (const c of await con("readonly", (s) => s.getAll())) if (!(Date.now() - c.cuando < VIVE_MS)) await con("readwrite", (s) => s.delete(c.id));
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

/**
 * Lo que se reconoce como de otro sitio. Con Chrome `CHROME_CON_ORIGEN` o más nuevo alcanza el `Origin`: el menú Compartir manda el de la
 * app y cualquier página ajena manda el suyo o `null` (con `no-referrer` o `sandbox`). En navegadores anteriores o distintos el menú
 * Compartir también manda `null`, así que ahí esas dos páginas NO se distinguen: lo que dejen se ve en la hoja antes de elegir, se puede
 * descartar, no pisa lo pendiente y no se manda solo. `Sec-Fetch-Site` no sirve acá: el navegador no se lo muestra a un service worker.
 */
function ajeno(pedido) {
  const referente = pedido.referrer;
  if (referente && referente !== "about:client" && !referente.startsWith(self.registration.scope)) return true;
  const origen = pedido.headers.get("origin");
  if (origen === new URL(self.registration.scope).origin) return false;
  if (origen && origen !== "null") return true;
  const chrome = self.navigator.userAgentData?.brands?.find((b) => b.brand === "Google Chrome");
  return Number(chrome?.version) >= CHROME_CON_ORIGEN;
}

/** El formulario, leído de a pedazos: apenas pasa `TOPE_ENVIO` se corta, sin juntar el resto en memoria (`null`). */
async function formulario(pedido) {
  let leidos = 0;
  let pasado = false;
  const corte = new TransformStream({
    transform(pedazo, salida) {
      leidos += pedazo.byteLength;
      if (leidos <= TOPE_ENVIO) return salida.enqueue(pedazo);
      pasado = true;
      salida.error(new Error("muy grande"));
    },
  });
  try {
    return await new Response(pedido.body.pipeThrough(corte), { headers: { "content-type": pedido.headers.get("content-type") } }).formData();
  } catch (e) {
    if (pasado) return null;
    throw e;
  }
}

async function recibir(pedido) {
  if (ajeno(pedido)) return aviso("compartir.ajeno");
  try {
    const forma = await formulario(pedido);
    if (!forma) return aviso("compartir.muyGrande");
    const c = armar(forma, Date.now());
    if (c) {
      await vencer();
      if ((await con("readonly", (s) => s.count())) >= PENDIENTES_MAX) return aviso("compartir.lleno");
      c.id = `${c.cuando}-${Math.random().toString(36).slice(2, 10)}`;
      await con("readwrite", (s) => s.put(c, c.id));
    }
  } catch {
    return aviso("compartir.noSePudo");
  }
  const falta = await motor();
  return falta ? aviso(falta) : Response.redirect(self.registration.scope, 303);
}
