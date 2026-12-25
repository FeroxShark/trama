// El worker no puede decir «listo» con el chequeo en rojo (idea 70, 2026-12-21): cuando uno que escribe termina, pa repite el comando de
// «Cómo verificar» y, si da rojo de verdad, se lo devuelve UNA vez con la salida. Va alrededor de `ejecutar`, por donde pasan todos los
// motores (Claude, agy, codex, opencode…), así que no depende de los hooks de ninguno. Si sigue en rojo, el RESULTADO y el `.hilo`
// (`verificacion=rojo`) quedan marcados. No se devuelve: una lectura, sin comando, lo que pa no pudo repetir (o pasó el tope, o el turno de pruebas estaba ocupado: `verificacion=ocupado`), un worker
// que frenó por falta de información, ni sin turnos o plata para arreglarlo.
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { escribirAtomicoSync } from "../base/archivo.ts";
import { argsClaude, carpetaProyectos, escribirRunning, hiloPoner, rutaGuardia, type Corrida, type Lanzamiento, type OpcionesLanzar } from "./lanzar.ts";
import { pasosDeCodex } from "./motores/salida.ts";
import { VAR_CORRIDA } from "./procesos-corrida.ts";
import { resumenTranscript } from "./despertar.ts";
import { campoJson, decisionEsNada, faltaDe, leerSalida, rutaPrimera, textoResultado, transcriptDe } from "./resultado-lanzar.ts";
import { secretoDelResumen } from "./seguir-con.ts";
import { anotarVerificacion, LINEAS_VERIFICADOR, repetirVerificacion, ultimasLineas, type Verificado } from "./verificar.ts";

type Json = Record<string, unknown>;
type Ejecutar = NonNullable<OpcionesLanzar["ejecutar"]>;

/** Con menos turnos que éstos no se llega a arreglar nada: no se devuelve. */
export const MIN_TURNOS_DEVOLUCION = 5;

const esObj = (x: unknown): x is Json => !!x && typeof x === "object" && !Array.isArray(x);

/** ¿Terminó bien y con su bloque RESULTADO? */
const conReporte = (rc: number, j: Json | null): j is Json => rc === 0 && j !== null && j.is_error !== true && textoResultado(j).includes("RESULTADO:");

/** Suma dos usos del mismo motor (números con números, por clave); lo que no es un número queda como en el último. */
function sumar(a: unknown, b: unknown): unknown {
  if (typeof a === "number" && typeof b === "number") return a + b;
  if (esObj(a) && esObj(b)) return Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map((k) => [k, k in a && k in b ? sumar(a[k], b[k]) : (b[k] ?? a[k])]));
  return b ?? a;
}

/** `base` con los turnos, el tiempo, la plata y los tokens de las dos vueltas: medicion.tsv y la línea de stats cuentan la corrida entera. */
export function conUsoDeLasDos(base: Json, primera: Json, segunda: Json | null): Json {
  const r = { ...base };
  if (segunda) for (const k of ["num_turns", "duration_ms", "duration_api_ms", "total_cost_usd", "usage", "modelUsage"]) if (k in primera || k in segunda) r[k] = sumar(primera[k], segunda[k]);
  return r;
}

/** Los motores que retoman la conversación (el CLI de claude y Grok); los demás arrancan de cero con la tarea y lo que ya hicieron. */
const conSesion = (c: Corrida) => !c.motor || c.motor === "claude" || c.motor === "ollama" || c.motor === "grok";

/**
 * Las respuestas del modelo en esta vuelta, que es lo que cuenta `--max-turns`; null si no se sabe. `num_turns` no sirve: suma uno por
 * herramienta (dio 6 en una corrida que entró en `--max-turns 2`). Del transcript o, sin él, del contador del latido.
 */
function respuestas(lz: Lanzamiento, j: Json): number | null {
  const r = resumenTranscript(transcriptDe(j, carpetaProyectos(lz.pa)) || lz.transcript, lz.inicio * 1000);
  if (r?.turnos) return r.turnos;
  try {
    return Number(/^[1-9][0-9]*/.exec(readFileSync(`${lz.hb}.turnos`, "utf8"))?.[0]) || null;
  } catch {
    return null;
  }
}

/** Los turnos que le quedan de su tope; null = corre sin tope. Codex cuenta pasos y no mensajes. */
function turnosQueQuedan(lz: Lanzamiento, j: Json, stream: string): number | null {
  const { c } = lz;
  const tope = Number(c.maxTurns) || 0;
  if (!tope) return null;
  const usados = Number(j.num_turns) || 0;
  if (conSesion(c)) return tope - (respuestas(lz, j) ?? usados);
  return tope - Math.max(usados, c.motor === "codex" && existsSync(stream) ? pasosDeCodex(readFileSync(stream, "utf8")) : 0);
}

/** El resultado que ya había dado, para el que lo lea si `pa` se cae antes de cerrar la segunda vuelta: lo primero que dice es eso. */
const comoPrimera = (j: Json): Json => ({
  ...j,
  result: textoResultado(j).replace(/^([*#> \t-]*RESULTADO[*]*:[*]*)[ \t]*/m, "$1 (Es el primer resultado: su prueba dio rojo y se cortó mientras lo corregía.) "),
});

const mensaje = (v: Verificado) =>
  [
    `Terminaste, pero pa repitió tu verificación y da rojo (código ${v.rc}).`,
    `Comando: ${v.cmd ?? ""}${v.cwd ? ` (en ${v.cwd})` : ""}`,
    `Salida (últimas ${LINEAS_VERIFICADOR} líneas):`,
    "```",
    ultimasLineas(v.salida) || "(sin salida)",
    "```",
    "Arreglá la causa (no el chequeo), corré ese comando hasta que salga 0 y commiteá. Es la única vez que te lo devuelvo.",
    "Si el rojo no es de tu cambio (ya estaba, o es del entorno), no lo tapes: decilo en RESULTADO con el dato que lo muestra.",
    "Cerrá con el bloque entero de siempre: lo que habías hecho más este arreglo.",
  ].join("\n");

const tareaSinSesion = (c: Corrida, j: Json, v: Verificado) =>
  `${c.tarea}\n\n---\nESTA TAREA YA LA HICISTE, en esta misma carpeta y esta misma rama: no arranques de cero (mirá git log y git status). Tu resultado fue:\n${textoResultado(j).slice(0, 4000)}\n\n${mensaje(v)}`;

/** Deja la corrida lista para la segunda vuelta y devuelve cómo volver a lo de antes. */
function preparar(lz: Lanzamiento, j: Json, v: Verificado, quedan: number | null, plata: number | null): () => void {
  const { pa, c } = lz;
  const antes = { tarea: c.tarea, resume: c.resume, sid: c.sid, maxTurns: c.maxTurns, maxBudget: c.maxBudget };
  const { args, envClaude } = lz;
  const sid = campoJson(j, "session_id");
  if (conSesion(c) && sid) Object.assign(c, { resume: true, sid, tarea: mensaje(v) });
  else c.tarea = tareaSinSesion(c, j, v);
  if (quedan !== null) {
    c.maxTurns = String(quedan);
    lz.envClaude = { ...envClaude, PA_MAX_TURNS: c.maxTurns };
  }
  if (plata !== null) c.maxBudget = String(plata);
  lz.args = argsClaude(pa, c, { contrato: lz.contrato, settings: lz.settings, nombre: lz.nombreWorker });
  rmSync(`${lz.hb}.turnos`, { force: true });
  return () => {
    Object.assign(c, antes);
    Object.assign(lz, { args, envClaude });
  };
}

/** La segunda vuelta. El stream de los motores que lo pisan (agy, codex, opencode) queda con las dos. */
async function otraVuelta(ejecutar: Ejecutar, lz: Lanzamiento, j: Json, op: Parameters<Ejecutar>[1], stream: string, volver: () => void): Promise<{ rc: number; j: Json | null }> {
  const previo = `${stream}.previo`;
  const hay = existsSync(stream);
  if (hay) renameSync(stream, previo);
  try {
    escribirAtomicoSync(rutaPrimera(lz.out), JSON.stringify(comoPrimera(j)));
    await hiloPoner(lz.dir, lz.c.ts, "verificacion", "rojo"); // si se cae acá, la rama no puede pasar por buena
    rmSync(lz.out, { force: true }); // un motor que muere sin escribirlo no puede pasar por el resultado de antes
    const rc = await ejecutar(lz, op);
    return { rc, j: leerSalida(lz.out) };
  } finally {
    volver();
    if (hay) {
      writeFileSync(stream, readFileSync(previo, "utf8").replace(/\n*$/, "\n") + (existsSync(stream) ? readFileSync(stream, "utf8") : ""));
      rmSync(previo, { force: true });
    }
  }
}

/** `ejecutar`, con la verificación repetida al terminar y una sola devolución si da rojo. */
export function conDevolucion(ejecutar: Ejecutar): Ejecutar {
  let devuelto = false;
  return async (lz, op) => {
    const rc = await ejecutar(lz, op);
    const { pa, c } = lz;
    const j = leerSalida(lz.out);
    if (lz.matado || c.leer || !c.usaWorktree || pa.env.PA_INTENTO_OBJETIVO || lz.envClaude.PA_CIERRE || !conReporte(rc, j)) return rc;
    const repetir = (x: Json) => repetirVerificacion({ ...pa, env: { ...pa.env, [VAR_CORRIDA]: c.ts } }, c.tareaJefe, c.rutaTrabajo, textoResultado(x), rutaGuardia(pa));
    const enRojo = (x: Verificado): boolean => x.rc !== 0 && !x.noRepetible;
    // El motor ya salió: mientras se verifica, el `.running` queda a nombre de pa (si no, la corrida parece muerta).
    lz.hijo = null;
    escribirRunning(lz);
    try {
      let v = await repetir(j);
      if (v && enRojo(v) && !devuelto && !lz.matado) {
        const stream = path.join(lz.dir, `${c.ts}.stream.jsonl`);
        const quedan = turnosQueQuedan(lz, j, stream);
        const plata = Number(c.maxBudget) > 0 ? Math.round((Number(c.maxBudget) - (Number(j.total_cost_usd) || 0)) * 10_000) / 10_000 : null;
        const falta = faltaDe(textoResultado(j));
        const no =
          falta && !decisionEsNada(falta) ? "no se lo devolví: frenó por falta de información"
          : quedan !== null && quedan < MIN_TURNOS_DEVOLUCION ? "no se lo devolví: no le quedan turnos"
          : plata !== null && plata <= 0 ? "no se lo devolví: gastó su tope de plata"
          : !conSesion(c) && secretoDelResumen(c.motor ?? "", c.modelo, tareaSinSesion(c, j, v)) ? "no se lo devolví: la salida parece traer un secreto"
          : "";
        if (no) v.nota = no;
        else {
          devuelto = true;
          pa.io.err(`pa: el chequeo de '${c.slug}' da rojo (rc ${v.rc}): se lo devuelvo una vez para que lo arregle…\n`);
          const segunda = await otraVuelta(ejecutar, lz, j, op, stream, preparar(lz, j, v, quedan, plata)).catch(() => ({ rc: 1, j: null }));
          const sirve = conReporte(segunda.rc, segunda.j);
          // Si la segunda vuelta no llegó a cerrar (sin cupo, sin turnos), vale el resultado que ya había dado, con lo que gastaron las dos.
          const queda = conUsoDeLasDos(sirve ? segunda.j! : j, j, segunda.j);
          escribirAtomicoSync(lz.out, JSON.stringify(queda));
          rmSync(rutaPrimera(lz.out), { force: true });
          if (lz.matado) return segunda.rc;
          v = await repetir(queda);
          if (v) v.nota = enRojo(v) ? (sirve ? "se lo devolví una vez y sigue en rojo" : "se lo devolví y no llegó a terminar el arreglo") : v.noRepetible ? "ya se lo había devuelto en rojo" : "arreglado al devolvérselo";
        }
      }
      anotarVerificacion(c.ts, v);
      if (v) await hiloPoner(lz.dir, c.ts, "verificacion", enRojo(v) ? "rojo" : v.ocupado ? "ocupado" : v.noRepetible ? "no-repetida" : "ok");
    } catch (e) {
      pa.io.err(`pa: no pude repetir la verificación de '${c.slug}': ${(e as Error).message}\n`);
    }
    return rc;
  };
}
