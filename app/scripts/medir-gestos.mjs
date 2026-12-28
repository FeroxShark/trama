// Cuánto tiempo se ve cada gesto de la escena en un chat real, antes y después (de sólo lectura: no copia ni escribe nada del
// transcript, sólo imprime porcentajes y cuentas).
//   node scripts/medir-gestos.mjs <transcript.jsonl> [...] [--antes=<commit>] [--tps=100]
// Arma la línea de tiempo del transcript y la pasa por `armarTrabajando` y la cola del mínimo en pantalla de las dos versiones.
// Lo que el transcript no trae y acá se supone: cuándo empezó cada bloque (se estima por su largo, a `--tps` tokens por segundo;
// lo que sobra del hueco es esperar a la API) y que no hubo pedidos de permiso. Cada hueco se corta en 10 minutos.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const app = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const args = process.argv.slice(2);
const opcion = (n, d) => args.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? d;
const antes = opcion("antes", "2369cc83");
const tps = Number(opcion("tps", "100"));
const archivos = args.filter((a) => !a.startsWith("--"));
if (!archivos.length) {
  console.error("uso: node scripts/medir-gestos.mjs <transcript.jsonl> [...] [--antes=<commit>] [--tps=100]");
  process.exit(2);
}
const TOPE_HUECO = 600_000;

async function cargar(raiz) {
  const de = (r) => import(pathToFileURL(path.join(raiz, r)).href);
  return {
    ...(await de("src/hilo/trabajando.ts")),
    ...(await de("src/hilo/logo-trabaja-logica.ts")),
    detalleHace: (await de("electron/lider-arma.ts")).detalleHace,
  };
}

/** El árbol de `app/` de un commit, suelto en una carpeta temporal. */
function versionDe(ref) {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "medir-gestos-"));
  const repo = path.dirname(app);
  const tar = execFileSync("git", ["archive", ref, "app/src", "app/electron", "app/package.json"], { cwd: repo, maxBuffer: 1 << 29, windowsHide: true });
  execFileSync("tar", ["-x", "-C", tmp], { input: tar, windowsHide: true });
  symlinkSync(path.join(app, "node_modules"), path.join(tmp, "app", "node_modules"), "junction");
  return { raiz: path.join(tmp, "app"), borrar: () => rmSync(tmp, { recursive: true, force: true }) };
}

const textoDe = (c) => (typeof c === "string" ? c : Array.isArray(c) ? c.map((b) => (b?.type === "text" ? b.text : "")).join("\n") : "");

/** Los tramos de un transcript: `{ ms, hace, pasos, salida }`; `ms === null` marca el comienzo de un turno. */
function tramos(archivo, detalleHace) {
  const salen = [];
  let t = null; // fin del último renglón del turno en marcha
  let pasos = [];
  let salidas = [];
  const pidiendo = { que: "pidiendo", nombre: null, detalle: null };
  let hace = pidiendo;
  const tramo = (hasta, h = hace) => {
    const ms = Math.min(TOPE_HUECO, hasta - t);
    if (ms > 0) salen.push({ ms, hace: h, pasos: [...pasos], salidas: salidas.splice(0) });
    t = hasta;
  };
  for (const linea of readFileSync(archivo, "utf8").split("\n")) {
    let o;
    try {
      o = JSON.parse(linea);
    } catch {
      continue;
    }
    if (o.isSidechain || o.isMeta || o.isCompactSummary || !o.message) continue;
    const ts = Date.parse(o.timestamp);
    const c = o.message.content;
    if (o.type === "user") {
      const resultados = Array.isArray(c) ? c.filter((b) => b.type === "tool_result") : [];
      if (resultados.length) {
        if (t === null) continue;
        tramo(ts);
        for (const r of resultados) {
          const i = pasos.findIndex((p) => p.id === r.tool_use_id);
          if (i < 0) continue;
          const salida = textoDe(r.content);
          pasos[i] = { ...pasos[i], resultado: { texto: salida.slice(0, 4000), error: !!r.is_error } };
          if (pasos[i].nombre === "Bash") salidas.push({ tipo: "salida", id: r.tool_use_id, lineas: salida.split("\n").slice(-12), error: !!r.is_error });
        }
        hace = pidiendo;
      } else if (textoDe(c).startsWith("[Request interrupted")) {
        if (t !== null) tramo(ts);
        t = null;
      } else {
        t = ts;
        pasos = [];
        hace = pidiendo;
        salen.push({ ms: null });
      }
    } else if (o.type === "assistant" && t !== null && Array.isArray(c)) {
      for (const b of c) {
        const largo = (b.type === "text" ? b.text : b.type === "thinking" ? b.thinking : JSON.stringify(b.input ?? {}))?.length ?? 0;
        const escribir = Math.min(Math.max(0, ts - t), (largo / 4 / tps) * 1000);
        if (b.type === "thinking") tramo(ts, { que: "pensando", nombre: null, detalle: null });
        else if (b.type === "text") {
          tramo(ts - escribir);
          tramo(ts, { que: "escribiendo", nombre: null, detalle: null });
        } else if (b.type === "tool_use") {
          // Mientras escribe la llamada sólo se sabe el nombre; con el mensaje entero, también el detalle.
          tramo(ts - escribir);
          tramo(ts, { que: "herramienta", nombre: b.name, detalle: null });
          pasos.push({ id: b.id, nombre: b.name, entrada: b.input ?? {}, resultado: null });
          hace = { que: "herramienta", nombre: b.name, ...detalleHace(b.name, b.input) };
        }
      }
      if (o.message.stop_reason === "end_turn") t = null;
    }
  }
  return salen;
}

/** Tiempo (ms) y veces que entra cada escena, con la cola del mínimo en pantalla de esa versión. */
function medir(v, lista) {
  const ms = {};
  const veces = {};
  let cola = null;
  let ahora = 0;
  let memoria = v.sinTrabajo;
  const sumar = (hasta) => {
    ms[cola.visible.estado] = (ms[cola.visible.estado] ?? 0) + (hasta - ahora);
    ahora = hasta;
  };
  const contar = (previa) => {
    if (cola.visible.estado !== previa) veces[cola.visible.estado] = (veces[cola.visible.estado] ?? 0) + 1;
  };
  for (const x of lista) {
    if (x.ms === null) {
      cola = null;
      memoria = v.sinTrabajo;
      continue;
    }
    for (const s of x.salidas) memoria = v.aplicarTrabajo(memoria, s);
    const datos = v.armarTrabajando({ ahora, desde: 1, fin: null, hace: x.hace, memoria, pasos: x.pasos, pedido: null, techo: { workers: [], cerrados: [] }, corridas: [] });
    if (!datos) continue;
    if (!cola) {
      cola = v.colaInicial(datos, ahora);
      contar(null);
    } else {
      const previa = cola.visible.estado;
      cola = v.recibir(cola, datos, ahora);
      contar(previa);
    }
    const fin = ahora + x.ms;
    const falta = v.falta(cola, ahora);
    if (falta !== null && ahora + falta < fin) {
      sumar(ahora + falta);
      const previa = cola.visible.estado;
      cola = v.avanzar(cola, ahora);
      contar(previa);
    }
    sumar(fin);
  }
  return { ms, veces };
}

const vieja = versionDe(antes);
try {
  const versiones = [await cargar(vieja.raiz), await cargar(app)];
  const res = versiones.map((v) => {
    const total = { ms: {}, veces: {} };
    for (const a of archivos) {
      const r = medir(v, tramos(a, v.detalleHace));
      for (const k of ["ms", "veces"]) for (const [e, n] of Object.entries(r[k])) total[k][e] = (total[k][e] ?? 0) + n;
    }
    return total;
  });
  const suma = res.map((r) => Object.values(r.ms).reduce((a, b) => a + b, 0));
  const estados = [...new Set(res.flatMap((r) => Object.keys(r.ms)))].sort((a, b) => (res[1].ms[b] ?? 0) - (res[1].ms[a] ?? 0));
  console.log(`${archivos.length} transcript(s), ${Math.round(suma[1] / 60000)} min de turnos, antes = ${antes}, ${tps} tokens/s`);
  console.log("gesto         % antes  % después  veces antes  veces después");
  for (const e of estados)
    console.log(
      `${e.padEnd(13)}${((100 * (res[0].ms[e] ?? 0)) / suma[0]).toFixed(1).padStart(8)}${((100 * (res[1].ms[e] ?? 0)) / suma[1]).toFixed(1).padStart(11)}${String(res[0].veces[e] ?? 0).padStart(13)}${String(res[1].veces[e] ?? 0).padStart(15)}`,
    );
} finally {
  vieja.borrar();
}
