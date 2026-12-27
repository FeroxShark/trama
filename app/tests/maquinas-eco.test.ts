// Dos máquinas que se leen mutuamente (electron/maquinas.ts): cada una tiene al otro en su `maquinas.json`. Antes, cada
// motor servía por /rpc su lista ya junta (lo suyo + lo de la otra) y la otra la volvía a prefijar: en cada recarga se
// sumaba una capa (`pc:dell:pc:…`) y las filas se duplicaban. Acá la PC es este proceso (núcleo de verdad, servido por
// `crearRemoto` en `PC_IP`) y el Dell es otro proceso (tests/fixtures/motor-otra.ts, en 127.0.0.2). Lo que se ve de
// allá es sólo lo propio de allá: una fila de acá no vuelve prefijada, ni con un id doble, ni como copia.
import { after } from "node:test";
import { testPosix as test } from "./plataforma.ts";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { carpetaTemporal } from "../scripts/temporales.mjs";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && spec.endsWith(".js") && ctx.parentURL?.includes("/electron/")) {
      const ts = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec.slice(0, -3) + ".ts");
      if (existsSync(ts)) return next(spec.slice(0, -3) + ".ts", ctx);
    }
    return next(spec, ctx);
  },
});

const raiz = path.join(import.meta.dirname, "..");
const tmp = carpetaTemporal("hilos-eco-");
after(() => rmSync(tmp, { recursive: true, force: true }));
const entorno = (quien: string) => ({
  HILOS_STATE: path.join(tmp, quien, "estado"),
  HILOS_SESIONES: path.join(tmp, quien, "sesiones"),
  CLAUDE_CONFIG_DIR: path.join(tmp, quien, "claude"),
  PA_STATE: path.join(tmp, quien, "pa"),
  PA_FALSO_LOG: path.join(tmp, quien, "pa.log"),
  PA_FALSO_AHORA: "1790000000",
  HILOS_PA: path.join(raiz, "scripts", "pa-falso.sh"),
  HILOS_CLAUDE: path.join(raiz, "scripts", "claude-falso.mjs"),
  HILOS_HISTORIAL: "0",
  HILOS_CLAUDE_SETTINGS: path.join(tmp, quien, "claude-settings.json"),
});
const DELL = entorno("dell");
const PC = entorno("pc");
// Antes de cualquier import de electron/: las rutas del estado se fijan al importar.
Object.assign(process.env, PC);
for (const e of [DELL, PC]) for (const d of [e.HILOS_STATE, e.PA_STATE]) mkdirSync(d, { recursive: true });
writeFileSync(path.join(DELL.HILOS_STATE, "preload.cjs"), "");
// Un líder de la app que recuerda cada máquina (sin proceso): sale en el statusline de la suya.
const liderDe = (sid: string) => JSON.stringify({ version: 1, lideres: [{ sid, nombre: sid, modelo: "sonnet", effort: "medium", creado: 1, ultimo: 0, cache_ttl_s: null, modo: "default" }] });
writeFileSync(path.join(DELL.HILOS_STATE, "lideres.json"), liderDe("5ec0d311-0000-4000-8000-00000000000d"));
writeFileSync(path.join(PC.HILOS_STATE, "lideres.json"), liderDe("5ec0d311-0000-4000-8000-00000000000c"));

const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function hasta<T>(f: () => Promise<T | null | false> | T | null | false, ms = 20_000): Promise<T> {
  const fin = Date.now() + ms;
  for (;;) {
    const v = await f();
    if (v) return v;
    if (Date.now() > fin) assert.fail("no pasó a tiempo");
    await espera(100);
  }
}

/** El motor del Dell, en otro proceso (su `maquinas.json` ya dice dónde está la PC). */
async function arrancarDell() {
  const p = spawn(process.execPath, [path.join(raiz, "tests", "fixtures", "motor-otra.ts")], {
    env: { ...process.env, ...DELL, PUERTO: "0" },
    stdio: ["ignore", "pipe", "inherit"],
  });
  after(() => void p.kill("SIGKILL"));
  const port = await new Promise<number>((ok, mal) => {
    let t = "";
    p.stdout.on("data", (b) => {
      t += b;
      if (t.includes("\n")) ok(Number(t.trim()));
    });
    p.on("exit", (c) => mal(new Error(`el Dell salió con ${c}`)));
  });
  return port;
}

/** La dirección de la PC: una de 127/8 que sale del pid. En 127.0.0.1 otra prueba que corre a la vez podía tomar el
 *  puerto entre que `puertoLibre` lo suelta y la PC lo escucha (EADDRINUSE). */
const PC_IP = `127.77.${(process.pid >> 8) & 255}.${(process.pid & 255) || 1}`;
/** Un puerto libre de `PC_IP` (se cierra enseguida: lo toma la PC después de armar el núcleo). */
const puertoLibre = () =>
  new Promise<number>((ok) => {
    const s = createServer().listen(0, PC_IP, () => {
      const p = (s.address() as AddressInfo).port;
      s.close(() => ok(p));
    });
  });

type H = { id: string; maquina?: string };
type L = { id: string; maquina?: string };

test("dos motores que se apuntan: cada fila de allá sale una sola vez, con un prefijo, en cada recarga", async () => {
  const pcPuerto = await puertoLibre();
  // Primero el Dell (su `maquinas.json` apunta a la PC, que todavía no escucha: su cliente lo reintenta).
  writeFileSync(
    path.join(DELL.HILOS_STATE, "maquinas.json"),
    JSON.stringify({ version: 1, esta: "dell", maquinas: [{ id: "pc", nombre: "PC", url: `http://${PC_IP}:${pcPuerto}` }] }),
  );
  const dellPuerto = await arrancarDell();
  writeFileSync(
    path.join(PC.HILOS_STATE, "maquinas.json"),
    JSON.stringify({ version: 1, esta: "pc", maquinas: [{ id: "dell", nombre: "Dell", url: `http://127.0.0.2:${dellPuerto}` }] }),
  );

  const nucleo = await import("../electron/nucleo.ts");
  const { crearRemoto } = await import("../electron/remoto.ts");
  nucleo.armarNucleo();
  after(() => nucleo.correrSalida());
  // La PC sirve su /rpc a la otra máquina (el mismo montaje que tests/fixtures/motor-otra.ts).
  const r = crearRemoto({
    dist: PC.HILOS_STATE,
    preload: path.join(PC.HILOS_STATE, "preload.cjs"),
    nombres: [PC_IP],
    propias: [],
    entra: async (ip) => ip.startsWith("127."),
    llamar: nucleo.llamarRemoto,
    consulta: () => ({}),
    seFue: nucleo.soltarRemoto,
    changelog: "",
  });
  nucleo.escuchar(r.difundir);
  await r.escuchar(PC_IP, pcPuerto);

  const pedir = (canal: string, ...args: unknown[]) => nucleo.llamarLocal(canal, args, "prueba", "ventana");
  const hilos = async (): Promise<H[]> => ((await pedir("hilos:completa")) as { datos?: { hilos: H[] } }).datos?.hilos ?? [];
  const lideres = async (): Promise<L[]> =>
    ((await pedir("statusline:leer")) as { lideres: { lideres: L[] } }).lideres.lideres;
  // Recargas de los dos lados: cada `hilos:leer` / `statusline:leer` de acá vuelve a pedir lo de allá.
  const recargar = async () => {
    for (let i = 0; i < 4; i++) {
      await pedir("hilos:leer");
      await pedir("statusline:leer");
      await espera(250);
    }
  };

  // Esperar a que lo de allá entre (la PC se conecta al Dell cuando ya escucha).
  await hasta(async () => (await hilos()).some((h) => h.maquina === "dell"));
  await recargar();
  await recargar();

  const h = await hilos();
  const hLocal = h.filter((x) => !x.maquina);
  const hDell = h.filter((x) => x.maquina === "dell");
  assert.ok(hLocal.length > 0, "tiene que haber hilos propios");
  assert.ok(hLocal.every((x) => !x.id.includes(":")), "los ids de acá no llevan prefijo");
  // Lo de allá: exactamente lo propio del Dell, una vez, con un solo prefijo.
  assert.equal(hDell.length, hLocal.length, `hilos del Dell ${hDell.length} != propios ${hLocal.length}`);
  assert.deepEqual(hDell.map((x) => x.id).sort(), hLocal.map((x) => `dell:${x.id}`).sort());
  assert.ok(hDell.every((x) => !x.id.slice("dell:".length).includes(":")), "sin doble prefijo");

  const l = await lideres();
  const lLocal = l.filter((x) => !x.maquina);
  const lDell = l.filter((x) => x.maquina === "dell");
  assert.ok(lLocal.length > 0, "tiene que haber líderes propios ");
  assert.equal(lDell.length, lLocal.length, `líderes del Dell ${lDell.length} != propios ${lLocal.length}`);
  assert.ok(lDell.every((x) => !x.id.slice("dell:".length).includes(":")), "líderes sin doble prefijo");
});

// El núcleo de acá deja sus watchers armados (como en la app): el proceso de prueba sale solo.
after(() => void setImmediate(() => process.exit(0)));
