"use strict";
// El disco del paso «Instalar Trama» (pasos-nativo.js), sin Electron: lo prueba tests/disco-instalacion.test.js con carpetas
// temporales y un `fs` que simula los bloqueos de Windows.
//
// La carpeta de Trama (%LOCALAPPDATA%\trama\app, node, bin) NO es sólo de Trama: otros programas escriben ahí (un servidor MCP que
// lanzó alguien con `node` a secas y cwd en app\ crea app\logs\*.log y los tiene abiertos). Por eso el instalador sólo toca lo que
// trae su payload:
//   · cada archivo del payload se copia encima del que haya; nada más se copia, renombra ni borra;
//   · un archivo propio bloqueado (un .exe corriendo, un archivo abierto) se reintenta, y si sigue bloqueado se aparta
//     (`<nombre>.viejo-<marca>`, en la misma carpeta; Windows deja renombrar un .exe en uso) y se copia el nuevo; si es igual al del
//     instalador, se lo deja;
//   · lo que una instalación anterior instaló y esta ya no trae se borra (para eso queda `.trama-instalado.json` en cada carpeta,
//     con la lista de lo instalado); sin esa lista (primera vez) no se borra nada;
//   · lo apartado antes se borra cuando ya nadie lo usa.
// Todo con promesas: la copia corre en el proceso principal de Electron y una llamada síncrona deja la ventana sin responder.
// Nunca se toca ningún proceso ajeno. Lo que no se pudo reemplazar vuelve en `sinReemplazar`, para avisarlo con claridad.

const nodefs = require("node:fs");
const path = require("node:path");
const { promisify } = require("node:util");

const SUFIJO_VIEJO = ".viejo-";
const VIEJO = /^(.+)\.viejo-[A-Za-z0-9]+$/;
const MANIFIESTO = ".trama-instalado.json";
const CHUNK = 1024 * 1024;
const BLOQUEOS = new Set(["EPERM", "EBUSY", "EACCES", "ETXTBSY", "EMFILE"]);

/** Las operaciones de disco que se usan acá, con promesas, sobre las de callback de `fs` (es lo que original-fs deja sin parchear). */
function opsDe(fs) {
  const ops = {};
  for (const n of ["stat", "open", "read", "close", "readdir", "mkdir", "copyFile", "rename", "unlink", "rmdir", "readFile", "writeFile"]) ops[n] = promisify(fs[n]);
  return ops;
}

/** ¿Son iguales, byte a byte, estos dos archivos? Falso si alguno no existe o no se puede leer. */
async function mismoArchivo(a, b, fs = nodefs) {
  const ops = opsDe(fs);
  let fa = null;
  let fb = null;
  try {
    const [sa, sb] = await Promise.all([ops.stat(a), ops.stat(b)]);
    if (!sa.isFile() || !sb.isFile() || sa.size !== sb.size) return false;
    fa = await ops.open(a, "r");
    fb = await ops.open(b, "r");
    const ba = Buffer.alloc(CHUNK);
    const bb = Buffer.alloc(CHUNK);
    for (;;) {
      const { bytesRead: na } = await ops.read(fa, ba, 0, CHUNK, null);
      const { bytesRead: nb } = await ops.read(fb, bb, 0, CHUNK, null);
      if (na !== nb) return false;
      if (na === 0) return true;
      if (!ba.subarray(0, na).equals(bb.subarray(0, nb))) return false;
    }
  } catch {
    return false;
  } finally {
    for (const f of [fa, fb]) if (f !== null) await ops.close(f).catch(() => {});
  }
}

const pausa = (ms) => new Promise((r) => setTimeout(r, ms));

/** Los archivos (no carpetas) bajo `dir`, con su ruta relativa y «/» de separador. */
async function archivosDe(dir, ops, rel = "") {
  const sale = [];
  for (const n of await ops.readdir(path.join(dir, rel), { withFileTypes: true })) {
    const r = rel ? `${rel}/${n.name}` : n.name;
    if (n.isDirectory()) sale.push(...(await archivosDe(dir, ops, r)));
    else sale.push(r);
  }
  return sale;
}

/** Lo que hay para copiar en `dir`: {archivos: [{rel, bytes}], bytes}. Con esto se sabe el total antes de empezar (el avance). */
async function medir(dir, fs = nodefs) {
  const ops = opsDe(fs);
  const archivos = [];
  let bytes = 0;
  for (const rel of await archivosDe(dir, ops)) {
    const { size } = await ops.stat(path.join(dir, ...rel.split("/")));
    archivos.push({ rel, bytes: size });
    bytes += size;
  }
  return { archivos, bytes };
}

async function leerManifiesto(a, ops) {
  try {
    const j = JSON.parse(await ops.readFile(path.join(a, MANIFIESTO), "utf8"));
    return Array.isArray(j?.archivos) ? j.archivos.filter((x) => typeof x === "string" && x && !x.includes("..")) : null;
  } catch {
    return null;
  }
}

/**
 * Copia el archivo `origen` a `destino`. Devuelve null si quedó, "apartado" si hubo que apartar el viejo, "igual" si el que estaba ya
 * era igual y estaba en uso, o el error si no se pudo.
 */
async function copiarArchivo(origen, destino, marca, o) {
  const { ops, reintentos, esperar } = o;
  let e = null;
  for (let i = 0; i <= reintentos; i++) {
    try {
      await ops.copyFile(origen, destino);
      return null;
    } catch (err) {
      e = err;
      if (!BLOQUEOS.has(err.code)) break;
      if (i < reintentos) await esperar(150 * (i + 1));
    }
  }
  if (!BLOQUEOS.has(e.code)) return e;
  if (await mismoArchivo(origen, destino, o.fs)) return "igual";
  const aparte = `${destino}${SUFIJO_VIEJO}${marca}`;
  try {
    await ops.rename(destino, aparte);
  } catch {
    return e; // ni siquiera se deja apartar: lo tiene abierto alguien sin permitir renombrar
  }
  try {
    await ops.copyFile(origen, destino);
    o.apartados.push(aparte);
    return "apartado";
  } catch (err) {
    await ops.rename(aparte, destino).catch(() => {}); // si falla queda apartado: el próximo intento lo ve
    return err;
  }
}

/**
 * Instala la carpeta del payload `de` en `a`: copia cada archivo suyo encima y nada más (ver arriba). `medida` es la de `medir(de)`, si
 * ya se tiene; `alAvanzar(bytes)` se llama por cada archivo terminado, con lo que pesa.
 * Si se corta por la mitad no hay nada que deshacer: volver a llamarla copia todo de nuevo (la lista de lo instalado se escribe al final,
 * así que sigue siendo la de la versión anterior y lo que sobra se quita igual).
 * Devuelve {copiados, apartados: [ruta], sinReemplazar: [{ruta, motivo}], quitados}.
 */
async function instalarCarpeta(de, a, { marca, fs = nodefs, reintentos = 2, esperar = pausa, medida = null, alAvanzar = () => {} } = {}) {
  const ops = opsDe(fs);
  const { archivos } = medida ?? (await medir(de, fs));
  const nuevos = archivos.map((x) => x.rel);
  const previos = await leerManifiesto(a, ops);
  const o = { fs, ops, reintentos, esperar, apartados: [] };
  const sinReemplazar = [];
  let copiados = 0;
  await ops.mkdir(a, { recursive: true });
  for (const { rel, bytes } of archivos) {
    const destino = path.join(a, ...rel.split("/"));
    let r;
    try {
      await ops.mkdir(path.dirname(destino), { recursive: true });
      r = await copiarArchivo(path.join(de, ...rel.split("/")), destino, marca, o);
    } catch (e) {
      r = e;
    }
    if (r instanceof Error) sinReemplazar.push({ ruta: destino, motivo: r.code || r.message });
    else copiados++;
    alAvanzar(bytes);
  }
  // Lo que instaló una versión anterior y ésta ya no trae.
  const conjunto = new Set(nuevos);
  let quitados = 0;
  const sobrantes = (previos || []).filter((r) => !conjunto.has(r));
  for (const rel of sobrantes) {
    const destino = path.join(a, ...rel.split("/"));
    try {
      await ops.unlink(destino);
      quitados++;
    } catch (e) {
      if (e.code === "ENOENT") continue;
      try { await ops.rename(destino, `${destino}${SUFIJO_VIEJO}${marca}`); quitados++; } catch { /* en uso: queda, no estorba */ }
    }
    for (let d = path.dirname(destino); d !== path.resolve(a) && d.startsWith(path.resolve(a)); d = path.dirname(d))
      try { await ops.rmdir(d); } catch { break; }
  }
  await limpiarViejos(a, new Set([...nuevos, ...sobrantes]), ops);
  try {
    await ops.writeFile(path.join(a, MANIFIESTO), JSON.stringify({ archivos: nuevos }));
  } catch { /* sin la lista, la próxima vez no se borra nada: nunca de más */ }
  return { copiados, apartados: o.apartados, sinReemplazar, quitados };
}

/** Borra lo que una instalación anterior apartó (`<archivo propio>.viejo-*`) y ya nadie usa. Un `.viejo-` ajeno no se toca. */
async function limpiarViejos(a, propios, ops) {
  const dirs = new Set([""]);
  for (const r of propios) {
    const i = r.lastIndexOf("/");
    if (i > 0) dirs.add(r.slice(0, i));
  }
  for (const d of dirs) {
    let nombres;
    try {
      nombres = await ops.readdir(path.join(a, ...d.split("/").filter(Boolean)));
    } catch {
      continue;
    }
    for (const n of nombres) {
      const m = VIEJO.exec(n);
      if (!m || !propios.has(d ? `${d}/${m[1]}` : m[1])) continue;
      await ops.unlink(path.join(a, ...d.split("/").filter(Boolean), n)).catch(() => {}); // sigue corriendo: se borra otro día
    }
  }
}

module.exports = { mismoArchivo, medir, instalarCarpeta, BLOQUEOS, MANIFIESTO, SUFIJO_VIEJO };
