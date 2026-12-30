// La tabla de «dónde muestra el celular una imagen»: un test por lugar, sobre una zona de Windows de mentira (así corre en
// cualquier sistema), con las rutas como las escribe Windows. La imagen se ve sólo si el tablero o el chat la nombraron:
// lo decide `crearAutorizadorImagenes` (electron/imagen-autorizada.ts) con transcripts y streams de verdad en disco.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { herramientaClaude } from "../electron/agy-stream.ts";
import { leerArchivoVisto } from "../electron/archivo-ver.ts";
import { esSecreto } from "../electron/archivos-secretos.ts";
import { entradaClaude, nombreGrok } from "../electron/grok-lider.ts";
import { crearAutorizadorImagenes, type PasoVivoMin } from "../electron/imagen-autorizada.ts";
import { IMAGEN_LOCAL_MAX, leerImagenConMtime, type Disco } from "../electron/imagen-local.ts";
import { crearCacheImagenesRemotas } from "../electron/imagen-remota.ts";
import { claveRutaImagen } from "../electron/imagen-ruta.ts";
import { imagenEnVivo, marcarDeAgente, rutasDelLider, type MensajeDeChat, type PendienteVivo } from "../electron/imagenes-nombradas.ts";
import { conversacionDe } from "../electron/lider-arma.ts";
import { sobre } from "../electron/mensaje-lider.ts";
import { enZona, zonaRemota } from "../electron/zona-remota.ts";
import { testPosix } from "./plataforma.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
const HOME = "C:\\Users\\g";
const tmp = realpathSync(carpetaTemporal("trama-imagen-celu-"));
after(() => rmSync(tmp, { recursive: true, force: true }));

/** Las rutas de Windows de la tabla: cómo la nombra el chat y dónde está en el disco. */
const RUTAS: ReadonlyArray<{ que: string; dicha: string; disco: string; real?: string; enCasa?: true }> = [
  { que: "otro disco", dicha: "D:\\Fotos\\x.png", disco: "D:\\Fotos\\x.png" },
  { que: "lo temporal de Windows", dicha: "C:\\Users\\g\\AppData\\Local\\Temp\\claude\\foto.png", disco: "C:\\Users\\g\\AppData\\Local\\Temp\\claude\\foto.png" },
  { que: "AppData fuera de lo temporal", dicha: "C:\\Users\\g\\AppData\\Roaming\\juego\\pantalla.png", disco: "C:\\Users\\g\\AppData\\Roaming\\juego\\pantalla.png" },
  { que: "como la escribe Git Bash", dicha: "/c/Users/g/AppData/Local/capturas/a.png", disco: "C:\\Users\\g\\AppData\\Local\\capturas\\a.png" },
  { que: "con barras derechas", dicha: "C:/Capturas/b.png", disco: "C:\\Capturas\\b.png" },
  { que: "con mayúsculas distintas", dicha: "D:\\FOTOS\\Mayus.PNG", disco: "D:\\Fotos\\mayus.png" },
  { que: "con espacios y acentos", dicha: "D:\\Fotos de Córdoba\\día 1 ñandú.png", disco: "D:\\Fotos de Córdoba\\día 1 ñandú.png" },
  { que: "OneDrive", dicha: "C:\\Users\\g\\OneDrive - Empresa\\Imágenes\\c.png", disco: "C:\\Users\\g\\OneDrive - Empresa\\Imágenes\\c.png", enCasa: true },
  { que: "Escritorio redirigido", dicha: "E:\\Perfiles\\g\\Escritorio\\d.png", disco: "E:\\Perfiles\\g\\Escritorio\\d.png" },
  { que: "unidad de red Z:", dicha: "Z:\\Fotos\\e.png", disco: "Z:\\Fotos\\e.png", real: "\\\\nas\\media\\Fotos\\e.png" },
];

/** Un disco de Windows de mentira: no distingue mayúsculas y una unidad de red se resuelve a su `\\servidor`. */
function disco(archivos: Record<string, Buffer>, reales: Record<string, string> = {}): Disco {
  const k = (r: string) => r.toLowerCase();
  const por = new Map(Object.entries(archivos).map(([r, b]) => [k(r), b]));
  const lleva = new Map(Object.entries(reales).map(([a, b]) => [k(a), b]));
  for (const [a, b] of lleva) {
    const x = por.get(a);
    if (x) por.set(k(b), x);
  }
  const hallar = (r: string): Buffer => {
    const b = por.get(k(r));
    if (!b) throw Object.assign(new Error("no está"), { code: "ENOENT" });
    return b;
  };
  return {
    mostrable: async (r) => {
      hallar(r);
      const real = lleva.get(k(r)) ?? r;
      return esSecreto(r, []) || esSecreto(real, []) ? null : real;
    },
    datos: async (r) => ({ archivo: true, tamano: hallar(r).length, mtimeMs: 1000 }),
    leer: async (r) => hallar(r),
    cabecera: async (r) => hallar(r).subarray(0, 16),
  };
}

const DISCO_TABLA = disco(
  Object.fromEntries(RUTAS.map((r) => [r.disco, PNG])),
  Object.fromEntries(RUTAS.flatMap((r) => (r.real ? [[r.disco, r.real]] : []))),
);

const zona = () => zonaRemota({ env: {}, home: HOME, plat: "win32", registry: "/no/hay.json", tmps: [], chats: [], real: async (r) => r });

const UUID = (n: number) => `${String(n).padStart(8, "0")}-1111-4111-8111-111111111111`;
const WORKER = "20261229-101010-4242";
const md = (ruta: string) => `Mirá:\n\n![captura](${ruta})`;
const linea = (x: unknown) => JSON.stringify(x);
const delModelo = (content: unknown[], uuid = "a1", extra: object = {}) => linea({ type: "assistant", uuid, ...extra, message: { id: uuid, role: "assistant", model: "claude-x", content } });
const deLaPersona = (content: unknown, uuid = "u1", extra: object = {}) => linea({ type: "user", uuid, ...extra, message: { role: "user", content } });
const dice = (texto: string) => delModelo([{ type: "text", text: texto }]);
const usa = (name: string, input: unknown) => delModelo([{ type: "tool_use", id: "t1", name, input }]);
const mensajesDe = (...lineas: string[]) => conversacionDe(UUID(0), null, lineas.join("\n")).mensajes as MensajeDeChat[];

type Mundo = {
  lider?: MensajeDeChat[];
  hace?: { que: string; nombre?: string | null; detalle?: string | null };
  pendientes?: PendienteVivo[];
  tablero?: unknown;
  /** El transcript del worker `WORKER` (Claude). */
  worker?: string[];
  /** El stream del worker `WORKER` (otro motor). */
  stream?: unknown[];
  /** El transcript del subagente `ag1` del líder `UUID(1)`. */
  subagente?: string[];
  pasoVivo?: PasoVivoMin;
  vivos?: string[];
};

let mundos = 0;
/** El autorizador de verdad sobre un estado inventado en disco; el líder es `UUID(1)`, como lo arma `imagenDelLider` (lider.ts). */
function autorizador(m: Mundo) {
  const raiz = path.join(tmp, `mundo-${++mundos}`);
  const paState = path.join(raiz, "pa");
  const proyectos = path.join(raiz, "projects");
  const poner = (ruta: string, texto: string) => {
    mkdirSync(path.dirname(ruta), { recursive: true });
    writeFileSync(ruta, texto);
  };
  mkdirSync(paState, { recursive: true });
  if (m.worker) {
    poner(path.join(paState, "juego", `${WORKER}.sid`), UUID(2));
    poner(path.join(proyectos, "juego", `${UUID(2)}.jsonl`), m.worker.join("\n") + "\n");
  }
  if (m.stream) poner(path.join(paState, "juego", `${WORKER}.stream.jsonl`), m.stream.map(linea).join("\n") + "\n");
  if (m.subagente) {
    poner(path.join(proyectos, "juego", `${UUID(1)}.jsonl`), dice("delego") + "\n");
    poner(path.join(proyectos, "juego", UUID(1), "subagents", "agent-ag1.jsonl"), m.subagente.join("\n") + "\n");
  }
  return crearAutorizadorImagenes({
    plat: "win32",
    proyectos,
    paState,
    leerTablero: async () => m.tablero ?? null,
    delLider: async (sid, ruta) => {
      const pedida = claveRutaImagen(ruta, "win32");
      if (!pedida || sid !== UUID(1)) return false;
      return imagenEnVivo(m.hace, m.pendientes ?? [], pedida, "win32") || rutasDelLider(m.lider ?? [], "win32").has(pedida);
    },
    esLider: async (sid) => sid === UUID(1),
    workerVivoPaso: async (id) => (id === WORKER ? (m.pasoVivo ?? null) : null),
    workersVivosDe: (sid) => (sid === UUID(1) ? (m.vivos ?? []) : []),
  });
}

/** Lo que recibe el celular en Windows al pedir `ruta` desde el lugar `sid`. */
async function celu(m: Mundo, sid: string | null, ruta: string, d: Disco = DISCO_TABLA) {
  const autorizar = autorizador(m);
  return leerImagenConMtime(ruta, { plataforma: "win32", disco: d, zona: await zona(), puesta: () => autorizar(sid, ruta), conMotivo: true });
}
const seVe = (r: unknown) => !!r && typeof r === "object" && "datos" in r;

/** Una fila de la tabla: en ese lugar se ven todas las rutas, y sin que nadie la nombre, ninguna de las de afuera de la zona. */
function fila(lugar: string, sid: string | null, mundo: (ruta: string) => Mundo): void {
  test(`${lugar}: se ve desde el celular, esté donde esté`, async () => {
    for (const r of RUTAS) {
      assert.ok(seVe(await celu(mundo(r.dicha), sid, r.dicha)), r.que);
      // Lo de la carpeta personal a la vista (OneDrive) ya es de la zona: se ve sin nombrarlo.
      assert.equal(seVe(await celu({}, sid, r.dicha)), !!r.enCasa, `${r.que}: sin nombrarla`);
    }
  });
}

const LIDER = UUID(1);
fila("respuesta del líder", LIDER, (r) => ({ lider: mensajesDe(dice(md(r))) }));
fila("ruta en código en la respuesta", LIDER, (r) => ({ lider: mensajesDe(dice(`Quedó en \`${r}\``)) }));
fila("paso «miró una imagen» y su repetición", LIDER, (r) => ({ lider: mensajesDe(usa("Read", { file_path: r })) }));
fila("escena de lo que está mirando", LIDER, (r) => ({ hace: { que: "herramienta", nombre: "Read", detalle: r } }));
fila("plan para aprobar, ya en la conversación", LIDER, (r) => ({ lider: mensajesDe(usa("ExitPlanMode", { plan: md(r) })) }));
fila("plan pendiente de aprobar", LIDER, (r) => ({ pendientes: [{ plan: md(r) }] }));
fila("pregunta abierta del chat", LIDER, (r) => ({ pendientes: [{ preguntas: [{ question: `¿Va así? \`${r}\`` }] }] }));
fila("pregunta del chat ya contestada", LIDER, (r) => ({ lider: mensajesDe(usa("AskUserQuestion", { questions: [{ question: md(r) }] })) }));
fila("pregunta con foto (tablero)", null, (r) => ({ tablero: { columnas: { "espera-dueno": [{ imagen: { ruta: r } }] } } }));
fila("foto de una opción en el tablero y el recorrido", null, (r) => ({ tablero: { columnas: { hecho: [{ opciones: [{ imagen: { ruta: r } }] }] } } }));
fila("mensaje de otro agente (aviso de un worker o de otro líder)", LIDER, (r) => ({
  lider: marcarDeAgente(mensajesDe(deLaPersona(sobre({ worker: {} }, md(r), "0123456789abcdef"))), (id) => id === "0123456789abcdef"),
}));
fila("escena de un worker único bajo el chat del líder", LIDER, (r) => ({ vivos: [WORKER], pasoVivo: { nombre: "Read", detalle: r, entrada: { file_path: r } } }));
fila("cajita de Flow: la imagen que el worker miró hace un paso, bajo el chat del líder", LIDER, (r) => ({ vivos: [WORKER], pasoVivo: { nombre: "Bash", detalle: "ls", entrada: { command: "ls" } }, worker: [deLaPersona("mirá la foto"), usa("Read", { file_path: r })] }));
fila("escena de la pantalla de un worker", WORKER, (r) => ({ pasoVivo: { nombre: "view_file", detalle: r, entrada: { AbsolutePath: r } } }));
fila("pantalla de un worker de Claude", WORKER, (r) => ({ worker: [deLaPersona("mirá la foto"), usa("Read", { file_path: r })] }));
fila("respuesta de un worker de Claude", WORKER, (r) => ({ worker: [deLaPersona("x"), dice(md(r))] }));
fila("worker de Codex", WORKER, (r) => ({ stream: [{ type: "item.completed", item: { id: "1", type: "agent_message", text: md(r) } }] }));
fila("worker de OpenCode", WORKER, (r) => ({ stream: [{ type: "tool_use", timestamp: 1, part: { id: "p", tool: "read", state: { status: "completed", input: { filePath: r }, output: "" } } }] }));
fila("worker de Antigravity", WORKER, (r) => ({
  stream: [{ event: "step_update", step_update: { conversation_id: "c", step_index: 1, state: "DONE", step_type: "tool", tool_name: "view_file", tool_info: { parameters: { AbsolutePath: r } } } }],
}));
fila("worker de Grok", WORKER, (r) => ({ stream: [{ type: "assistant", message: { id: "m", role: "assistant", model: "grok-x", content: [{ type: "tool_use", id: "t", name: "read_file", input: { target_file: r } }] } }] }));
fila("pantalla de un subagente", `sub:${LIDER}:ag1`, (r) => ({
  subagente: [deLaPersona("mirá", "u1", { isSidechain: true }), delModelo([{ type: "tool_use", id: "t", name: "Read", input: { file_path: r } }], "a1", { isSidechain: true })],
}));
fila("chat de un líder de Antigravity", LIDER, (r) => {
  const h = herramientaClaude("view_file", { AbsolutePath: r });
  return { lider: mensajesDe(usa(h.name, h.input)) };
});
fila("chat de un líder de Grok", LIDER, (r) => {
  const claude = nombreGrok({ title: "read_file" }).claude!;
  return { lider: mensajesDe(usa(claude, entradaClaude(claude, { target_file: r }))) };
});
fila("chat de un líder de Codex u OpenCode (nombra la imagen)", LIDER, (r) => ({ lider: mensajesDe(dice(md(r))) }));

test("adjuntos de la persona que abre un puente: quedan en la zona", async () => {
  const z = await zona();
  for (const motor of ["gemini", "codex"]) assert.ok(enZona(`${z.hilos}\\${motor}\\${LIDER}\\img-1.png`, z), motor);
  assert.ok(!enZona(`${z.hilos}\\codex\\${LIDER}\\auth.json`, z));
});

test("visor, carrusel y chats de otra computadora: piden la original por el mismo canal y el motivo cruza", async () => {
  const c = crearCacheImagenesRemotas();
  const conMotivo = await c.obtener("pc", "D:\\x.png", async () => ({ motivo: "grande" }), LIDER);
  assert.deepEqual(conMotivo, { motivo: "grande" });
  const bien = await c.obtener("pc", "D:\\y.png", async () => ({ tipo: "image/png", datos: PNG.toString("base64"), mtime: 1 }), LIDER);
  assert.ok(seVe(bien));
});

testPosix("enlace a un archivo de imagen (`archivo:ver`): se ve si el chat la nombró", async () => {
  const casa = path.join(tmp, "casa");
  const foto = path.join(casa, ".oculto", "x.png");
  mkdirSync(path.dirname(foto), { recursive: true });
  writeFileSync(foto, PNG);
  const z = await zonaRemota({ env: {}, home: casa, plat: "linux", registry: "/no/hay.json", tmps: [] });
  assert.equal((await leerArchivoVisto(foto, "linux", casa, z, async () => true))?.tipo, "imagen");
  assert.equal((await leerArchivoVisto(foto, "linux", casa, z, async () => false))?.tipo, "enPc");
  assert.equal((await leerArchivoVisto(foto, "linux", casa, z))?.tipo, "enPc");
  const texto = path.join(casa, ".oculto", "nota.txt");
  writeFileSync(texto, "hola");
  assert.equal((await leerArchivoVisto(texto, "linux", casa, z, async () => true))?.tipo, "enPc", "sólo imágenes");
});

// --- la seguridad no baja ------------------------------------------------------------------------------------------

const nombrada = (r: string): Mundo => ({ lider: mensajesDe(dice(md(r)), usa("Read", { file_path: r })) });

test("seguridad: sólo imágenes de verdad, por sus bytes", async () => {
  const r = "D:\\Fotos\\falsa.png";
  assert.deepEqual(await celu(nombrada(r), LIDER, r, disco({ [r]: Buffer.from("CLAVE=abc\n") })), { motivo: "noEsImagen" });
});

test("seguridad: nunca un secreto, ni con nombre de imagen ni a través de un enlace", async () => {
  for (const r of ["D:\\Fotos\\.env", "C:\\Users\\g\\.ssh\\x.png"]) {
    const x = await celu(nombrada(r), LIDER, r, disco({ [r]: PNG }));
    assert.ok(!seVe(x), r);
  }
  const r = "D:\\Fotos\\enlace.png";
  assert.ok(!seVe(await celu(nombrada(r), LIDER, r, disco({ [r]: PNG }, { [r]: "C:\\Users\\g\\.ssh\\x.png" }))));
});

test("seguridad: nunca una ruta de red, ni pedida ni a donde lleva un enlace", async () => {
  for (const r of ["\\\\servidor\\recurso\\x.png", "//servidor/recurso/x.png", "file://servidor/x.png"]) {
    assert.ok(!seVe(await celu(nombrada(r), LIDER, r, disco({ [r]: PNG }))), r);
  }
  // Un enlace local que lleva a otra cosa de la red (no es la misma ruta que en la unidad) tampoco.
  const r = "D:\\Fotos\\x.png";
  assert.ok(!seVe(await celu(nombrada(r), LIDER, r, disco({ [r]: PNG }, { [r]: "\\\\malo\\otra\\y.png" }))));
});

test("seguridad: lo que el chat no nombró no se ve, y el tablero no abre carpetas", async () => {
  const otra = "D:\\Fotos\\y.png";
  const d = disco({ [otra]: PNG });
  const m: Mundo = { ...nombrada("D:\\Fotos\\x.png"), tablero: { columnas: { "espera-dueno": [{ imagen: { ruta: "D:\\Fotos\\z.png" } }] } } };
  for (const sid of [LIDER, WORKER, `sub:${LIDER}:ag1`, UUID(9), null]) assert.deepEqual(await celu(m, sid, otra, d), { enPc: true }, String(sid));
});

test("seguridad: ni el texto de la persona ni el de una herramienta o una página web abren un archivo", async () => {
  const r = "D:\\Fotos\\x.png";
  const web = [usa("WebFetch", { url: "https://x.invalid" }), deLaPersona([{ type: "tool_result", tool_use_id: "t1", content: md(r) }], "u2")];
  const casos: Record<string, Mundo> = {
    "la persona": { lider: mensajesDe(deLaPersona(md(r))) },
    "una página web": { lider: mensajesDe(...web) },
    "un comando": { lider: mensajesDe(usa("Bash", { command: `echo '${md(r)}'` })) },
    "una cita": { lider: mensajesDe(dice(`> ![a](${r})`)) },
    "un bloque de código": { lider: mensajesDe(dice(`\`\`\`\n![a](${r})\n\`\`\``)) },
    "un sobre que Trama no anotó": { lider: marcarDeAgente(mensajesDe(deLaPersona(sobre({}, md(r), "fedcba9876543210"))), () => false) },
    "el encargo de un worker": { worker: [deLaPersona(md(r)), dice("listo")] },
    "el encargo de un subagente": { subagente: [deLaPersona(md(r), "u1", { isSidechain: true })] },
    "el error de un motor": { stream: [{ type: "turn.failed", error: { message: md(r) } }] },
  };
  for (const [que, m] of Object.entries(casos)) {
    const sid = m.worker || m.stream ? WORKER : m.subagente ? `sub:${LIDER}:ag1` : LIDER;
    assert.ok(!seVe(await celu(m, sid, r)), que);
  }
});

test("cuando no se puede ver, el motivo es uno de los simples", async () => {
  const falta = "D:\\Fotos\\no-esta.png";
  assert.deepEqual(await celu(nombrada(falta), LIDER, falta), { motivo: "falta" });
  const grande = "D:\\Fotos\\grande.png";
  assert.deepEqual(await celu(nombrada(grande), LIDER, grande, disco({ [grande]: Buffer.concat([PNG, Buffer.alloc(IMAGEN_LOCAL_MAX)]) })), { motivo: "grande" });
  const clave = "D:\\Fotos\\.env";
  const x = await celu(nombrada("D:\\Fotos\\x.png"), LIDER, "\\\\servidor\\x.png");
  assert.deepEqual(x, { motivo: "protegida" });
  assert.ok(!seVe(await celu(nombrada(clave), LIDER, clave)));
});
