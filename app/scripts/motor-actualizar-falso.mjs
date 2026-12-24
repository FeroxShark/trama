#!/usr/bin/env node
// El motor de prueba de scripts/prueba-actualizar-celu.mjs: el núcleo compilado de verdad (dist-electron), servido por
// remoto.ts en 127.0.0.1 como se lo sirve al celular (todo pedido cuenta como de la tailnet, así que pide la contraseña). De
// mentira son: la contraseña (nunca se llama a sudo) y lo que «está corriendo» (un archivo que escribe la prueba); con el archivo «viejo» tampoco contesta
// `trama:equipo`. El release,
// el checkout y el instalador los pone la prueba por el entorno. No se corre suelto ni toca la Trama instalada.
//   PUERTO, CARPETA (donde está ocupacion.json), CLAVE_BUENA
import "../dist-electron/aislar.js";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const raiz = path.resolve(import.meta.dirname, "..");
const de = (m) => import(new URL(`../dist-electron/${m}`, import.meta.url).href);
const nucleo = await de("nucleo.js");
const act = await de("actualizacion-trama.js");
const { crearRemoto } = await de("remoto.js");
const { baseConsulta, crearConsulta, identidadEsta } = await de("consulta.js");

nucleo.ponerClavePc({
  impedimento: async () => null,
  comprobar: async (c) => (c === process.env.CLAVE_BUENA ? { ok: true } : { ok: false, motivo: "mal", quedan: 1, minutos: 15 }),
});

const consulta = crearConsulta(baseConsulta(false), false);
const remoto = crearRemoto({
  dist: path.join(raiz, "dist"),
  preload: path.join(raiz, "dist-electron", "preload.cjs"),
  nombres: ["127.0.0.1"],
  propias: [],
  entra: async () => true,
  // Con el archivo «viejo» se porta como un motor anterior a la pantalla: ese canal no existe.
  llamar: async (canal, args, cliente) => {
    if (canal === "trama:equipo" && existsSync(path.join(process.env.CARPETA, "viejo"))) throw new Error(`canal desconocido: ${canal}`);
    return nucleo.llamarRemoto(canal, args, cliente, "100.64.0.9", { tailnet: true });
  },
  consulta,
  identidad: identidadEsta,
  seFue: nucleo.soltarRemoto,
  changelog: "",
});
nucleo.escuchar(remoto.difundir);
nucleo.contarClientes(remoto.conectados);
nucleo.armarNucleo();
// Lo que está corriendo lo dicta la prueba (el núcleo armó el de verdad recién: se lo pisa).
act.armarActualizacionTrama(() => {
  try {
    return JSON.parse(readFileSync(path.join(process.env.CARPETA, "ocupacion.json"), "utf8"));
  } catch {
    return { lideres: 0, workers: 0, otras: 0, leyendo: false };
  }
});
await remoto.escuchar("127.0.0.1", Number(process.env.PUERTO));
console.log("listo");
