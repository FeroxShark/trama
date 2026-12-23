import { stripVTControlCharacters } from "node:util";
import { esLimiteDeClaude } from "../../limite-claude.ts";
import { redactar } from "../../acp.ts";
import { canonico } from "./modelo-canonico.ts";
import { eventos } from "./motores/salida.ts";

const CODIGOS: Record<number, string> = {
  0: "ok",
  1: "el worker falló",
  2: "error de uso",
  75: "ya hay uno corriendo (o el tope global PA_TOPE está lleno)",
  76: "límite de sesión de la suscripción",
  77: "API sobrecargada",
  78: "terminó sin RESULTADO",
  79: "--integrar se negó",
  80: "--integrar chocó",
  81: "la instalación de claude está rota",
  84: "claude no está en el PATH",
  97: "OpenCode cortó por límite de uso",
  130: "corrida interrumpida",
};

const SIN_DATO = "sin dato";
const CAMPO = /^[*#> \t-]*(RESULTADO|ARCHIVOS|DECISI[OÓ]N|SIGUE|VERIFICACI[OÓ]N|PROBAR|PREGUNTA|FREN[OÓ]|HALLAZGO|FALTA|CAMBIO)\**:\**[ \t]*/gim;

export function camposAutopsia(texto: string) {
  const encabezados = [...texto.matchAll(CAMPO)];
  const campos = new Map(encabezados.map((m, i) => [
    m[1]!.toUpperCase().replace("FRENO", "FRENÓ"),
    texto.slice(m.index + m[0].length, encabezados[i + 1]?.index ?? texto.length).trim(),
  ]));
  return { hayResultado: campos.has("RESULTADO"), freno: campos.get("FRENÓ") ?? "", falta: campos.get("FALTA") ?? "" };
}

type Objeto = Record<string, unknown>;
const objeto = (x: unknown): Objeto | undefined => x && typeof x === "object" && !Array.isArray(x) ? x as Objeto : undefined;
const texto = (x: unknown) => typeof x === "string" ? x : "";

function ultimasHerramientas(transcript: string): string[] {
  const herramientas: string[] = [];
  const vistas = new Set<unknown>();
  const agregar = (x: unknown, id?: string | number) => {
    if (typeof x !== "string" || !x.trim() || vistas.has(id)) return;
    if (id !== undefined) vistas.add(id);
    herramientas.push(x.replace(/[\r\n]+/g, " "));
  };
  for (const e of eventos(transcript)) {
    const contenido = objeto(e.message)?.content;
    if (Array.isArray(contenido)) {
      for (const bloque of contenido) {
        const b = objeto(bloque);
        if (b?.type === "tool_use") agregar(b.name);
      }
    }
    if (e.type === "tool_call") agregar(e.tool);
    if (e.type === "tool_use") agregar(objeto(e.part)?.tool ?? e.name);
    const paso = objeto(e.step_update);
    if (paso?.step_type === "tool") agregar(paso.tool_name, typeof paso.step_index === "number" ? paso.step_index : undefined);
    const item = objeto(e.item);
    if ((e.type === "item.started" || e.type === "item.completed") && item) {
      const id = texto(item.id) || undefined;
      if (item.type === "command_execution" || item.type === "file_change" || item.type === "web_search") agregar(item.type, id);
      if (item.type === "mcp_tool_call") agregar(item.tool, id);
    }
  }
  return herramientas.slice(-5);
}

const ERROR = /error|fail|denied|traceback/i;

function ultimosErrores(...fuentes: string[]): string[] {
  for (const fuente of fuentes) {
    const lineas = stripVTControlCharacters(fuente).split(/\r?\n/).filter((l) => ERROR.test(l)).slice(-15);
    if (lineas.length) return lineas.map((l) => {
      const seguro = redactar(l);
      const inicio = seguro.length > 320 ? Math.max(0, seguro.search(ERROR) - 80) : 0;
      return (inicio ? "…" : "") + seguro.slice(inicio, inicio + 320) + (seguro.length > inicio + 320 ? "…" : "");
    });
  }
  return [];
}

function lista(lineas: string[]): string[] {
  return (lineas.length ? lineas : [SIN_DATO]).map((linea) => `    ${linea}`);
}

function dato(x: unknown): string {
  if (typeof x === "number" && Number.isFinite(x)) return String(x);
  return texto(x).trim() || SIN_DATO;
}

export function autopsia(o: { proj: string; id: string; rc: number; salidaJson: Objeto | null; transcript?: string; log?: string }): string {
  const j = o.salidaJson;
  const resultado = texto(j?.result);
  const { freno, falta } = camposAutopsia(resultado);
  const modelo = j?.modelo || j?.model || j?.modelo_local || Object.keys(objeto(j?.modelUsage) ?? {}).join(", ");
  const { effort } = canonico(texto(modelo), texto(j?.effort));
  const duracion = typeof j?.duration_ms === "number" && Number.isFinite(j.duration_ms) ? `${j.duration_ms / 1000} s` : SIN_DATO;
  const tope = j?.topeTurnos === true || j?.subtype === "error_max_turns";
  const sesion = o.rc === 76 || j?.limiteSesion === true || esLimiteDeClaude(resultado, j);
  const herramientas = ultimasHerramientas(o.transcript ?? "");
  const errores = ultimosErrores(o.log ?? "", o.transcript ?? "", resultado);
  return [
    `# Autopsia de ${o.proj}/${o.id}`,
    "",
    `- rc: ${o.rc} (${CODIGOS[o.rc] ?? SIN_DATO})`,
    `- Modelo: ${dato(modelo)} · Effort: ${dato(effort)} · Motor: ${dato(j?.motor)}`,
    `- Turnos: ${dato(j?.num_turns)} · Duración: ${duracion}`,
    `- Tope de turnos: ${tope ? "sí" : j?.topeTurnos === false || j?.subtype ? "no" : SIN_DATO}`,
    `- Límite de sesión: ${sesion ? "sí" : j?.limiteSesion === false || j?.subtype ? "no" : SIN_DATO}`,
    "",
    "## Últimas herramientas",
    "",
    ...lista(herramientas.map((h) => redactar(h))),
    "",
    "## Últimos errores",
    "",
    ...lista(errores),
    "",
    "## FRENÓ",
    "",
    ...lista(freno ? redactar(freno).split(/\r?\n/) : []),
    "",
    "## FALTA",
    "",
    ...lista(falta ? redactar(falta).split(/\r?\n/) : []),
    "",
  ].join("\n");
}
