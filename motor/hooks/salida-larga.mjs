#!/usr/bin/env node
// salida-larga.mjs — PostToolUse de Bash y PowerShell, en workers y líderes del `claude` oficial: una salida de más de TOPE caracteres
// entra al chat con el principio, el final y la ruta del archivo donde quedó entera. Lo que entra se relee en cada turno siguiente.
//
// Claude Code ya guarda lo que pasa de 30 000, pero muestra sólo los primeros 2 KB: acá se cambia por principio y final. Los comandos
// que fallan no pasan por acá (van por PostToolUseFailure, que no deja cambiar la salida): Claude Code les saca el medio, y para que no
// les falte el final `pa` y la app fijan BASH_MAX_OUTPUT_LENGTH. Ante cualquier error no dice nada y la salida entra como venía.
import { closeSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, writeFileSync } from "node:fs";
import path from "node:path";

/** Con menos, volver a pedir lo recortado cuesta casi lo que se ahorra (medido el 2026-12-24, `docs/reglas/procesos.md`). */
const TOPE = 16_000;
/** Lo que queda de cada punta. */
const PUNTA = 2_000;

/** Los primeros PUNTA caracteres, hasta el último renglón entero (si el corte no deja casi nada, a mitad de renglón). */
function principio(texto) {
  const t = texto.slice(0, PUNTA);
  const i = t.lastIndexOf("\n");
  return (i > PUNTA / 2 ? t.slice(0, i) : t).replace(/[\uD800-\uDBFF\uFFFD]$/, "");
}
function final(texto) {
  const t = texto.slice(-PUNTA);
  const i = t.indexOf("\n");
  return (i >= 0 && i < PUNTA / 2 ? t.slice(i + 1) : t).replace(/^[\uDC00-\uDFFF\uFFFD]+/, "");
}

/** Las dos puntas de un archivo que ya guardó Claude Code, sin leerlo entero: puede pesar cientos de megas. */
function puntasDe(archivo) {
  const fd = openSync(archivo, "r");
  try {
    const { size } = fstatSync(fd);
    const largo = Math.min(size, PUNTA * 4); // un carácter ocupa hasta 4 bytes
    const trozo = (desde) => {
      const b = Buffer.alloc(largo);
      return b.subarray(0, readSync(fd, b, 0, largo, desde)).toString("utf8");
    };
    return { inicio: principio(trozo(0)), fin: final(trozo(size - largo)) };
  } finally {
    closeSync(fd);
  }
}

/** Donde Claude Code guarda las suyas (`<transcript sin .jsonl>/tool-results/`): las puede leer sin permiso y las limpia él. */
function guardar(d, texto) {
  if (typeof d.transcript_path !== "string" || !d.transcript_path.endsWith(".jsonl") || !/^[\w-]+$/.test(d.tool_use_id ?? "")) return null;
  const dir = path.join(d.transcript_path.slice(0, -".jsonl".length), "tool-results");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const archivo = path.join(dir, `${d.tool_use_id}-entera.txt`);
  writeFileSync(archivo, texto, { mode: 0o600 });
  return archivo;
}

function recortada(d) {
  const r = d.tool_response;
  if ((d.tool_name !== "Bash" && d.tool_name !== "PowerShell") || !r || typeof r !== "object" || typeof r.stdout !== "string" || r.isImage) return;
  const { persistedOutputPath: guardado, persistedOutputSize: _, ...resto } = r;
  if (!guardado && r.stdout.length <= TOPE) return;
  const archivo = guardado || guardar(d, r.stdout);
  if (!archivo) return;
  const { inicio, fin } = guardado ? puntasDe(guardado) : { inicio: principio(r.stdout), fin: final(r.stdout) };
  const aviso = `[salida recortada: acá van el principio y el final. Entera en ${archivo} — si te falta algo, buscalo ahí con grep o leé sólo ese tramo (sed -n, o Read con offset y limit)]`;
  return { ...resto, stdout: `${aviso}\n${inicio}\n\n[… falta el medio …]\n\n${fin}` };
}

try {
  const updatedToolOutput = recortada(JSON.parse(readFileSync(0, "utf8")));
  if (updatedToolOutput) writeFileSync(1, `${JSON.stringify({ hookSpecificOutput: { hookEventName: "PostToolUse", updatedToolOutput } })}\n`);
} catch {
  // La salida entra como venía.
}
