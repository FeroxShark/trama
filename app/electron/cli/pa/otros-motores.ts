// Correr a un worker de agy, codex, dsh u opencode (etapa 10-11 del port, motor/docs/port-windows-plan.md): el `correr` de motor/bin/pa
// para esos motores. La política, el puesto, el worktree, el rastro (.running, .hilo, .corrida) y la clasificación de cómo terminó
// son los de `lanzarClaude`; acá sólo va lo que cambia: el programa, su argv y entorno (motores/llamada.ts), a dónde va su salida,
// el latido de los que no tienen hooks (codex, dsh, opencode) y la conversión del stream a `<ts>.json` (agy y codex; dsh y
// opencode lo deja su runner node). Sin bash, ps ni /proc: el runner de dsh/opencode se corre con este mismo node.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync, writeSync } from "node:fs";
import path from "node:path";
import timers from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { enPath, esEjecutable } from "../base/buscar.ts";
import { borrarSinSeguir, enlazarArchivo, enlazarDir } from "../base/enlaces.ts";
import { correr, matarArbol } from "../base/proc.ts";
import { copiarHooksCodexAislado, registrarGuardiaCodex } from "../hooks.ts";
import { esQwen4Local, excluidoPor, QWEN4_DSH, QWEN4_LOCAL } from "../reparto.ts";
import { hallarCodex, paraLanzar, resolverAgy, resolverGrok } from "../../binario.ts";
import { leerApagadosTrama } from "../../apagados.ts";
import { apagadasPorPreset, type PresetSkills } from "../../presets-tipos.ts";
import { configTrama, homeDe } from "../../rutas.ts";
import { salir, type Env, type Pa } from "./entorno.ts";
import { sinElegir } from "./pago.ts";
import { CIERRE_TAREA, CIERRE_TURNOS } from "./contrato.ts";
import { configClaudeDe, entornoBase, mapaDe, presetDe, promptDe, usaSkills, usaSkillsPorTipo, type Corrida, type Lanzamiento, type OpcionesLanzar } from "./lanzar.ts";
import { chequeoAgy, chequeoCodex, chequeoDsh, chequeoGrok, dshBin, dshCorrer, localEstado, type Local } from "./motores/chequeo.ts";
import { armarLlamada, conCuenta, cuentaEnvDe, type EntornoCuenta, type Llamada } from "./motores/llamada.ts";
export { cuentaEnvDe };
import { esOpencode, Modelos } from "./modelos.ts";
import { tapados } from "./encierro.ts";
import { noEntraEnWindows, ponerGuardia, prepararPerfil, sinHooksDeProyecto } from "./motores/grok.ts";
import { GROK_SIN_LEER_WIN, motorMemoria } from "./motores/modelos.ts";
import type { Llamada as LlamadaPa, Motores } from "./politica.ts";
import { bajarPrioridad, conBajaPrioridad } from "./prioridad.ts";
import { escribirAgyJson, escribirCodexJson, escribirGrokJson, latir, pasosDeCodex } from "./motores/salida.ts";
import { type MotorSkills, sincronizarSkills, sincronizarSkillsParaMotor, skillsClaude } from "./skills-motores.ts";
import { fueraPorModo, skillsPedidas } from "./skills-worker.ts";
import { registrarParaMotor, scriptMcpTrama } from "../../mcp-trama-registro.ts";

/** Los motores que corren por acá (ollama es el claude de siempre contra el servidor local; ver lanzar.ts). */
export type MotorOtro = "agy" | "codex" | "grok" | "dsh";
export const esMotorOtro = (m: string | undefined): m is MotorOtro => m === "agy" || m === "codex" || m === "grok" || m === "dsh";

/** El `env -u A K=V …` de la cuenta, como lo entiende `armarLlamada`. */
function cuentaDe(c: Corrida): EntornoCuenta | undefined {
  const e = c.cuentaEnv;
  if (!e || (!e.quitar?.length && !Object.keys(e.poner ?? {}).length)) return undefined;
  return { sacar: e.quitar, poner: e.poner };
}

/** La llamada del motor para esta corrida (`armar_llamada`): programa, argv, entorno y rutas. `grok`: el perfil de su sandbox y lo que no puede leer. */
export function llamadaDe(l: Lanzamiento, grok?: { perfil?: string; secretos: string[]; guardia?: boolean }): Llamada {
  const { pa, c } = l;
  const cierre = l.cierre;
  const prompt = cierre ? CIERRE_TAREA : promptDe(pa, c);
  return armarLlamada({
    motor: c.motor as MotorOtro,
    modelo: c.modelo,
    contrato: l.contrato,
    prompt,
    rutaTrabajo: c.rutaTrabajo,
    ruta: c.ruta,
    rama: c.rama,
    dir: l.dir,
    ts: c.ts,
    hb: l.hb,
    mapaProy: mapaDe(pa, c.slug),
    leer: c.leer,
    actualizar: Boolean(c.actualizar),
    maxTurns: cierre ? String(CIERRE_TURNOS) : c.maxTurns,
    ocEffort: c.ocEffort,
    ...(c.motor === "grok" ? { grok: { sesion: cierre?.sid ?? c.sid, resume: c.resume || Boolean(cierre), cierre: Boolean(cierre), perfil: grok?.perfil, secretos: grok?.secretos ?? [], guardia: grok?.guardia, sinCommit: !c.usaWorktree } } : {}),
    locales: c.locales,
    cuenta: cuentaDe(c),
    compartir: new Modelos(pa.env, { out: () => {}, err: () => {} }, pa.home, pa.plat).memoriaCompartida(motorMemoria(c.motor ?? "", c.modelo)),
    // bash exporta PA_RECORTE y PA_MAX_TURNS en el entorno de pa antes de armar la llamada: lo heredan todos los motores
    env: { ...pa.env, ...l.envClaude },
    // lo que recibe el worker: sin las claves de la persona (la key que el motor necesita la suma `armarLlamada`)
    envWorker: { ...entornoBase(l), ...l.envClaude },
    web: c.web,
    io: pa.io,
    plat: pa.plat,
  });
}

/**
 * Busca el guion de node de un `.cmd` de npm para correrlo directo, incluso si un flag contiene comillas.
 * null = no es un shim que se entienda.
 */
export function guionDeShim(bin: string): string | null {
  if (!/\.(cmd|bat)$/i.test(bin)) return null;
  try {
    const m = /%dp0%[\\/]+([^"\r\n]+?\.(?:c|m)?js)/i.exec(readFileSync(bin, "utf8"));
    if (!m) return null;
    const f = path.join(path.dirname(bin), m[1]!.replace(/\\/g, path.sep));
    return existsSync(f) ? f : null;
  } catch {
    return null;
  }
}

/** Qué se lanza: `node` es este node; los binarios se resuelven con el entorno del worker. */
export function programaDe(ll: Llamada, plat: Pa["plat"]): { cmd: string; args: string[]; verbatim?: boolean } {
  if (ll.cmd === "node") return { cmd: process.execPath, args: ll.args };
  const home = homeDe(ll.env, plat);
  const ejecutable = (f: string) => esEjecutable(f, plat);
  // codex en Windows suele quedar en el prefijo de npm (`codex.cmd`), fuera del PATH: lo busca como Cuentas.
  const bin = ll.cmd === "agy" ? resolverAgy(ll.env, home, ejecutable, plat)
    : ll.cmd === "grok" ? resolverGrok(ll.env, home, ejecutable, plat)
    : enPath(ll.cmd, [], ll.env, plat) ?? (ll.cmd === "codex" ? hallarCodex(ll.env, home, ejecutable, plat) : null) ?? ll.cmd;
  const guion = /\.m?js$/i.test(bin) ? bin : plat === "win32" && ll.cmd !== "agy" ? guionDeShim(bin) : null;
  const { file, args, verbatim } = guion ? paraLanzar(process.execPath, [guion, ...ll.args], ll.env, plat) : paraLanzar(bin, ll.args, ll.env, plat);
  return { cmd: file, args, verbatim };
}

const limpio = (e: Env): NodeJS.ProcessEnv => {
  const r: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(e)) if (v !== undefined) r[k] = v;
  return r;
};

const NUM_SENAL: Record<string, number> = { SIGHUP: 1, SIGINT: 2, SIGQUIT: 3, SIGKILL: 9, SIGTERM: 15 };
const aErr = (f: string, t: string) => {
  try {
    writeFileSync(f, t, { flag: "a" });
  } catch {
    /* nada */
  }
};

/** El motor que no carga las skills de Claude solo (agy, codex, y opencode por el dsh); null para los demás. */
const motorSkillsDe = (motor: string | undefined, modelo: string): MotorSkills | null =>
  motor === "agy" || motor === "codex" ? motor : motor === "dsh" && esOpencode(modelo) ? "opencode" : null;

/**
 * Skills por corrida en codex y opencode (agy no se puede): una carpeta de config temporal (`CODEX_HOME` o `XDG_CONFIG_HOME`) que
 * enlaza lo de la original y lleva en `skills/` sólo las de Claude que el preset deja. Va bajo el estado de `pa` y no en /tmp:
 * codex se niega a armar sus ayudantes en una carpeta temporal del sistema.
 */
export function aislarSkills(motor: "codex" | "opencode", pa: Pa, env: Env, preset: PresetSkills): { env: Env; limpiar: () => void; fallidas: { nombre: string; error: string }[] } {
  const base = path.join(pa.state, "tmp");
  mkdirSync(base, { recursive: true });
  const tmp = mkdtempSync(path.join(base, `pa-${motor}-`));
  // sin seguir enlaces: lo de la config original queda intacto
  const limpiar = () => {
    try {
      borrarSinSeguir(tmp);
    } catch {
      /* queda en el estado de pa */
    }
  };
  try {
    const enlazar = (de: string, a: string) => {
      let carpeta: boolean;
      try {
        carpeta = statSync(de).isDirectory();
      } catch {
        return; // no está (o es un enlace roto)
      }
      (carpeta ? enlazarDir : enlazarArchivo)(de, a, { plat: pa.plat });
    };
    const listar = (d: string) => (existsSync(d) ? readdirSync(d) : []);
    const home = homeDe(env, pa.plat);
    let destino: string;
    if (motor === "codex") {
      const orig = env.CODEX_HOME || path.join(home, ".codex");
      // `sessions` va enlazada: de sus rollouts salen el cupo de ChatGPT y el contexto de la corrida
      mkdirSync(path.join(orig, "sessions"), { recursive: true });
      for (const f of ["auth.json", "AGENTS.md", "rules", "sessions"]) enlazar(path.join(orig, f), path.join(tmp, f));
      // `hooks.json` y `config.toml` se copian con las claves `[hooks.state."..."]` remapeadas a `tmp`, sin ensuciar `orig`
      if (!copiarHooksCodexAislado(orig, tmp)) enlazar(path.join(orig, "config.toml"), path.join(tmp, "config.toml"));
      destino = path.join(tmp, "skills");
    } else {
      const orig = env.XDG_CONFIG_HOME || path.join(home, ".config");
      // lo demás de la config (trama, git…) se sigue viendo: sólo se reemplaza `opencode/skills`
      for (const f of listar(orig)) if (f !== "opencode") enlazar(path.join(orig, f), path.join(tmp, f));
      for (const f of listar(path.join(orig, "opencode"))) if (f !== "skills") enlazar(path.join(orig, "opencode", f), path.join(tmp, "opencode", f));
      destino = path.join(tmp, "opencode", "skills");
    }
    mkdirSync(destino, { recursive: true });
    const { skills, raices } = skillsClaude(pa.env.CLAUDE_CONFIG_DIR || path.join(pa.home, ".claude"));
    const apagadas = apagadasPorPreset(skills, preset, leerApagadosTrama(configTrama(pa.env, pa.home, pa.plat)).skills);
    const { fallidas } = sincronizarSkills({ destino, skills, apagadas, raices });
    return { env: { ...env, [motor === "codex" ? "CODEX_HOME" : "XDG_CONFIG_HOME"]: tmp }, limpiar, fallidas };
  } catch (e) {
    limpiar();
    throw e;
  }
}

/** Las sesiones de Grok que este `pa` ya abrió: Grok no deja crear dos con el mismo id, y una corrida relanzada (cupo, reintento) trae el de antes. */
const sesionesGrok = new Set<string>();
function sesionNuevaGrok(l: Lanzamiento): void {
  const { c } = l;
  if (l.cierre) return;
  if (!c.resume && sesionesGrok.has(c.sid)) {
    c.sid = randomUUID();
    writeFileSync(path.join(l.dir, `${c.ts}.sid`), c.sid);
  }
  sesionesGrok.add(c.sid);
}

/** Lo que la corrida de Grok no puede leer y, en Linux, su perfil del sandbox ya escrito y la guardia puesta (`sacar` al terminar). Tira si no se pudo: sin encierro no se lanza. */
async function encierroGrok(l: Lanzamiento): Promise<{ perfil?: string; secretos: string[]; guardia?: boolean; sacar?: () => void }> {
  const { pa, c } = l;
  const secretos = tapados(pa, { cwd: c.rutaTrabajo, configClaude: configClaudeDe(pa, c), todos: true });
  if (pa.plat === "win32") {
    pa.io.err("pa: en Windows Grok trabaja sin terminal: lee y edita archivos, pero no corre comandos ni pruebas (ahí nada garantiza qué tocaría un comando).\n");
    return { secretos };
  }
  const perfil = await prepararPerfil({ rutaTrabajo: c.rutaTrabajo, leer: Boolean(c.leer), secretos, env: pa.env, plat: pa.plat });
  const home = homeDe(pa.env, pa.plat);
  // Leyendo en la carpeta personal no hay hook que valga, pero tampoco hace falta: el perfil deja todo en sólo lectura.
  if (c.leer && sinHooksDeProyecto(c.rutaTrabajo, home)) return { secretos, perfil, guardia: false };
  return { secretos, perfil, guardia: true, sacar: ponerGuardia({ rutaTrabajo: c.rutaTrabajo, home, id: c.ts, guardia: path.join(pa.hooks ?? path.resolve(pa.bin, "..", "hooks"), "grok-guard.mjs") }) };
}

/** Registra la guardia de workers en el `CODEX_HOME` del worker. "" si quedó puesta; si no, por qué. */
function ponerGuardiaCodex({ pa }: Lanzamiento, env: Env): string {
  const guardia = path.join(pa.hooks ?? path.resolve(pa.bin, "..", "hooks"), "guardias-worker.mjs");
  if (!existsSync(guardia)) return `falta ${guardia}`;
  try {
    const codexHome = env.CODEX_HOME || path.join(homeDe(env, pa.plat), ".codex");
    const r = registrarGuardiaCodex(codexHome, { guardia, node: process.execPath, plataforma: pa.plat, conservarExistente: true });
    return r.estado === "invalido" ? r.motivo : "";
  } catch (e) {
    return (e as Error).message;
  }
}

/** `OpcionesLanzar.ejecutar` para agy, codex, grok y dsh/opencode. */
export const ejecutarOtro: NonNullable<OpcionesLanzar["ejecutar"]> = async (l, o) => {
  const { pa, c } = l;
  let ll: Llamada;
  let limpiar = () => {};
  if (c.motor === "grok") sesionNuevaGrok(l);
  try {
    const encierro = c.motor === "grok" ? await encierroGrok(l) : undefined;
    if (encierro?.sacar) process.once("exit", (limpiar = encierro.sacar));
    ll = llamadaDe(l, encierro);
  } catch (e) {
    if (c.motor !== "grok") throw e;
    process.removeListener("exit", limpiar);
    limpiar();
    aErr(path.join(l.dir, `${c.ts}.err`), `pa: no pude armar el encierro de Grok, así que no lo lanzo: ${(e as Error).message}\n`);
    return 1;
  }
  // Qwen 4 se arranca acá, ya admitido (el puesto está tomado): antes de la admisión no se toca la GPU. Si no levanta, no se lanza:
  // queda anotado en `l.qwen4Caido` y, si lo había elegido reparto, `relanzarPorCupo` sigue la corrida con Claude.
  if (c.modelo === QWEN4_DSH) {
    const modelos = new Modelos(pa.env, { out: () => {}, err: () => {} }, pa.home, pa.plat);
    const qwen = localesDe(modelos)?.find(esQwen4Local);
    const motivo = !qwen ? "Qwen 4 no está declarado como modelo local" : chequearQwen4(pa, modelos) || (await juegoEnCurso(pa)) || (await levantarQwen4(pa, qwen));
    if (motivo) {
      l.qwen4Caido = motivo;
      aErr(ll.stderr, `pa: no lanzo '${c.modelo}': ${motivo}.\n`);
      return 95;
    }
  }
  // Guardia de workers en Codex (`hooks.json` + confianza en `config.toml`): corre siempre antes de aislar el preset. Sin ella, un
  // worker que escribe no arranca (va con `danger-full-access`); uno de sólo lectura sí, con el aviso en su `.err`.
  const sinGuardia = c.motor === "codex" ? ponerGuardiaCodex(l, ll.env) : "";
  if (sinGuardia && !c.leer) {
    aErr(ll.stderr, `pa: no pude activar la guardia de codex: ${sinGuardia}, así que no lo lanzo.\n`);
    return 1;
  }
  const t0 = Date.now();
  for (const f of ll.borrarAntes) rmSync(f, { force: true });
  if (ll.tareaArchivo) writeFileSync(ll.tareaArchivo.ruta, ll.tareaArchivo.texto, { mode: 0o600 });
  // agy y codex: el stream crudo es el «transcript» de la corrida; dsh/opencode lo escribe su runner (stdout a la nada)
  // el cierre de Grok es la misma conversación: su salida va atrás de la que ya está
  const fo = ll.stdout ? openSync(ll.stdout, l.cierre ? "a" : "w") : null;
  const fe = openSync(ll.stderr, "w");
  // Las skills de Claude que el motor no carga solo: se enlazan (sin las apagadas en Trama) antes de lanzarlo. Si falla, no frena la corrida.
  const motor = motorSkillsDe(c.motor, c.modelo);
  // Sin preset, un worker de interfaz las lleva todas: con la forma de repartir propia (o ninguna), todas menos la de Trama.
  const fuera = motor && usaSkillsPorTipo(c, pa) ? fueraPorModo(pa, c.preset, skillsPedidas(configClaudeDe(pa, c), c)) : [];
  const res = motor ? (presetDe(pa, c) ?? (fuera.length ? { nombre: "sin-trama", preset: { modo: "apagar" as const, skills: fuera } } : null)) : null;
  // con un preset que filtra, codex y opencode van con su config aislada: la carpeta global de skills no se toca
  const aislar = motor && motor !== "agy" && res && res.preset.modo !== "todo" ? motor : null;
  if (motor === "agy" && c.preset && res) writeSync(fe, `pa: preset '${res.nombre}' no se aísla por proceso en agy (usa apagados.json global).\n`);
  if (motor && !aislar && usaSkills(c, pa)) {
    try {
      // sólo porque el pedido nombra una: se enlaza ésa y no todas (la carpeta del motor es global)
      const solo = usaSkillsPorTipo(c, pa) ? undefined : skillsPedidas(configClaudeDe(pa, c), c);
      for (const f of sincronizarSkillsParaMotor(motor, pa.env, pa.home, pa.plat, solo).fallidas) aErr(ll.stderr, `pa: no pude enlazar la skill ${f.nombre} para ${motor}: ${f.error}\n`);
    } catch (e) {
      aErr(ll.stderr, `pa: no pude sincronizar las skills para ${motor}: ${(e as Error).message}\n`);
    }
  }
  // El MCP de Trama (cli/mcp-trama.ts) en la config MCP del motor, con este mismo node. Si falla, tampoco frena la corrida.
  // sinMcp es privado de lanzar.ts. argsClaude ya aplicó ese criterio a esta corrida.
  if (motor && !l.args.includes("--strict-mcp-config", 2)) {
    try {
      const script = scriptMcpTrama(path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
      if (script) registrarParaMotor(motor, { comando: process.execPath, args: [script] }, pa.env, pa.home, pa.plat);
    } catch (e) {
      aErr(ll.stderr, `pa: no pude anotar el MCP de Trama para ${motor}: ${(e as Error).message}\n`);
    }
  }
  // opencode lee ~/.claude/skills por su cuenta (sin el apagado de Trama y con las de plugins repetidas): que sólo cuente lo enlazado acá
  let entorno: Env = motor === "opencode" ? { ...ll.env, OPENCODE_DISABLE_CLAUDE_CODE_SKILLS: "1" } : ll.env;
  if (sinGuardia) writeSync(fe, `pa: no pude activar la guardia de codex: ${sinGuardia}\n`);
  // después de anotar el MCP y la guardia: la config aislada enlaza/copia lo ya escrito
  if (aislar) {
    try {
      const a = aislarSkills(aislar, pa, entorno, res!.preset);
      entorno = a.env;
      limpiar = a.limpiar;
      for (const f of a.fallidas) writeSync(fe, `pa: no pude enlazar la skill ${f.nombre} para ${aislar}: ${f.error}\n`);
    } catch (e) {
      writeSync(fe, `pa: no pude aislar las skills para ${aislar} (va con las de siempre): ${(e as Error).message}\n`);
    }
  }
  if (c.motor !== "grok") process.once("exit", limpiar);
  return new Promise<number>((resolve) => {
    let timer: NodeJS.Timeout | undefined;
    let vigia: NodeJS.Timeout | undefined;
    let remate: NodeJS.Timeout | undefined;
    let cortado = false;
    let listo = false;
    const fin = (rc: number) => {
      if (listo) return;
      listo = true;
      if (timer) clearInterval(timer);
      if (vigia) clearInterval(vigia);
      if (remate) clearTimeout(remate);
      if (ll.tareaArchivo) rmSync(ll.tareaArchivo.ruta, { force: true });
      process.removeListener("exit", limpiar);
      limpiar();
      try {
        // `>"$out" 2>/dev/null || true`
        if (ll.json === "agy") escribirAgyJson({ transcript: ll.transcript, err: ll.stderr, modelo: c.modelo, rc, out: ll.out });
        if (ll.json === "grok") escribirGrokJson({ transcript: ll.transcript, err: ll.stderr, modelo: c.modelo, rc, segundos: Math.floor((Date.now() - t0) / 1000), out: ll.out });
        if (ll.json === "codex") {
          const ultimo = path.join(l.dir, `${c.ts}.codex-ultimo`);
          escribirCodexJson({ transcript: ll.transcript, err: ll.stderr, modelo: c.modelo, rc, ultimo, segundos: Math.floor((Date.now() - t0) / 1000), out: ll.out, cortadoPorTurnos: cortado });
        }
      } catch {
        /* queda sin .json: la clasificación mira el stderr */
      }
      resolve(rc);
    };
    try {
      const prog = programaDe(ll, pa.plat);
      const noEntra = c.motor === "grok" && pa.plat === "win32" ? noEntraEnWindows(prog.cmd, prog.args) : "";
      if (noEntra) {
        aErr(ll.stderr, `pa: no lanzo Grok: ${noEntra}.\n`);
        return fin(1);
      }
      const verbatim = prog.verbatim;
      // en Linux, dentro de trama-workers.slice con prioridad baja (prioridad.ts)
      const { cmd, args } = conBajaPrioridad(prog.cmd, prog.args, entorno, pa.plat);
      const h = spawn(cmd, args, { cwd: ll.cwd, env: limpio(entorno), stdio: [ll.stdin === undefined ? "ignore" : "pipe", fo ?? "ignore", fe], windowsHide: true, windowsVerbatimArguments: verbatim });
      h.on("error", (e) => {
        aErr(ll.stderr, `pa: no pude lanzar ${ll.cmd}: ${e.message}\n`);
        fin(127);
      });
      h.on("exit", (code, sig) => fin(code ?? 128 + (sig ? (NUM_SENAL[sig] ?? 0) : 0)));
      // Si el motor corta antes de leer (por ejemplo por falta de sesión), manda su código de salida.
      h.stdin?.on("error", () => {});
      h.stdin?.end(ll.stdin);
      if (h.pid) {
        if (cmd === prog.cmd) bajarPrioridad(h.pid, entorno);
        o.alArrancar(h.pid);
        // codex no tiene --max-turns: pa cuenta los pasos del stream y, al pasar el tope (0 = sin tope), baja el árbol y deja error_max_turns
        const tope = c.motor === "codex" ? Number(c.maxTurns) : 0;
        if (tope > 0) {
          const pid = h.pid;
          vigia = setInterval(() => {
            if (cortado) return;
            let txt = "";
            try {
              txt = readFileSync(ll.transcript, "utf8");
            } catch {
              return;
            }
            if (pasosDeCodex(txt) <= tope) return;
            cortado = true;
            aErr(ll.stderr, `pa: el worker de codex pasó el tope de ${tope} pasos (--max-turns): lo corto.\n`);
            // el árbol (kill(-pid) en Linux sólo alcanza si el hijo es líder de su grupo; en Windows, taskkill /T) y el proceso mismo
            const cortar = (senal: NodeJS.Signals) => {
              matarArbol(pid, senal, { plat: pa.plat });
              if (pa.plat !== "win32") {
                try {
                  process.kill(pid, senal);
                } catch {
                  /* ya salió */
                }
              }
            };
            cortar("SIGTERM");
            remate = setTimeout(() => cortar("SIGKILL"), 5000);
            remate.unref();
          }, Number(pa.env.PA_CODEX_PASOS_MS) > 0 ? Number(pa.env.PA_CODEX_PASOS_MS) : 1000);
          vigia.unref();
        }
        // codex, dsh y opencode no tienen hooks: pa escribe el latido mientras viven (agy lo hace su plugin)
        if (ll.latido) {
          const { tool, cadaS } = ll.latido;
          const vuelta = () => latir(tool, ll.transcript, l.hb);
          vuelta();
          timer = setInterval(vuelta, cadaS * 1000);
          timer.unref();
        }
      }
    } catch (e) {
      aErr(ll.stderr, `pa: no pude lanzar ${ll.cmd}: ${(e as Error).message}\n`);
      fin(127);
    } finally {
      if (fo !== null) closeSync(fo);
      closeSync(fe);
    }
  });
};

/** `locales` de modelos.json (los ollama:* con su url), o null si no hay archivo válido. */
export function localesDe(modelos: Modelos): Local[] | null {
  try {
    return modelos.cargar(true) ? (JSON.parse(modelos.clave("locales") || "[]") as Local[]) : null;
  } catch {
    return null;
  }
}

export const UNIT_QWEN4 = "qwen-llama-server-qwen4.service";
export const UNIT_QWEN4_SC = "qwen-llama-server-qwen4-sincensura.service";
// La carga en frío de los pesos puede tardar más de un minuto.
const ESPERA_QWEN4_MS = 300_000;

/** Formato de `modo estado --json`: gaming cuelga de rendimiento y la conexión figura en el detalle de Viaje. */
function gpuEnUso(estado: unknown, ignorarMoonlight = false): boolean {
  if (!estado || typeof estado !== "object") return false;
  const activo = (x: unknown) => x === true || (typeof x === "string" && /^(si|sí|on|activo|activa|true|juego|conectado)$/i.test(x));
  const fila = estado as Record<string, unknown>;
  const modos = ignorarMoonlight ? /^(juego|gaming)$/i : /^(juego|gaming|moonlight)$/i;
  const claves = ignorarMoonlight ? /^(juego|gaming|game)$/i : /^(juego|gaming|game|moonlight|streaming)$/i;
  if (typeof fila.modo === "string" && modos.test(fila.modo)) return true;
  if (!ignorarMoonlight && typeof fila.detalle === "string" && /^Moonlight conectado$/i.test(fila.detalle)) return true;
  return Object.entries(fila).some(([k, v]) => (claves.test(k) &&
    (activo(v) || (v !== null && typeof v === "object" && activo((v as Record<string, unknown>).activo)))) || gpuEnUso(v, ignorarMoonlight));
}

const GPU_OCUPADA = "hay un juego o una sesión de Moonlight en curso, así que Qwen 4 sigue apagado";
const GPU_OCUPADA_JUEGO = "hay un juego en curso, así que Qwen 4 sigue apagado";

export type OpcionesLevantarQwen4 = {
  ignorarMoonlight?: boolean;
  unit?: string;
  excluirAlias?: string;
  /** Se avisa apenas `systemctl --user start <unit>` sale con éxito (estaba inactiva y la arrancó esta llamada). */
  alArrancar?: (unit: string) => void;
};
export type CodigoFalloQwen4 = "gpu-ocupada" | "arranque" | "espera" | "modelo";
export type ResultadoQwen4 = { ok: true } | { ok: false; codigo: CodigoFalloQwen4; motivo: string };

/** ¿Hay un cliente de Moonlight conectado? Lo dice `viaje cliente` (rc 0 sí, rc 1 no); `null` = no se pudo saber. */
export async function moonlightConectado(pa: Pick<Pa, "env" | "home" | "plat">): Promise<boolean | null> {
  const modoBin = enPath("modo", [path.join(pa.home, ".local", "bin")], pa.env, pa.plat);
  if (!modoBin) return null;
  let dirModo: string;
  try {
    dirModo = path.dirname(realpathSync(modoBin));
  } catch {
    return null;
  }
  // En modo Casa la conexión no aparece en el detalle de Viaje. Su CLI vive al lado de modo.
  const viaje = enPath("viaje", [dirModo], pa.env, pa.plat);
  if (!viaje) return false;
  const cliente = await correr(viaje, ["cliente"], { env: pa.env, plat: pa.plat, timeoutMs: 5000 });
  return cliente.codigo === 0 ? true : cliente.codigo === 1 ? false : null;
}

/** Lo que dicen `modo` y `viaje` sobre la GPU: libre (motivo ""), ocupada por un juego o Moonlight, o no se pudo saber. */
async function estadoGpu(
  pa: Pick<Pa, "env" | "home" | "plat">,
  { ignorarMoonlight = false }: OpcionesLevantarQwen4 = {},
): Promise<{ ocupada: boolean; motivo: string }> {
  const sinSaber = (motivo = ignorarMoonlight
    ? "no pude comprobar con modo si hay un juego en curso"
    : "no pude comprobar con modo si hay un juego o una sesión de Moonlight") => ({ ocupada: false, motivo });
  const opciones = { env: pa.env, plat: pa.plat, timeoutMs: 5000 };
  const modoBin = enPath("modo", [path.join(pa.home, ".local", "bin")], pa.env, pa.plat);
  if (!modoBin) return sinSaber();
  const modo = await correr(modoBin, ["estado", "--json"], opciones);
  let estado: unknown;
  try {
    estado = modo.codigo === 0 ? JSON.parse(modo.salida) : null;
  } catch {
    return sinSaber();
  }
  if (!estado || typeof estado !== "object") return sinSaber();
  const ocupada = { ocupada: true, motivo: ignorarMoonlight ? GPU_OCUPADA_JUEGO : GPU_OCUPADA };
  if (gpuEnUso(estado, ignorarMoonlight)) return ocupada;
  if (!ignorarMoonlight) {
    const conectado = await moonlightConectado(pa);
    if (conectado === null) return sinSaber("no pude comprobar si Moonlight está conectado");
    if (conectado) return ocupada;
  }
  return { ocupada: false, motivo: "" };
}

/** "" salvo que se vea un juego o Moonlight en curso. No carga la GPU: se puede mirar antes de admitir. */
export async function juegoEnCurso(pa: Pa): Promise<string> {
  if (pa.plat !== "linux") return "";
  const g = await estadoGpu(pa);
  return g.ocupada ? g.motivo : "";
}

/** Lo que se mira ANTES de admitir: nada que cargue la GPU. "" = sin objeción por ahora. */
function chequearQwen4(pa: Pa, modelos: Modelos): string {
  const excluir = JSON.parse(modelos.clave("excluir") || "[]") as string[];
  if (excluidoPor(QWEN4_LOCAL, excluir, "local") || excluidoPor(QWEN4_DSH, excluir, "dsh"))
    return "Qwen 4 está apagado en Ajustes";
  if (pa.plat !== "win32" && !enPath("node", [], pa.env, pa.plat)) return "node no está en el PATH (dsh lo necesita)";
  if (!existsSync(dshCorrer(pa.env)) || !dshBin(pa.env, pa.plat)) return "falta dsh o su runner";
  return "";
}

/** Arranca el servidor de Qwen 4 y devuelve un código estable de causa si falla (Privado). */
export async function levantarQwen4Estado(
  pa: Pick<Pa, "env" | "home" | "plat">,
  local: Pick<Local, "url" | "modelo">,
  opcionesLevantar: OpcionesLevantarQwen4 = {},
): Promise<ResultadoQwen4> {
  const url = local.url.replace(/\/$/, "");
  const unit = opcionesLevantar.unit || UNIT_QWEN4;
  const listo = async (timeoutMs = 3000) => {
    try {
      const r = await fetch(`${url}/v1/models`, { signal: AbortSignal.timeout(timeoutMs), redirect: "error" });
      if (!r.ok) return false;
      const cuerpo = (await r.json()) as { data?: { id?: unknown; aliases?: unknown }[] } | null;
      const excluir = opcionesLevantar.excluirAlias;
      return Boolean(cuerpo?.data?.some((m) => {
        const nombres = [
          ...(typeof m?.id === "string" ? [m.id] : []),
          ...(Array.isArray(m?.aliases) ? m.aliases.filter((a): a is string => typeof a === "string") : []),
        ];
        return nombres.includes(local.modelo) && (!excluir || !nombres.includes(excluir));
      }));
    } catch {
      return false;
    }
  };
  if (await listo()) return { ok: true };
  if (pa.plat !== "linux") {
    return { ok: false, codigo: "modelo", motivo: "Qwen 4 no responde y el arranque de su servicio requiere systemd de usuario en Linux" };
  }
  const opciones = { env: pa.env, plat: pa.plat, timeoutMs: 5000 };
  const servicio = await correr("systemctl", ["--user", "is-active", unit], opciones);
  const arrancar = !["active", "activating"].includes(servicio.salida.trim());
  if (arrancar) {
    const gpu = await estadoGpu(pa, opcionesLevantar);
    if (gpu.motivo) return { ok: false, codigo: gpu.ocupada ? "gpu-ocupada" : "arranque", motivo: gpu.motivo };
  }
  const tope = Date.now() + ESPERA_QWEN4_MS;
  if (arrancar) {
    const arranque = await correr("systemctl", ["--user", "start", unit], { ...opciones, timeoutMs: ESPERA_QWEN4_MS });
    if (arranque.codigo !== 0) return { ok: false, codigo: "arranque", motivo: `no pude arrancar ${unit}` };
    opcionesLevantar.alArrancar?.(unit);
  }
  while (true) {
    const queda = tope - Date.now();
    if (queda <= 0) break;
    if (await listo(Math.min(3000, queda))) return { ok: true };
    const pausa = Math.min(500, tope - Date.now());
    if (pausa > 0) await timers.setTimeout(pausa);
  }
  return { ok: false, codigo: "espera", motivo: "llama-server no llegó a servir Qwen 4" };
}

/**
 * Arranca el servidor de Qwen 4 (carga el modelo en la GPU) y espera a que sirva. Los workers lo llaman DESPUÉS de
 * la admisión (ejecutarOtro, con el puesto tomado), y Privado al usar el modelo. "" = listo.
 */
export async function levantarQwen4(
  pa: Pick<Pa, "env" | "home" | "plat">,
  local: Pick<Local, "url" | "modelo">,
  opciones: OpcionesLevantarQwen4 = {},
): Promise<string> {
  const r = await levantarQwen4Estado(pa, local, opciones);
  return r.ok ? "" : r.motivo;
}

/** Los chequeos de agy, codex, dsh/opencode y del servidor local: privacidad, el programa, la sesión, la key (motores/chequeo.ts). */
export function motoresDe(pa: Pa): Partial<Motores> {
  const mudo = { out: () => {}, err: () => {} };
  const datos = (l: LlamadaPa) => ({ proyecto: l.proyecto, tarea: l.tarea, auditarSha: l.auditarSha, env: pa.env, plat: pa.plat });
  return {
    chequearGemini: async (_m, l) => {
      const e = cuentaEnvDe(l.cuentaEnv);
      return chequeoAgy({ ...datos(l), envCuenta: conCuenta(pa.env, { sacar: e.quitar, poner: e.poner }) });
    },
    // Con -m, la suscripción o, si la persona lo eligió, también una clave de API; si lo eligió pa, reparto o el respaldo de un corte, sólo con la suscripción. Siempre la de la cuenta que va a correr.
    chequearCodex: async (m, l) => {
      const e = cuentaEnvDe(l.cuentaEnv);
      const elegido = !sinElegir(m, { env: pa.env, modelos: new Modelos(pa.env, mudo, pa.home, pa.plat), tipo: l.tipo, leer: l.leer, okDueno: l.okDueno, aprobados: l.pagoOk });
      return chequeoCodex({ ...datos(l), envCuenta: conCuenta(pa.env, { sacar: e.quitar, poner: e.poner }), sinPedirlo: l.modeloPedido && !l.vinoDeReparto ? undefined : m, elegido });
    },
    chequearGrok: async (_m, l) => (l.leer && pa.plat === "win32" ? `no sirve para ${GROK_SIN_LEER_WIN}` : chequeoGrok(datos(l))),
    chequearDsh: async (m, l) => {
      const modelos = new Modelos(pa.env, mudo, pa.home, pa.plat);
      const locales = localesDe(modelos);
      if (m !== QWEN4_DSH) return chequeoDsh(m, { ...datos(l), locales });
      const qwen = locales?.find(esQwen4Local);
      if (!qwen && !l.vinoDeReparto) return chequeoDsh(m, { ...datos(l), locales });
      // Antes de admitir sólo lo que no carga la GPU; el arranque de Qwen 4 lo hace ejecutarOtro, ya admitido.
      const motivo = qwen ? chequearQwen4(pa, modelos) : "Qwen 4 no está declarado como modelo local";
      // En el primer intento no hay una nube con cupo a la cual volver. En cola o relanzamiento decide quien llamó al chequeo.
      if (motivo && l.vinoDeReparto && l.modelo === m) {
        pa.io.err(`pa: no lanzo '${m}' (último recurso: local): ${motivo}.\n`);
        salir(95);
      }
      return motivo;
    },
    estadoLocal: (url, modelo) => localEstado(url, modelo, pa.env),
  };
}
