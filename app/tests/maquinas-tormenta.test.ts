// La tormenta de `tablero` de v0.3.39, con dos motores de verdad que se apuntan (como la PC y la laptop): la PC es este
// proceso (núcleo servido por `crearRemoto` en `PC_IP`) y el Dell es otro (tests/fixtures/motor-otra.ts, 127.0.0.2).
// Antes, un `tablero:cambio` del Dell hacía que la PC releyera su tablero y difundiera otro `tablero:cambio`, que el Dell
// oía, releía el de la PC y lo devolvía: ida y vuelta sin fin, con tres `tablero` por vuelta en cada máquina (y lo mismo con
// `lider:evento` y compañía, con un prefijo más por vuelta: `laptop:pc:laptop:…`). Ahora un solo cambio son pocas
// lecturas y se apaga; y 20 `tablero:leer` a la vez son una sola tanda de 3 procesos.
// El `tablero` es uno falso que anota cada corrida (nunca el de la máquina).
import { after } from "node:test";
import { testPosix as test } from "./plataforma.ts";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { esperarHasta } from "./esperar.ts";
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
const tmp = carpetaTemporal("hilos-tormenta-");
after(() => rmSync(tmp, { recursive: true, force: true }));
// El `tablero` falso: anota sus argumentos en `$TB_LOG` y contesta una lista vacía.
const falso = path.join(tmp, "tablero-falso.sh");
writeFileSync(falso, '#!/bin/sh\necho "$*" >> "$TB_LOG"\necho "[]"\n');
chmodSync(falso, 0o755);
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
  TABLERO_DIR: path.join(tmp, quien, "tablero"),
  HILOS_TABLERO: falso,
  TB_LOG: path.join(tmp, quien, "tablero.log"),
});
const DELL = entorno("dell");
const PC = entorno("pc");
delete process.env.TABLERO_VISTA;
Object.assign(process.env, PC);
const vista = (e: typeof PC) => path.join(e.TABLERO_DIR, "vista.json");
const escribirVista = (e: typeof PC, n: number) =>
  writeFileSync(vista(e), JSON.stringify({ version: 1, columnas: { "espera-dueno": [], sigue: [{ id: n, titulo: `item ${n}`, columna: "sigue" }] }, contadores: {} }));
for (const e of [DELL, PC]) {
  for (const d of [e.HILOS_STATE, e.PA_STATE, e.TABLERO_DIR]) mkdirSync(d, { recursive: true });
  escribirVista(e, 1);
  writeFileSync(e.TB_LOG, "");
}
writeFileSync(path.join(DELL.HILOS_STATE, "preload.cjs"), "");
/** Cuántas veces corrió el `tablero` de esa máquina. */
const corridas = (e: typeof PC) => readFileSync(e.TB_LOG, "utf8").split("\n").filter(Boolean).length;

async function arrancarDell() {
  const p = spawn(process.execPath, [path.join(raiz, "tests", "fixtures", "motor-otra.ts")], {
    env: { ...process.env, ...DELL, PUERTO: "0" },
    stdio: ["ignore", "pipe", "inherit"],
  });
  after(() => void p.kill("SIGKILL"));
  return new Promise<number>((ok, mal) => {
    let t = "";
    p.stdout.on("data", (b) => {
      t += b;
      if (t.includes("\n")) ok(Number(t.trim()));
    });
    p.on("exit", (c) => mal(new Error(`el Dell salió con ${c}`)));
  });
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

test("dos motores que se apuntan: un cambio del tablero no rebota sin fin, y 20 lecturas a la vez son una tanda de 3", async () => {
  const pcPuerto = await puertoLibre();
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
  const cambios: number[] = [];
  nucleo.escuchar((c) => void (c === "tablero:cambio" && cambios.push(Date.now())));
  const pedir = (canal: string, ...args: unknown[]) => nucleo.llamarLocal(canal, args, "prueba", "ventana");
  type Crudo = { vista: { columnas: Record<string, { id: unknown; maquina?: string }[]> } };

  // Las dos se conectaron y cada una ya leyó el tablero de la otra (eso arma el watcher de vista.json de cada lado).
  await esperarHasta(async () => ((await pedir("tablero:leer")) as Crudo).vista.columnas.sigue.some((i) => i.maquina === "dell"), { tope: 20_000, cada: 50 });
  await esperarHasta(() => corridas(PC) > 0 && corridas(DELL) > 0, { tope: 20_000, cada: 50 });

  // Un cambio en el tablero del Dell (el CLI reescribe su vista): la PC lo ve llegar.
  const antes = { pc: corridas(PC), dell: corridas(DELL), cambios: cambios.length };
  escribirVista(DELL, 2);
  await esperarHasta(async () => ((await pedir("tablero:leer")) as Crudo).vista.columnas.sigue.some((i) => i.id === "dell:2"), { tope: 20_000, cada: 50 });
  // Se le da tiempo de sobra a un eco para dar muchas vueltas (antes: decenas de `tablero:cambio` por segundo).
  // espera-justificada: se prueba que algo NO pasa (el rebote); no hay condición que esperar.
  await new Promise((ok) => setTimeout(ok, 2500));
  const despues = { pc: corridas(PC) - antes.pc, dell: corridas(DELL) - antes.dell, cambios: cambios.length - antes.cambios };
  assert.ok(despues.cambios <= 3, `tablero:cambio en la PC tras un cambio del Dell: ${despues.cambios}`);
  assert.ok(despues.dell <= 6, `\`tablero\` corridos en el Dell: ${despues.dell} (a lo sumo dos tandas de 3)`);
  assert.ok(despues.pc <= 6, `\`tablero\` corridos en la PC: ${despues.pc}`);
  // Y se apagó: un rato más sin nada.
  const quieto = { pc: corridas(PC), dell: corridas(DELL), cambios: cambios.length };
  // espera-justificada: igual que arriba, la ausencia de rebote.
  await new Promise((ok) => setTimeout(ok, 1500));
  assert.deepEqual({ pc: corridas(PC), dell: corridas(DELL), cambios: cambios.length }, quieto, "nada sigue rebotando");

  // 20 pedidos a la vez (ventana, celular, la otra máquina): una sola tanda de 3 `tablero`.
  // Sin cambiar la vista (escribirla emite `tablero:cambio` y el Dell relee la PC: una tanda suelta que cae justo en la cuenta).
  // Una escritura de acá (`tablero:mover`, con el `tablero` falso) invalida lo leído de la memoria corta, sin eco.
  await pedir("tablero:mover", 3, "sigue");
  const base = corridas(PC);
  await Promise.all(Array.from({ length: 20 }, () => pedir("tablero:leer")));
  assert.equal(corridas(PC) - base, 3, "20 tablero:leer simultáneos son 3 procesos");
});

// El núcleo de acá deja sus watchers armados (como en la app): el proceso de prueba sale solo.
after(() => void setImmediate(() => process.exit(0)));
