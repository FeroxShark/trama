// Comprobación en Windows (y en Linux) de las siete situaciones de los dos reportes:
// 1-3. Imágenes desde el celular (otro disco D:\, Temp y Escritorio): en el chat, en los pasos de un ayudante y en una pregunta.
// 4-7. Dos cuentas de Claude (la elegida como principal en el menú): chat nuevo, chat ya abierto desde el próximo mensaje,
//      ayudantes y después de reiniciar.
// Ningún test saltea Windows: todos corren en el CI de Windows.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { carpetaTemporal } from "../scripts/temporales.mjs";
import { leerArchivoVisto } from "../electron/archivo-ver.ts";
import { esSecreto } from "../electron/archivos-secretos.ts";
import { Cuentas } from "../electron/cli/cuentas.ts";
import { heredaCuentaClaude, type Pa } from "../electron/cli/pa/entorno.ts";
import type { Corrida, Lanzamiento } from "../electron/cli/pa/lanzar.ts";
import { conCuenta, cuentaEnvDe } from "../electron/cli/pa/motores/llamada.ts";
import type { DepsPolitica } from "../electron/cli/pa/politica.ts";
import { cuentasVarias } from "../electron/cuentas-varias-canales.ts";
import { leerImagenConMtime, type Disco } from "../electron/imagen-local.ts";
import { claveRutaImagen } from "../electron/imagen-ruta.ts";
import { imagenEnVivo, rutasDelLider, type MensajeDeChat, type PendienteVivo } from "../electron/imagenes-nombradas.ts";
import { conversacionDe, entornoLider, escribirGuardados, leerGuardados } from "../electron/lider-arma.ts";
import { cuentaQueToca, entornoCuenta, preferidaClaude } from "../electron/uso-cuentas.ts";
import { zonaRemota } from "../electron/zona-remota.ts";
import type { PasoVivoMin } from "../electron/imagen-autorizada.ts";
import { esperarHasta } from "./esperar.ts";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && spec.endsWith(".js") && ctx.parentURL?.includes("/electron/")) {
      const ts = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec.slice(0, -3) + ".ts");
      if (existsSync(ts)) return next(spec.slice(0, -3) + ".ts", ctx);
    }
    return next(spec, ctx);
  },
});

// Entorno aislado de `lider.ts` ANTES de importar módulos que fijan `ESTADO` (`imagen-autorizada.ts` → `log.ts` → `estado.ts`).
const tmpLider = realpathSync(carpetaTemporal("trama-win-cuentas-"));
const dirSiempre = path.join(tmpLider, ".claude");
const dirTrabajo = path.join(tmpLider, ".config", "trama", "cuentas", "trabajo");
const archivoCuentasReal = path.join(tmpLider, ".config", "trama", "cuentas.json");
const claudeLog = path.join(tmpLider, "claude.log");
mkdirSync(path.join(dirSiempre, "projects"), { recursive: true });
mkdirSync(dirTrabajo, { recursive: true });
writeFileSync(path.join(dirTrabajo, ".credentials.json"), JSON.stringify({ claudeAiOauth: { subscriptionType: "max" } }));
writeFileSync(path.join(dirSiempre, ".credentials.json"), JSON.stringify({ claudeAiOauth: { subscriptionType: "pro" } }));
writeFileSync(
  archivoCuentasReal,
  JSON.stringify({ version: 1, cuentas: [{ id: "trabajo", proveedor: "claude", nombre: "Trabajo" }] }, null, 2) + "\n",
);

// En Windows el claude falso entra por un .cmd tipo npm (paraLanzar lo resuelve a node + script sin cmd.exe); en Linux, directo.
const FALSO_CLAUDE = path.join(import.meta.dirname, "..", "scripts", "claude-falso.mjs");
let binClaudePrueba = FALSO_CLAUDE;
if (process.platform === "win32") {
  const binDir = path.join(tmpLider, "bin");
  mkdirSync(binDir, { recursive: true });
  writeFileSync(path.join(binDir, "claude-shim.mjs"), `import ${JSON.stringify(pathToFileURL(FALSO_CLAUDE).href)};\n`);
  binClaudePrueba = path.join(binDir, "claude.cmd");
  writeFileSync(binClaudePrueba, '@ECHO off\r\n"%_prog%" "%dp0%\\claude-shim.mjs" %*\r\n');
}

process.env.HOME = tmpLider;
process.env.USERPROFILE = tmpLider;
process.env.LOCALAPPDATA = path.join(tmpLider, "AppData", "Local");
process.env.APPDATA = path.join(tmpLider, "AppData", "Roaming");
process.env.HILOS_STATE = path.join(tmpLider, "estado");
process.env.HILOS_SESIONES = path.join(tmpLider, "sesiones");
process.env.PA_STATE = path.join(tmpLider, "pa");
process.env.PROYECTOS_REGISTRY = path.join(tmpLider, "registry.json");
process.env.HILOS_CLAUDE_SETTINGS = path.join(tmpLider, "claude-settings.json");
process.env.CLAUDE_CONFIG_DIR = dirSiempre;
process.env.TRAMA_CUENTAS = archivoCuentasReal;
process.env.TRAMA_CUENTAS_HOME = tmpLider;
process.env.HILOS_CLAUDE = binClaudePrueba;
process.env.TRAMA_FALSO_LOG = claudeLog;
process.env.TRAMA_FALSO_TRANSCRIPT = "1";
process.env.TRAMA_FALSO_MS = "5";

const { crearAutorizadorImagenes } = await import("../electron/imagen-autorizada.ts");
const { configClaudeDe, entornoClaude } = await import("../electron/cli/pa/lanzar.ts");
const { cuentaResolver, llamadaDe } = await import("../electron/cli/pa/politica.ts");
const lider = await import("../electron/lider.ts");

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const HOME_WIN = "C:\\Users\\usuario";
const LOCAL_WIN = `${HOME_WIN}\\AppData\\Local`;
const TEMP_WIN = `${LOCAL_WIN}\\Temp`;
const ENV_WIN = { USERPROFILE: HOME_WIN, LOCALAPPDATA: LOCAL_WIN, TEMP: TEMP_WIN, TMP: TEMP_WIN };

const tmp = realpathSync(carpetaTemporal("trama-win-quejas-"));

/** Disco falso de Windows: no distingue mayúsculas y resuelve enlaces/unidades inyectados. */
function discoWin(archivos: Record<string, Buffer>, reales: Record<string, string> = {}): Disco {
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
      return esSecreto(r, [], { plat: "win32" }) || esSecreto(real, [], { plat: "win32" }) ? null : real;
    },
    datos: async (r) => ({ archivo: true, tamano: hallar(r).length, mtimeMs: 1000 }),
    leer: async (r) => hallar(r),
    cabecera: async (r) => hallar(r).subarray(0, 16),
  };
}

const UUID = (n: number) => `${String(n).padStart(8, "0")}-2222-4222-8222-222222222222`;
const LIDER_SID = UUID(1);
const WORKER_ID = "20261229-120000-7777";
const md = (ruta: string) => `Mirá:\n\n![captura](${ruta})`;
const linea = (x: unknown) => JSON.stringify(x);
const delModelo = (content: unknown[], uuid = "a1") => linea({ type: "assistant", uuid, message: { id: uuid, role: "assistant", model: "claude-x", content } });
const deLaPersona = (content: unknown, uuid = "u1") => linea({ type: "user", uuid, message: { role: "user", content } });
const dice = (texto: string) => delModelo([{ type: "text", text: texto }]);
const usa = (name: string, input: unknown) => delModelo([{ type: "tool_use", id: "t1", name, input }]);
const mensajesDe = (...lineas: string[]) => conversacionDe(UUID(0), null, lineas.join("\n")).mensajes as MensajeDeChat[];
const seVe = (r: unknown) => !!r && typeof r === "object" && "datos" in r;

const RUTAS_QUEJA: ReadonlyArray<{ que: string; dicha: string; disco: string; real?: string }> = [
  { que: "otro disco D:\\", dicha: "D:\\Capturas\\pantalla.png", disco: "D:\\Capturas\\pantalla.png" },
  { que: "otro disco con barra derecha y minúscula", dicha: "d:/Capturas/otra.png", disco: "D:\\Capturas\\otra.png" },
  { que: "Temp por defecto de Windows", dicha: `${TEMP_WIN}\\trama\\foto.png`, disco: `${TEMP_WIN}\\trama\\foto.png` },
  { que: "Escritorio en USERPROFILE", dicha: `${HOME_WIN}\\Desktop\\captura.png`, disco: `${HOME_WIN}\\Desktop\\captura.png` },
  { que: "Escritorio redirigido a otro disco", dicha: "D:\\Escritorio\\vista.png", disco: "D:\\Escritorio\\vista.png" },
  { que: "enlace desde Escritorio a D:\\", dicha: `${HOME_WIN}\\Desktop\\enlace.png`, disco: `${HOME_WIN}\\Desktop\\enlace.png`, real: "D:\\Fotos\\destino.png" },
];

const DISCO_QUEJA = discoWin(
  {
    ...Object.fromEntries(RUTAS_QUEJA.map((r) => [r.disco, PNG])),
    [`${LOCAL_WIN}\\trama\\estado\\tablero\\imagenes\\12-p-abcdef123456.png`]: PNG,
    [`${LOCAL_WIN}\\trama\\estado\\tablero\\imagenes\\13-a-123456abcdef.png`]: PNG,
    "D:\\Capturas\\uno.png": PNG,
    "D:\\Capturas\\dos.png": PNG,
  },
  Object.fromEntries(RUTAS_QUEJA.flatMap((r) => (r.real ? [[r.disco, r.real]] : []))),
);

const REALES_MAP = new Map(RUTAS_QUEJA.flatMap((r) => (r.real ? [[r.disco.toLowerCase(), r.real]] : [])));
const zonaWin = () =>
  zonaRemota({
    env: ENV_WIN,
    home: HOME_WIN,
    plat: "win32",
    registry: "C:\\no-hay\\registry.json",
    chats: [],
    real: async (r) => REALES_MAP.get(r.toLowerCase()) ?? r,
  });

let mundos = 0;
type Mundo = {
  lider?: MensajeDeChat[];
  hace?: { que: string; nombre?: string | null; detalle?: string | null };
  pendientes?: PendienteVivo[];
  tablero?: unknown;
  worker?: string[];
  stream?: unknown[];
  pasoVivo?: PasoVivoMin;
};

async function pedirDesdeCelular(m: Mundo, sid: string | null, ruta: string) {
  const raiz = path.join(tmp, `img-mundo-${++mundos}`);
  const paState = path.join(raiz, "pa");
  const proyectos = path.join(raiz, "projects");
  const poner = (r: string, texto: string) => {
    mkdirSync(path.dirname(r), { recursive: true });
    writeFileSync(r, texto);
  };
  mkdirSync(paState, { recursive: true });
  if (m.worker) {
    poner(path.join(paState, "proy", `${WORKER_ID}.sid`), UUID(2));
    poner(path.join(proyectos, "proy", `${UUID(2)}.jsonl`), m.worker.join("\n") + "\n");
  }
  if (m.stream) poner(path.join(paState, "proy", `${WORKER_ID}.stream.jsonl`), m.stream.map(linea).join("\n") + "\n");
  const autorizar = crearAutorizadorImagenes({
    plat: "win32",
    proyectos,
    paState,
    leerTablero: async () => m.tablero ?? null,
    delLider: async (s, r) => {
      const pedida = claveRutaImagen(r, "win32");
      if (!pedida || s !== LIDER_SID) return false;
      return imagenEnVivo(m.hace, m.pendientes ?? [], pedida, "win32") || rutasDelLider(m.lider ?? [], "win32").has(pedida);
    },
    esLider: async (s) => s === LIDER_SID,
    workerVivoPaso: async (id) => (id === WORKER_ID ? (m.pasoVivo ?? null) : null),
  });
  return leerImagenConMtime(ruta, {
    plataforma: "win32",
    disco: DISCO_QUEJA,
    zona: await zonaWin(),
    puesta: () => autorizar(sid, ruta),
    conMotivo: true,
  });
}

// ------------------------------------------------------------------ Casos 1, 2 y 3: Imágenes desde el celular en Windows

test("Caso 1 — Imágenes desde el celular en el chat (D:\\, Temp y Escritorio en Windows)", async () => {
  for (const r of RUTAS_QUEJA) {
    assert.ok(seVe(await pedirDesdeCelular({ lider: mensajesDe(dice(md(r.dicha))) }, LIDER_SID, r.dicha)), `respuesta: ${r.que}`);
    assert.ok(seVe(await pedirDesdeCelular({ lider: mensajesDe(usa("Read", { file_path: r.dicha })) }, LIDER_SID, r.dicha)), `Read: ${r.que}`);
    assert.ok(seVe(await pedirDesdeCelular({ hace: { que: "herramienta", nombre: "Read", detalle: r.dicha } }, LIDER_SID, r.dicha)), `en vivo: ${r.que}`);
  }
  // En disco real (también Windows en CI): archivo:ver deja ver una imagen fuera de zona sólo si el chat la autoriza.
  const casaReal = path.join(tmp, "casa-ver");
  const fotoFuera = path.join(tmp, "afuera-ver", "foto.png");
  mkdirSync(casaReal, { recursive: true });
  mkdirSync(path.dirname(fotoFuera), { recursive: true });
  writeFileSync(fotoFuera, PNG);
  const zReal = await zonaRemota({ env: {}, home: casaReal, registry: path.join(tmp, "no-reg.json"), tmps: [] });
  assert.equal((await leerArchivoVisto(fotoFuera, process.platform, casaReal, zReal, async () => true))?.tipo, "imagen");
  assert.equal((await leerArchivoVisto(fotoFuera, process.platform, casaReal, zReal, async () => false))?.tipo, "enPc");
});

test("Caso 2 — Imágenes desde el celular en los pasos de un ayudante (D:\\, Temp y Escritorio en Windows)", async () => {
  for (const r of RUTAS_QUEJA) {
    assert.ok(seVe(await pedirDesdeCelular({ worker: [deLaPersona("mirá"), usa("Read", { file_path: r.dicha })] }, WORKER_ID, r.dicha)), `worker Claude: ${r.que}`);
    assert.ok(seVe(await pedirDesdeCelular({ pasoVivo: { nombre: "Read", detalle: r.dicha, entrada: { file_path: r.dicha } } }, WORKER_ID, r.dicha)), `paso en vivo: ${r.que}`);
    assert.ok(
      seVe(
        await pedirDesdeCelular(
          { stream: [{ event: "step_update", step_update: { conversation_id: "c", step_index: 1, state: "DONE", step_type: "tool", tool_name: "view_file", tool_info: { parameters: { AbsolutePath: r.dicha } } } }] },
          WORKER_ID,
          r.dicha,
        ),
      ),
      `worker otro motor: ${r.que}`,
    );
  }
  // Codex puede editar varias imágenes en un mismo file_change (unidas con ", "): todas se autorizan en sus pasos.
  const codexMulti = {
    stream: [
      {
        type: "item.completed",
        item: {
          id: "fc1",
          type: "file_change",
          changes: [{ path: "D:\\Capturas\\uno.png" }, { path: "D:\\Capturas\\dos.png" }],
        },
      },
    ],
  };
  assert.ok(seVe(await pedirDesdeCelular(codexMulti, WORKER_ID, "D:\\Capturas\\uno.png")), "Codex file_change 1.ª imagen");
  assert.ok(seVe(await pedirDesdeCelular(codexMulti, WORKER_ID, "D:\\Capturas\\dos.png")), "Codex file_change 2.ª imagen");
});

test("Caso 3 — Imágenes desde el celular en una pregunta (D:\\, Temp, Escritorio y vista.json real en Windows)", async () => {
  for (const r of RUTAS_QUEJA) {
    assert.ok(seVe(await pedirDesdeCelular({ pendientes: [{ preguntas: [{ question: `¿Va así? \`${r.dicha}\`` }] }] }, LIDER_SID, r.dicha)), `pregunta abierta: ${r.que}`);
    assert.ok(seVe(await pedirDesdeCelular({ lider: mensajesDe(usa("AskUserQuestion", { questions: [{ question: md(r.dicha) }] })) }, LIDER_SID, r.dicha)), `pregunta contestada: ${r.que}`);
    assert.ok(seVe(await pedirDesdeCelular({ tablero: { columnas: { "espera-dueno": [{ imagen: { ruta: r.dicha } }] } } }, null, r.dicha)), `tablero abierta: ${r.que}`);
  }
  // En vista.json real (cli/tablero.ts), las preguntas contestadas (`hecho`, que se ven en Recorrido/Tablero) y las `pospuestos`
  // viven en la raíz de vista.json, NO dentro de `columnas`; además la copia en %LOCALAPPDATA%\trama\estado\tablero\imagenes\ queda fuera de zona.
  const copiaHecho = `${LOCAL_WIN}\\trama\\estado\\tablero\\imagenes\\12-p-abcdef123456.png`;
  const copiaPosp = `${LOCAL_WIN}\\trama\\estado\\tablero\\imagenes\\13-a-123456abcdef.png`;
  const vistaReal = {
    version: 1,
    columnas: { "espera-dueno": [] },
    hecho: [{ id: 12, imagen: { ruta: copiaHecho }, opciones: [{ imagen: { ruta: "D:\\Capturas\\pantalla.png" } }] }],
    pospuestos: [{ id: 13, opciones: [{ imagen: { ruta: copiaPosp } }] }],
  };
  assert.ok(seVe(await pedirDesdeCelular({ tablero: vistaReal }, null, copiaHecho)), "foto copiada en vista.hecho");
  assert.ok(seVe(await pedirDesdeCelular({ tablero: vistaReal }, null, "D:\\Capturas\\pantalla.png")), "foto de opción en vista.hecho");
  assert.ok(seVe(await pedirDesdeCelular({ tablero: vistaReal }, null, copiaPosp)), "foto de opción en vista.pospuestos");
});

// ------------------------------------------------------------------ Casos 4, 5, 6 y 7: Cuentas de Claude en Windows

const eventosLider: { sid: string; tipo: string }[] = [];
lider.alEvento((sid, e) => eventosLider.push({ sid, tipo: (e as { tipo: string }).tipo }));
after(() => lider.cerrarTodos(true));

const MODELO = { modelo: "claude-opus-5-5", effort: "high" };
const finesDe = (sid: string) => eventosLider.filter((x) => x.sid === sid && x.tipo === "fin").length;
const arranquesDe = (sid: string) =>
  readFileSync(claudeLog, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as { args?: string[]; configDir: string | null })
    .filter((x) => x.args?.includes(sid));
const mismaRuta = (a: string | null | undefined, b: string) =>
  !!a && (process.platform === "win32" ? path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase() : path.resolve(a) === path.resolve(b));

/** Elige la cuenta principal pasando por el canal `cuentas:preferir` y el CLI `Cuentas` real (como el menú de Trama). */
async function elegirPrincipalEnMenu(id: "claude" | "trabajo", conAntivirus = false): Promise<void> {
  const manejadores = new Map<string, (e: unknown, ...a: unknown[]) => unknown>();
  let intentosEperm = conAntivirus ? 2 : 0;
  let seguidos: Promise<void> = Promise.resolve();
  cuentasVarias(
    (canal, fn) => void manejadores.set(canal, fn),
    {
      env: process.env,
      home: tmpLider,
      esEjecutable: () => true,
      correr: async (_bin, args) => {
        let out = "";
        let err = "";
        const cli = new Cuentas(process.env, { out: (s) => (out += s), err: (s) => (err += s) });
        if (conAntivirus) {
          cli.opcRenombrar = (de, a) => {
            if (intentosEperm-- > 0) throw Object.assign(new Error("EPERM antivirus"), { code: "EPERM" });
            renameSync(de, a);
          };
        }
        const i = args.indexOf("preferir");
        const rc = i >= 0 ? await cli.cmdPreferir(args.slice(i + 1)) : 2;
        return { code: rc, stdout: out, stderr: err, tiempo: false, noExiste: false };
      },
    },
    (que) => {
      if (que === "preferir") seguidos = lider.seguirCuentaPrincipal();
    },
  );
  const res = (await manejadores.get("cuentas:preferir")!({}, id)) as { ok: boolean; error?: string };
  assert.equal(res.ok, true, res.error);
  if (conAntivirus) assert.ok(intentosEperm < 0, "el guardado de cuentas.json reintentó el EPERM del antivirus");
  await seguidos;
}

test("Caso 4 — Cuentas: un chat nuevo usa la cuenta elegida como principal en el menú (también con antivirus y mayúsculas de Windows)", async () => {
  await elegirPrincipalEnMenu("trabajo", true);
  assert.equal(preferidaClaude(process.env, tmpLider), "trabajo");
  const sidTrabajo = await lider.nuevo({ ...MODELO, texto: "hola desde la principal" });
  await esperarHasta(() => finesDe(sidTrabajo) > 0);
  assert.ok(mismaRuta(arranquesDe(sidTrabajo).at(-1)?.configDir, dirTrabajo), "chat nuevo sale con la cuenta principal");

  // Volver a la de siempre en el menú: el próximo chat nuevo vuelve a la de siempre.
  await elegirPrincipalEnMenu("claude");
  assert.equal(preferidaClaude(process.env, tmpLider), undefined);
  const sidSiempre = await lider.nuevo({ ...MODELO, texto: "hola en la de siempre" });
  await esperarHasta(() => finesDe(sidSiempre) > 0);
  assert.ok(mismaRuta(arranquesDe(sidSiempre).at(-1)?.configDir, dirSiempre), "chat nuevo vuelve a la de siempre");

  // En Windows, una clave o variable de Claude con otras mayúsculas tampoco se filtra en el líder de la de siempre.
  const limpio = entornoLider({ Anthropic_Api_Key: "sk-x", Claude_Code_Child_Session: "1", Claude_Config_Dir: "C:\\otra", Path: "C:\\Windows" }, HOME_WIN);
  assert.equal(limpio.Anthropic_Api_Key, undefined);
  assert.equal(limpio.Claude_Code_Child_Session, undefined);
  assert.equal(limpio.Claude_Config_Dir, "C:\\otra");
});

test("Caso 5 — Cuentas: un chat ya abierto usa la cuenta principal desde el próximo mensaje", async () => {
  await elegirPrincipalEnMenu("claude");
  const sid = await lider.nuevo({ ...MODELO, texto: "arranco en la de siempre" });
  await esperarHasta(() => finesDe(sid) > 0);
  assert.ok(mismaRuta(arranquesDe(sid).at(-1)?.configDir, dirSiempre));

  await elegirPrincipalEnMenu("trabajo");
  const antes = finesDe(sid);
  await lider.mandar({ sid, texto: "próximo mensaje", ...MODELO });
  await esperarHasta(() => finesDe(sid) > antes);
  const ultimo = arranquesDe(sid).at(-1)!;
  assert.ok(mismaRuta(ultimo.configDir, dirTrabajo), "el chat abierto pasó a la cuenta principal");
  assert.ok(ultimo.args?.includes("--resume"), "retomó la misma conversación");

  // Y la regla pura con rutas literales de Windows también coincide.
  const winSiempre = `${HOME_WIN}\\.claude`;
  const winTrabajo = `${HOME_WIN}\\.config\\trama\\cuentas\\trabajo`;
  const toca = cuentaQueToca({ cuenta: undefined, aMano: false, sids: ["s1"] }, {}, HOME_WIN, "win32", {
    leer: () => JSON.stringify({ cuentas: [{ id: "trabajo", proveedor: "claude" }], preferidas: { claude: "trabajo" } }),
    existe: (f) => f === `${winTrabajo}\\.credentials.json`,
    vencida: () => false,
    ve: (dir) => dir === winSiempre || dir === winTrabajo,
  });
  assert.deepEqual(toca, { cuenta: "trabajo" });
});

test("Caso 6 — Cuentas: los ayudantes usan la cuenta elegida como principal en Windows", async () => {
  const cuentasWin = path.join(tmp, "pa-cuentas.json");
  const dirWinTrabajo = `${HOME_WIN}\\.config\\trama\\cuentas\\trabajo`;
  writeFileSync(
    cuentasWin,
    JSON.stringify({ version: 1, cuentas: [{ id: "trabajo", proveedor: "claude", nombre: "Trabajo", dir: dirWinTrabajo }], preferidas: { claude: "trabajo" } }),
  );
  const crearPa = (extraEnv: Record<string, string | undefined> = {}): Pa =>
    ({
      env: { ...ENV_WIN, TRAMA_CUENTAS: cuentasWin, Path: "C:\\Windows\\System32", ...extraEnv },
      io: { out: () => {}, err: () => {} },
      plat: "win32",
      home: HOME_WIN,
      state: `${LOCAL_WIN}\\trama\\estado\\pa`,
      lockdir: `${LOCAL_WIN}\\trama\\estado\\pa\\lock`,
      bin: `${LOCAL_WIN}\\trama\\bin`,
      plan: "pro",
      autocompact: null,
      puestos: 3,
      tope: 100,
      ramWorkerMb: 1024,
      ramReservaMb: 512,
      ramRecienMin: 10,
    }) as Pa;
  const deps = {
    cuentas: {
      env: async (id: string) => ({
        rc: id === "trabajo" ? 0 : 1,
        salida: JSON.stringify({
          id: "trabajo",
          proveedor: "claude",
          poner: { CLAUDE_CONFIG_DIR: dirWinTrabajo },
          sacar: ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL"],
        }),
      }),
    },
  } as unknown as DepsPolitica;

  // 1. Con `trabajo` elegida como principal, `cuentaResolver` la elige y `entornoClaude` deja sólo su carpeta aunque el entorno tenga otras mayúsculas.
  const pa1 = crearPa({ Claude_Config_Dir: `${HOME_WIN}\\.claude`, Anthropic_Api_Key: "sk-vieja" });
  const l1 = llamadaDe({ proyecto: "demo", modelo: "claude-sonnet-5-6" } as Parameters<typeof llamadaDe>[0]);
  await cuentaResolver("claude", l1, pa1, deps);
  assert.equal(l1.cuentaUsada, "trabajo");
  const cEnv1 = cuentaEnvDe(l1.cuentaEnv);
  const envWorker1 = entornoClaude({ pa: pa1, c: { slug: "demo", ruta: "D:\\proy", motor: "claude", modelo: l1.modelo, cuenta: l1.cuentaUsada, cuentaEnv: cEnv1, ts: "1" } as Corrida } as Lanzamiento);
  assert.equal(envWorker1.CLAUDE_CONFIG_DIR, dirWinTrabajo);
  assert.equal(envWorker1.Claude_Config_Dir, undefined, "no quedan dos claves CLAUDE_CONFIG_DIR con distintas mayúsculas");
  assert.equal(envWorker1.Anthropic_Api_Key, undefined, "no se filtra Anthropic_Api_Key en otras mayúsculas");

  // 2. Si la persona vuelve la principal a la de siempre ("claude") mientras el líder seguía en `trabajo` (incluso con `Claude_Config_Dir`
  //    en otras mayúsculas), el ayudante NO hereda la carpeta de `trabajo` ni en su entorno ni en `configClaudeDe`.
  writeFileSync(cuentasWin, JSON.stringify({ version: 1, cuentas: [{ id: "trabajo", proveedor: "claude", nombre: "Trabajo", dir: dirWinTrabajo }] }));
  const pa2 = crearPa({ Claude_Config_Dir: dirWinTrabajo.toUpperCase() });
  assert.equal(heredaCuentaClaude(pa2), true, "detecta Claude_Config_Dir heredada sin importar mayúsculas");
  const l2 = llamadaDe({ proyecto: "demo", modelo: "claude-sonnet-5-6" } as Parameters<typeof llamadaDe>[0]);
  await cuentaResolver("claude", l2, pa2, deps);
  assert.equal(l2.cuentaUsada, "claude");
  const cEnv2 = cuentaEnvDe(l2.cuentaEnv);
  const envWorker2 = entornoClaude({ pa: pa2, c: { slug: "demo", ruta: "D:\\proy", motor: "claude", modelo: l2.modelo, cuenta: l2.cuentaUsada, cuentaEnv: cEnv2, ts: "2" } as Corrida } as Lanzamiento);
  assert.equal(envWorker2.CLAUDE_CONFIG_DIR, undefined);
  assert.equal(envWorker2.Claude_Config_Dir, undefined);
  assert.equal(configClaudeDe(pa2, { cuentaEnv: cEnv2 }), `${HOME_WIN}\\.claude`);

  // 3. `conCuenta` (otros motores) y `Cuentas.envDe` también limpian variables sin distinguir mayúsculas en Windows.
  const eOtro = conCuenta({ Claude_Config_Dir: "C:\\vieja", Anthropic_Api_Key: "sk-x", Path: "p" }, { sacar: ["ANTHROPIC_API_KEY"], poner: { CLAUDE_CONFIG_DIR: dirWinTrabajo } }, "win32");
  assert.deepEqual(eOtro, { Path: "p", CLAUDE_CONFIG_DIR: dirWinTrabajo });
  const envCli = new Cuentas({ Claude_Config_Dir: "C:\\vieja", Anthropic_Api_Key: "sk-x", Path: "p", TRAMA_CUENTAS: cuentasWin }, { out: () => {}, err: () => {} }).envDe(
    { id: "trabajo", proveedor: "claude", motor: "claude", nombre: "Trabajo", dir: dirWinTrabajo, defecto: false },
    "win32",
  );
  assert.equal(envCli.CLAUDE_CONFIG_DIR, dirWinTrabajo);
  assert.equal(envCli.Claude_Config_Dir, undefined);
  assert.equal(envCli.Anthropic_Api_Key, undefined);
  assert.deepEqual(entornoCuenta({ Claude_Config_Dir: "C:\\vieja", Anthropic_Api_Key: "sk-x", Path: "p" }, dirWinTrabajo, "win32"), { Path: "p", CLAUDE_CONFIG_DIR: dirWinTrabajo });
});

test("Caso 7 — Cuentas: la cuenta principal sigue igual después de reiniciar Trama", async () => {
  await elegirPrincipalEnMenu("trabajo", true);
  const sidAbierto = await lider.nuevo({ ...MODELO, texto: "antes de reiniciar" });
  await esperarHasta(() => finesDe(sidAbierto) > 0);
  assert.ok(mismaRuta(arranquesDe(sidAbierto).at(-1)?.configDir, dirTrabajo));

  // Se cierra todo (como al reiniciar Trama) y se comprueba lo que queda en disco en `cuentas.json` y `lideres.json`.
  await lider.cerrarTodos(true);
  const cliNuevo = new Cuentas(process.env, { out: () => {}, err: () => {} });
  assert.equal(cliNuevo.cargar().find((c) => c.id === "trabajo")?.preferida, true, "cuentas.json conserva la principal");
  assert.equal(preferidaClaude(process.env, tmpLider), "trabajo");

  const archivoLideres = path.join(process.env.HILOS_STATE!, "lideres.json");
  const releidos = leerGuardados(readFileSync(archivoLideres, "utf8"));
  const guardado = releidos.find((g) => g.sid === sidAbierto);
  assert.equal(guardado?.cuenta, "trabajo", "lideres.json conserva la cuenta del chat tras reiniciar");
  assert.equal(guardado?.cuentaFija, false, "el chat sigue siguiendo a la cuenta principal tras reiniciar");
  // Ida y vuelta explícita del formato en disco.
  assert.equal(leerGuardados(escribirGuardados(releidos)).find((g) => g.sid === sidAbierto)?.cuenta, "trabajo");

  // Al volver a arrancar: el chat que quedó abierto retoma con `trabajo`, y un chat nuevo también nace con `trabajo`.
  const antes = finesDe(sidAbierto);
  await lider.mandar({ sid: sidAbierto, texto: "después de reiniciar", ...MODELO });
  await esperarHasta(() => finesDe(sidAbierto) > antes);
  assert.ok(mismaRuta(arranquesDe(sidAbierto).at(-1)?.configDir, dirTrabajo));

  const sidNuevo = await lider.nuevo({ ...MODELO, texto: "chat nuevo después de reiniciar" });
  await esperarHasta(() => finesDe(sidNuevo) > 0);
  assert.ok(mismaRuta(arranquesDe(sidNuevo).at(-1)?.configDir, dirTrabajo));
});
