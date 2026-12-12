#!/usr/bin/env node
// Busca un canario fuera de la bóveda sin mostrar el texto encontrado.
import { spawnSync } from "node:child_process";
import { closeSync, constants, fstatSync, openSync, readSync, readdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const MAX_BYTES = 64 * 1024 * 1024;
// O_PATH de Linux fija la entrada sin abrir su contenido, incluso si cambió de tipo.
const SOLO_RUTA = 0o10000000 | constants.O_NOFOLLOW;
const SOLO_CARPETA = constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW;
const rutaFd = (fd) => `/proc/self/fd/${fd}`;

function leerOpciones(args) {
  let desde;
  let sinJournal = false;
  const raices = new Set();
  for (let i = 0; i < args.length; i++) {
    switch (args[i]) {
      case "--desde": {
        if (desde !== undefined) return null;
        const valor = args[++i] ?? "";
        const minutos = /^-(\d+)min$/.exec(valor);
        if (minutos) desde = Date.now() - Number(minutos[1]) * 60_000;
        else if (/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}.*)?$/.test(valor)) desde = Date.parse(valor);
        else return null;
        break;
      }
      case "--raiz": {
        const valor = args[++i];
        if (!valor || valor.startsWith("--")) return null;
        raices.add(path.resolve(valor));
        break;
      }
      case "--sin-journal":
        sinJournal = true;
        break;
      default:
        return null;
    }
  }
  if (!Number.isFinite(new Date(desde).getTime())) return null;
  return { desde, sinJournal, raices: [...raices] };
}

function abrirRaiz(ruta) {
  // Cada componente se abre desde su padre fijo, también si la raíz viene de argv.
  let fd = openSync("/", SOLO_CARPETA);
  try {
    for (const parte of ruta.split("/").filter(Boolean)) {
      const hijo = openSync(path.join(rutaFd(fd), parte), SOLO_CARPETA);
      closeSync(fd);
      fd = hijo;
    }
    return fd;
  } catch (error) {
    closeSync(fd);
    throw error;
  }
}

function conDescriptor(ruta, modo, usar) {
  const fd = openSync(ruta, modo);
  try {
    return usar(fd);
  } finally {
    closeSync(fd);
  }
}

function leerArchivo(fd, bytes) {
  return conDescriptor(rutaFd(fd), constants.O_RDONLY, (lector) => {
    const datos = Buffer.allocUnsafe(bytes);
    let leidos = 0;
    while (leidos < bytes) {
      const cantidad = readSync(lector, datos, leidos, bytes - leidos, leidos);
      if (cantidad === 0) break;
      leidos += cantidad;
    }
    return datos.subarray(0, leidos);
  });
}

function recorrer(fd, ruta, desde, excluir, revisar, incompleto) {
  for (const entrada of readdirSync(rutaFd(fd), { withFileTypes: true })) {
    const nombre = path.join(ruta, entrada.name);
    if (excluir(nombre)) continue;
    const entradaFd = path.join(rutaFd(fd), entrada.name);
    try {
      if (entrada.isDirectory()) {
        conDescriptor(entradaFd, SOLO_CARPETA, (hijo) =>
          recorrer(hijo, nombre, desde, excluir, revisar, incompleto));
      } else if (entrada.isFile()) {
        conDescriptor(entradaFd, SOLO_RUTA, (archivo) => {
          const info = fstatSync(archivo);
          if (info.isFile() && info.mtimeMs > desde && info.size <= MAX_BYTES) {
            revisar(nombre, leerArchivo(archivo, info.size));
          }
        });
      }
    } catch {
      incompleto(nombre);
    }
  }
}

function ejecutar(comando, args) {
  const env = { ...process.env, LC_ALL: "C", SYSTEMD_PAGER: "cat", SYSTEMD_COLORS: "0" };
  delete env.PRIVADO_CANARIO;
  const resultado = spawnSync(comando, args, {
    windowsHide: true, env, stdio: ["ignore", "pipe", "pipe"], maxBuffer: MAX_BYTES,
  });
  return resultado.status === 0 && !resultado.error ? resultado.stdout : null;
}

function contarLineas(salida, coincide) {
  let cantidad = 0;
  for (let inicio = 0; inicio < salida.length;) {
    const salto = salida.indexOf(0x0a, inicio);
    const fin = salto === -1 ? salida.length : salto;
    if (coincide(salida.subarray(inicio, fin))) cantidad++;
    inicio = fin + 1;
  }
  return cantidad;
}

function lugar() {
  return { revisado: false, incompleto: false, rutas: new Set() };
}

function main() {
  if (process.platform !== "linux") {
    console.log("no disponible");
    return 0;
  }

  const canario = process.env.PRIVADO_CANARIO;
  const opciones = leerOpciones(process.argv.slice(2));
  if (!canario || [...canario].length < 12 || !opciones) {
    console.error('Uso: PRIVADO_CANARIO (mínimo 12 caracteres) node scripts/privado-fugas.mjs --desde <ISO o "-10min"> [--raiz <carpeta>]... [--sin-journal]');
    return 2;
  }

  const casa = os.homedir();
  const trama = path.join(casa, ".local/share/trama");
  const boveda = path.join(trama, "boveda");
  const configTrama = path.join(casa, ".config/trama");
  const memoria = path.join(casa, ".local/state/hilos/memoria.sqlite");
  const raices = opciones.raices.length ? opciones.raices : [
    path.join(casa, ".claude"), path.join(casa, ".local/state"), path.join(casa, ".config"),
    path.join(casa, ".cache"), trama, "/tmp",
  ];
  const base64 = Buffer.from(canario).toString("base64");
  const patrones = [Buffer.from(canario), Buffer.from(canario, "utf16le"), Buffer.from(base64)];
  const coincide = (bytes) => patrones.some((patron) => bytes.includes(patron));
  const excluir = (ruta) => ruta.split("/").some((parte) => parte === "senuelos" || parte === ".secretos"
    || parte === "claves.env" || parte.endsWith(".secreto"))
    || ruta === boveda || ruta.startsWith(boveda + "/")
    || (ruta.startsWith(configTrama + "/") && ruta.slice(configTrama.length + 1).split("/").some((parte) => parte.endsWith(".env")));
  const ocultar = (texto) => texto.replaceAll(canario, "[oculto]").replaceAll(base64, "[oculto]")
    .replace(/[\x00-\x1f\x7f-\x9f]/g, (caracter) => `\\u${caracter.charCodeAt(0).toString(16).padStart(4, "0")}`);

  let hayFugas = false;
  function informar(nombre, revisado, cantidad, ubicaciones = []) {
    const etiqueta = ocultar(nombre);
    const estado = cantidad ? `${etiqueta}: FUGA ${cantidad}` : revisado ? `${etiqueta}: ok` : `no revisado: ${etiqueta}`;
    const detalle = ubicaciones.length ? ` — ${ubicaciones.map(ocultar).join(", ")}` : "";
    console.log(estado + detalle);
    hayFugas ||= cantidad > 0;
  }

  const estadoMemoria = lugar();
  const otrasSqlite = lugar();
  for (const raiz of raices) {
    const archivos = lugar();
    const estadoDe = (ruta) => ruta === memoria ? estadoMemoria : ruta.endsWith(".sqlite") ? otrasSqlite : archivos;
    if (!excluir(raiz)) {
      try {
        const fd = abrirRaiz(raiz);
        try {
          recorrer(fd, raiz, opciones.desde, excluir, (ruta, bytes) => {
            const estado = estadoDe(ruta);
            estado.revisado = true;
            if (coincide(bytes)) estado.rutas.add(ruta);
          }, (ruta) => {
            archivos.incompleto = true;
            estadoDe(ruta).incompleto = true;
          });
          archivos.revisado = true;
        } finally {
          closeSync(fd);
        }
      } catch {
        archivos.incompleto = true;
      }
    }
    informar(raiz, archivos.revisado && !archivos.incompleto, archivos.rutas.size, [...archivos.rutas]);
  }
  for (const [nombre, estado] of [[memoria, estadoMemoria], ["otras bases .sqlite", otrasSqlite]]) {
    informar(nombre, estado.revisado && !estado.incompleto, estado.rutas.size, [...estado.rutas]);
  }

  const fecha = new Date(opciones.desde).toISOString().replace("T", " ").replace("Z", " UTC");
  const registros = [
    ["journalctl --user", "journalctl", ["--user", "--since", fecha, "-o", "cat"], coincide],
    ["journalctl", "journalctl", ["--since", fecha, "-o", "cat"], coincide],
    ["coredumpctl", "coredumpctl", ["list", "--since", fecha, "--no-legend"], (linea) => linea.toString().trim() !== ""],
    ["cliphist list", "cliphist", ["list"], coincide],
  ];
  for (const [nombre, comando, args, contar] of registros) {
    const salida = opciones.sinJournal && comando !== "cliphist" ? null : ejecutar(comando, args);
    informar(nombre, salida !== null, salida === null ? 0 : contarLineas(salida, contar));
  }
  return hayFugas ? 1 : 0;
}

process.exitCode = main();
