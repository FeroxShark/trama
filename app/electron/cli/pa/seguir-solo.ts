// Un ayudante que frena a medias por algo que no necesita a nadie (se le llenó el contexto, se quedó sin turnos o sin tiempo) sigue solo:
// una corrida nueva y limpia en la misma rama, lo mismo que `--seguir-con`. Va al cierre, después de la devolución (devolver.ts) y antes
// del `.listo`: así el líder se entera de una sola vez. Hasta dos por pedido, y ninguna si la vuelta no agregó commits.
// Deja en el `.hilo`: `a_medias=<causa>`, `continua=<id de la que sigue>` y `continua_vuelta=<1|2>` (en la que frenó, no en la que sigue).
import path from "node:path";
import { hallarCodex } from "../../binario.ts";
import { git } from "../base/git.ts";
import { escribirAtomicoSync } from "../base/archivo.ts";
import { esEjecutable } from "../base/buscar.ts";
import { sesionCodex } from "../codex-sesion.ts";
import { argsHijo, lanzarAsync } from "./async.ts";
import { Salida, type Pa } from "./entorno.ts";
import { hiloPoner, type Lanzamiento } from "./lanzar.ts";
import { conCuenta } from "./motores/llamada.ts";
import type { Llamada } from "./politica.ts";
import { esCodex, Modelos } from "./modelos.ts";
import { pagoSinElegir } from "./pago.ts";
import { campoDe, campoJson, decisionDe, decisionEsNada, faltaDe, leerCampo, leerSalida, sigueDe, textoResultado } from "./resultado-lanzar.ts";
import { armarSeguirCon, secretoDelResumen } from "./seguir-con.ts";

/** Cuántas veces sigue solo un mismo pedido. */
export const MAX_CONTINUACIONES = 2;

export type CausaMedias = "contexto" | "turnos" | "tiempo";

export interface Cierre {
  /** El resultado entero del ayudante. */
  texto: string;
  rc: number;
  leer?: boolean;
  /** Lo pararon a mano. */
  matado?: boolean;
  /** Se acabó el uso del modelo. */
  sinUso?: boolean;
  /** Llegó a su tope de turnos y `pa` le pidió el cierre. */
  sinTurnos?: boolean;
  /** `pa` le devolvió su prueba en rojo y siguió en rojo. */
  rojoDosVeces?: boolean;
  /** Lo cortó un control de seguridad del modelo. */
  seguridad?: boolean;
}

export interface Clasificado {
  /** Por qué quedó a medias; "" = no quedó a medias por esto. */
  causa: CausaMedias | "";
  sigue: boolean;
  /** Si no sigue: por qué. */
  porque: string;
}

const RECURSO = String.raw`(contexto|turnos|tiempo)(?![a-záéíóúñ])`;
/** Tienen que hablar de sí mismo («corté porque…», «me quedé sin…», «se me llenaba…»): una tarea sobre el contexto también lo nombra. */
const CORTES = [
  String.raw`(?:cort|fren|par|dej)(?:é|e)(?![a-záéíóúñ])[^.]{0,80}?\bpor(?:que)?\b[^.]{0,60}?`,
  String.raw`\bme (?:qued(?:é|e|aba|a)|estaba quedando) (?:ya )?(?:sin|con poco|poco|poca|pocos)\s+(?:m[aá]s )?`,
  String.raw`\bse me (?:estaba )?(?:llen|acab|termin|agot)[a-záéíóú]*\s+(?:ya )?(?:el |los )?`,
].map((r) => new RegExp(`(?<!\\bno )${r}${RECURSO}`, "i"));

/** El corte lo hizo un freno de seguridad: eso lo mira una persona o el líder. */
const POR_FRENO = [
  /(?:cort|fren|par)(?:é|e)(?![a-záéíóúñ])[^.]{0,80}?\b(?:candado|freno|hook|permisos?|seguridad)\b/i,
  /\b(?:candado|freno|hook|control de seguridad)\b[^.]{0,60}?\bno me (?:dej|permit)/i,
];

/** Lo que le toca al líder después de un trabajo terminado: no es trabajo que falte. */
const DEL_LIDER = /^(?:(?:s[oó]lo |ya )*(?:falta |queda )?)?(?:que (?:el|la) (?:jefe|líder|lider)\b|(?:el|la) (?:jefe|líder|lider)\b|integr|despleg|public|instal|merge|revis(?:ar|e) (?:e integrar|la rama|y integrar))/i;

/** ¿El SIGUE dice qué trabajo falta? */
export function sigueConcreto(sigue: string): boolean {
  const s = sigue.replace(/\*/g, "").trim();
  return s.length >= 15 && !decisionEsNada(s) && !/^nada\b/i.test(s) && !DEL_LIDER.test(s);
}

/** ¿Quedó a medias, y puede seguir solo? Pura: sólo mira lo que se le pasa. */
export function clasificarCierre(x: Cierre): Clasificado {
  const resultado = campoDe("RESULTADO", x.texto, true);
  const sigue = sigueConcreto(sigueDe(x.texto, true));
  let causa: CausaMedias | "" = "";
  for (const r of CORTES) {
    const m = r.exec(resultado);
    if (m) {
      causa = m[1]!.toLowerCase() as CausaMedias;
      break;
    }
  }
  if (!causa && x.sinTurnos && sigue) causa = "turnos";
  const no = (porque: string): Clasificado => ({ causa, sigue: false, porque });
  if (x.matado) return no("lo pararon a mano");
  if (x.sinUso) return no("se acabó el uso del modelo");
  if (x.rc !== 0) return no("no terminó bien");
  if (x.leer) return no("es una lectura");
  if (!causa) return no("terminó");
  if (x.seguridad || POR_FRENO.some((r) => r.test(resultado))) return no("chocó con un freno de seguridad");
  if (x.rojoDosVeces) return no("su prueba dio rojo dos veces");
  const falta = faltaDe(x.texto);
  if (falta && !decisionEsNada(falta)) return no("le falta información");
  const decision = decisionDe(x.texto);
  if (decision && !decisionEsNada(decision)) return no("pide una decisión");
  if (!sigue) return no("no dejó anotado qué falta");
  return { causa, sigue: true, porque: "" };
}

/** Qué vuelta es la corrida `ts` (0 = la que pidió el líder): lo dice la que la lanzó, así un `--seguir-con` a mano empieza de cero. */
export function vueltaDe(dir: string, anterior: string, ts: string): number {
  if (!anterior || anterior === "-") return 0;
  const h = path.join(dir, `${anterior}.hilo`);
  return leerCampo(h, "continua") === ts ? Number(leerCampo(h, "continua_vuelta")) || 0 : 0;
}

/** Los commits propios de esta vuelta: ni los que ya estaban ni lo que trajo un merge. null = no se sabe. */
async function commitsDeLaVuelta(l: Lanzamiento): Promise<number | null> {
  const { c, pa } = l;
  const r = await git(["-C", c.rutaTrabajo, "rev-list", "--count", "--first-parent", "--no-merges", `--since=@${l.inicio}`, `${c.base || "HEAD"}..HEAD`], { env: pa.env });
  return r.codigo === 0 ? Number(r.salida.trim()) : null;
}

const COMO: Record<CausaMedias, string> = { contexto: "se le llenó el contexto", turnos: "se quedó sin turnos", tiempo: "se quedó sin tiempo" };

/** El pedido para la que sigue: en un renglón, para que nada de lo que escribió el ayudante se lea como una sección del encargo. */
export const pedidoDeSeguir = (causa: CausaMedias, sigue: string): string =>
  [
    `La corrida anterior frenó a medias porque ${COMO[causa]}. No hace falta que conteste nadie: seguí vos desde donde quedó.`,
    `- Lo que dejó anotado que falta: ${sigue.replace(/\s+/g, " ").trim()}`,
    "- No rehagas lo que ya está en la rama. Buscá con grep y leé sólo el tramo que necesites, y commiteá cada paso apenas compila.",
    "- Cerrá con el bloque RESULTADO de siempre, contando lo de esta parte: lo anterior lo suma pa.",
  ].join("\n");

const TOPE_ANTES = 900;
const DE_PA = /^(?:pa: |verificado por pa|sin comando verificable)/;

/** `texto` con lo que ya había contado la corrida anterior, abajo del renglón RESULTADO (como los avisos de `pa`). */
export function sumarAnterior(texto: string, anterior: string, id: string): string {
  const cabecera = /^[*#> \t-]*RESULTADO[*]*:[^\r\n]*/m.exec(texto);
  const lineas = campoDe("RESULTADO", anterior, true).split("\n").map((s) => s.trim()).filter((s) => s && !DE_PA.test(s));
  if (!lineas.length) return texto;
  // Lo que la anterior ya traía sumado va aparte, así la tercera parte cuenta las dos.
  const previas = lineas.filter((s) => s.startsWith("Antes, en "));
  const suyo = lineas.filter((s) => !s.startsWith("Antes, en ")).join(" ");
  const corto = [...suyo].length > TOPE_ANTES ? `${[...suyo].slice(0, TOPE_ANTES - 1).join("")}…` : suyo;
  const suma = [...previas, `Antes, en ${id} (frenó a medias y siguió solo): ${corto}`].join("\n");
  // La que siguió pudo morir sin su bloque (un error del servicio, sin uso): lo anterior va al final, que si no, no llega nunca.
  if (!cabecera) return texto ? `${texto}\n\n${suma}` : suma;
  const i = cabecera.index + cabecera[0].length;
  return `${texto.slice(0, i)}\n${suma}${texto.slice(i)}`;
}

/** ¿Codex entra con la suscripción, en la cuenta de esta corrida? El nombre del modelo no dice que cobra: con clave de API se paga por uso. */
function codexConSuscripcion(pa: Pa, cuenta: Lanzamiento["c"]["cuentaEnv"]): boolean {
  const env = conCuenta(pa.env, { sacar: cuenta?.quitar, poner: cuenta?.poner });
  const bin = hallarCodex(env, pa.home, (f) => esEjecutable(f, pa.plat), pa.plat);
  return !!bin && sesionCodex(bin, { env, home: pa.home, plat: pa.plat }) === "chatgpt";
}

/**
 * El cierre de una corrida: anota si quedó a medias, lanza la que sigue y, si ésta ya era una continuación, le suma lo anterior.
 * Se llama con el puesto todavía tomado: la que sigue hace cola y entra cuando ésta lo suelta. Devuelve si siguió sola.
 */
export async function seguirSolo(pa: Pa, llamada: Llamada, l: Lanzamiento, rc: number, o: { comando?: string[]; vueltas?: number; pausaMs?: number } = {}): Promise<boolean> {
  const { c, dir } = l;
  const j = leerSalida(l.out);
  if (!j) return false;
  const texto = textoResultado(j);
  const anterior = llamada.retomaDe;
  const vuelta = vueltaDe(dir, anterior, c.ts);
  if (vuelta > 0) escribirAtomicoSync(l.out, JSON.stringify({ ...j, result: sumarAnterior(texto, textoResultado(leerSalida(path.join(dir, `${anterior}.json`))), anterior) }));
  const k = clasificarCierre({
    texto,
    rc,
    leer: Boolean(c.leer),
    matado: l.matado,
    sinUso: Boolean(l.cupoCorte || l.finPorCupo || l.esperaCupo || l.topeUso || l.sinPago),
    sinTurnos: Boolean(l.jsonPrevio),
    rojoDosVeces: leerCampo(path.join(dir, `${c.ts}.hilo`), "verificacion") === "rojo" && texto.includes("· se lo devolví"),
    seguridad: Number(j.safety_stops) > 0 || campoJson(j, "stop_reason") === "refusal",
  });
  if (rc !== 0 || !k.causa || c.leer) return false;
  await hiloPoner(dir, c.ts, "a_medias", k.causa);
  const no = (porque: string): false => {
    pa.io.err(`pa: ${c.ts} quedó a medias (${COMO[k.causa as CausaMedias]}) y no sigue solo: ${porque}.\n`);
    return false;
  };
  if (!k.sigue) return no(k.porque);
  const modelos = new Modelos(pa.env, pa.io, pa.home, pa.plat);
  if (!modelos.seguirSolo()) return no("está apagado en Ajustes");
  if (!c.usaWorktree || !c.rama || c.actualizar || pa.env.PA_INTENTO_OBJETIVO) return no("no tiene una rama propia para seguir");
  if (vuelta >= MAX_CONTINUACIONES) return no(`ya siguió ${MAX_CONTINUACIONES} veces`);
  const commits = await commitsDeLaVuelta(l);
  if (!commits) return no(commits === null ? "no pude mirar sus commits" : "esta vuelta no agregó commits");
  // Un modelo que se paga aparte lo aprueba una persona cada vez: lo que aprobó para la primera vuelta no alcanza para otra.
  if (l.pagadoUsd !== undefined || pagoSinElegir(c.modelo, { env: pa.env, modelos, tipo: c.tipo ?? "", leer: false, okDueno: false, aprobados: "" })) return no("su modelo se paga aparte");
  if (esCodex(c.modelo) && !codexConSuscripcion(pa, c.cuentaEnv)) return no("su modelo se paga aparte (codex no entra con la suscripción de ChatGPT, o no pude comprobarlo: `codex login status`)");
  const tope = Number(c.maxBudget) || 0;
  const plata = tope > 0 ? Math.round((tope - (Number(j.total_cost_usd) || 0)) * 10_000) / 10_000 : 0;
  if (tope > 0 && plata <= 0) return no("gastó su tope de plata");
  const extra = pedidoDeSeguir(k.causa, sigueDe(texto, true));
  const t = await armarSeguirCon(pa, { slug: c.slug, dir }, c.ts, c.modelo, extra, COMO[k.causa], true);
  if (!t.ok) return no(t.mensaje.replace(/^pa: /, "").trim());
  const secreto = secretoDelResumen(c.motor ?? "claude", c.modelo, t.tarea, llamada.localModelo ?? "");
  if (secreto) return no(secreto);
  const env = { ...pa.env, PA_JEFE: c.jefe, PA_JEFE_ID: c.jefeId };
  for (const v of ["PA_TS", "PA_ID_RESERVADO", "PA_RITMO_PEDIDO", "PA_SIGUE_ESPERA"]) delete (env as Record<string, unknown>)[v];
  let dijo = "";
  let id = "";
  try {
    id = await lanzarAsync(
      { ...pa, env, io: { out: () => {}, err: (s) => void (dijo += s) } },
      {
        proyecto: c.proyecto,
        slug: c.slug,
        dir,
        leer: false,
        hijoArgs: argsHijo({
          proyecto: c.proyecto,
          modelo: c.modelo,
          mcp: c.conMcp,
          web: llamada.web,
          maxTurns: llamada.maxTurns || 0,
          maxTurnsDefault: !llamada.maxTurnsDado,
          maxBudget: plata ? String(plata) : "",
          retomaDe: c.ts,
          force: llamada.force,
          tipo: c.tipo,
          fase: c.fase,
          tareaId: c.tareaId,
          subtarea: c.subtarea,
          titulo: c.titulo,
          indivisible: llamada.indivisible,
          okDueno: llamada.okDueno,
          cuenta: llamada.cuenta,
          espejo: llamada.espejo,
          effortPedido: llamada.esfuerzoPedido,
          preset: llamada.preset,
          advisor: llamada.advisor,
          autocompactPedido: llamada.autocompactPedido,
        }),
        tarea: t.tarea,
        // Lo que agrega `pa` no es un pedido de la persona.
        pedidos: t.pedidos.filter((p) => p !== extra.trim()),
        pedido: { tarea: t.tarea, modelo: c.modelo, effort: c.esfuerzo, cuenta: llamada.cuenta, titulo: c.titulo },
        pagoOk: "",
        comando: o.comando,
        vueltas: o.vueltas,
        pausaMs: o.pausaMs,
      },
    );
  } catch (e) {
    return no(`no pude lanzar la que sigue${e instanceof Salida ? "" : ` (${(e as Error).message})`}: ${dijo.replace(/\s+/g, " ").trim().slice(0, 300)}`);
  }
  await hiloPoner(dir, c.ts, "continua_vuelta", String(vuelta + 1));
  await hiloPoner(dir, c.ts, "continua", id);
  return true;
}
