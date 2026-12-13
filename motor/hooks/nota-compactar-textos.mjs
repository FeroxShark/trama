// Los textos del hook `nota-compactar.mjs` en UN solo lugar (es y en), sin disco, sin reloj y sin efectos al importarlo.
// Viaja junto al hook (en Windows, `app\hooks`). Lo prueba app/tests/nota-compactar-hook.test.ts.

export const TOPE_NOTA = 12_000;

export const idiomaValido = (x) => (x === "en" ? "en" : "es");

const PEDIDOS = {
  es: [
    "[Trama · contexto] Te queda poco espacio antes de compactar. En tu PRÓXIMA respuesta, escribí una nota para vos mismo entre `[[nota-compactar]]` y `[[/nota-compactar]]` con estas secciones (máximo ~600 palabras):",
    "- Objetivo",
    "- Pedidos de la persona (textuales)",
    "- Estado (hecho / a medias)",
    "- Decisiones y por qué",
    "- Qué sigue (pasos exactos)",
    "- Rutas, ids y comandos exactos",
    "- Qué NO hacer",
    "Si te falta poco para un corte natural, terminá y escribila; si no, escribila ahora. Después de compactar se te va a devolver entera. Después de escribirla, cerrá el pedazo que estás haciendo y no abras otro; si sos un worker, hacé commit y terminá con SIGUE: lo que falta.",
  ].join("\n"),
  en: [
    "[Trama · context] You are running low on context before compaction. In your NEXT response, write a note to yourself between `[[nota-compactar]]` and `[[/nota-compactar]]` with these sections (max ~600 words):",
    "- Objective",
    "- User requests (verbatim)",
    "- Status (done / in progress)",
    "- Decisions and why",
    "- What is next (exact steps)",
    "- Exact paths, ids and commands",
    "- What NOT to do",
    "If you are close to a natural cutoff, finish up and write it; otherwise write it now. After compacting, it will be returned to you in full. After writing it, finish the piece you are on and do not start another; if you are a worker, commit and end with SIGUE: what is left.",
  ].join("\n"),
};

/** Si el líder lleva bitácora de sesión (`pa --sesion`), la nota no repite lo que ya está ahí. */
const CON_SESION = {
  es: "Este chat ya lleva una bitácora de sesión (`pa --sesion`): lo hecho, lo pendiente y lo que no hay que perder que anotaste ahí se te devuelve solo. Anotá lo que falte con `pa --sesion anotar` y que la nota lleve sólo lo que la bitácora no tiene (lo que está a medias y el próximo paso exacto).",
  en: "This chat already keeps a session log (`pa --sesion`): what is done, pending and not to be lost that you logged there is returned to you automatically. Log what is missing with `pa --sesion anotar` and let the note carry only what the log lacks (what is half-done and the exact next step).",
};
const conSesion = (texto, idioma, activa) => (activa ? `${texto}\n${CON_SESION[idiomaValido(idioma)]}` : texto);

/** El pedido fuerte para que el modelo se escriba su nota antes de compactar. */
export function textoPedidoNota({ idioma, sesion = false } = {}) {
  return conSesion(PEDIDOS[idiomaValido(idioma)], idioma, sesion);
}

/** Pedido suave cuando el contexto pasa el umbral de tarea: pide cerrar con la nota recién al terminar la tarea actual. */
export function textoPedidoNotaSuave({ idioma, pct, sesion = false } = {}) {
  return conSesion(pedidoSuave({ idioma, pct }), idioma, sesion);
}

function pedidoSuave({ idioma, pct }) {
  const lang = idiomaValido(idioma);
  const p = typeof pct === "number" && Number.isFinite(pct) ? Math.max(1, Math.min(100, Math.round(pct))) : null;
  if (lang === "en") {
    return [
      `[Trama · context] Context is${p !== null ? ` at ${p}%` : " filling up"}. When you finish the current task and reach a natural cutoff, end your final response with a note to yourself between \`[[nota-compactar]]\` and \`[[/nota-compactar]]\` with these sections (max ~600 words):`,
      "- Objective",
      "- User requests (verbatim)",
      "- Status (done / in progress)",
      "- Decisions and why",
      "- What is next (exact steps)",
      "- Exact paths, ids and commands",
      "- What NOT to do",
      "If you are in the middle of a task, do not write it yet. After compacting, it will be returned to you in full.",
    ].join("\n");
  }
  return [
    `[Trama · contexto] El contexto está${p !== null ? ` al ${p} %` : " subiendo"}. Cuando termines la tarea actual y llegues a un corte natural, cerrá tu respuesta final con una nota para vos mismo entre \`[[nota-compactar]]\` y \`[[/nota-compactar]]\` con estas secciones (máximo ~600 palabras):`,
    "- Objetivo",
    "- Pedidos de la persona (textuales)",
    "- Estado (hecho / a medias)",
    "- Decisiones y por qué",
    "- Qué sigue (pasos exactos)",
    "- Rutas, ids y comandos exactos",
    "- Qué NO hacer",
    "Si estás en medio de algo, todavía no la escribas. Después de compactar se te va a devolver entera.",
  ].join("\n");
}

/**
 * La nota que se devuelve tras compactar (`SessionStart` con `source: "compact"`), con encabezado de tiempo y recorte a `tope`
 * caracteres (12 000 por defecto) con aviso de recorte si se pasa.
 */
export function textoDevolucionNota({ idioma, nota, minutos = null, archivo = "", tope = TOPE_NOTA }) {
  const lang = idiomaValido(idioma);
  const cuerpo = String(nota ?? "").trim();
  const min = typeof minutos === "number" && Number.isFinite(minutos) ? Math.max(0, Math.floor(minutos)) : null;
  const encabezado =
    lang === "en"
      ? min !== null
        ? `Note you wrote to yourself before compacting; written ${min} min ago`
        : "Note you wrote to yourself before compacting"
      : min !== null
        ? `Nota que te escribiste antes de compactar; escrita hace ${min} min`
        : "Nota que te escribiste antes de compactar";
  const completo = `${encabezado}\n\n${cuerpo}`;
  if (completo.length <= tope) return completo;
  const aviso =
    lang === "en"
      ? `\n\n[note truncated to ${tope} characters (original: ${cuerpo.length})${archivo ? `; full note in ${archivo}` : ""}]`
      : `\n\n[nota recortada a ${tope} caracteres (original: ${cuerpo.length})${archivo ? `; completa en ${archivo}` : ""}]`;
  const libre = Math.max(0, tope - encabezado.length - 2 - aviso.length);
  const corte = cuerpo.slice(0, libre).trimEnd();
  return `${encabezado}\n\n${corte}${aviso}`.slice(0, tope);
}

export const TOPE_SESION = 8_000;
/** Tope conjunto de `additionalContext` en el hook de Claude Code (que corta en 10 000 caracteres). */
export const TOPE_HOOK = 9_500;

const ORDEN_RECORTE_SESION = [/^hecho\b/i, /^integrado\b/i, /^pedidos\b/i];

/**
 * Recorta el cuerpo de la bitácora a `libre` caracteres sacando primero líneas viejas de Hecho, Integrado y Pedidos
 * para conservar Objetivo, En curso, Espera integración, Pendiente y No perder. Si aún excede, corta el final.
 */
function recortarBitacora(cuerpo, libre, lang) {
  if (cuerpo.length <= libre) return cuerpo;
  const partes = [];
  const preambulo = [];
  let actual = null;
  for (const l of cuerpo.split("\n")) {
    const m = /^##\s+(.*)$/.exec(l);
    if (m) {
      actual = { titulo: m[1].trim(), encabezado: l, lineas: [] };
      partes.push(actual);
    } else if (actual) {
      actual.lineas.push(l);
    } else {
      preambulo.push(l);
    }
  }
  if (!partes.length) return cuerpo.slice(0, libre).trimEnd();

  const armar = () => {
    const out = [...preambulo];
    for (const p of partes) out.push(p.encabezado, ...p.lineas);
    return out.join("\n").trimEnd();
  };

  const marca = lang === "en" ? "_(earlier entries truncated)_" : "_(entradas anteriores recortadas)_";
  let texto = armar();
  for (const pat of ORDEN_RECORTE_SESION) {
    if (texto.length <= libre) break;
    const sec = partes.find((p) => pat.test(p.titulo));
    if (!sec) continue;
    const vaciasFin = [];
    while (sec.lineas.length && sec.lineas[sec.lineas.length - 1].trim() === "") vaciasFin.unshift(sec.lineas.pop());
    const contenido = sec.lineas.filter((l) => l.trim() !== "");
    if (!contenido.length) {
      sec.lineas.push(...vaciasFin);
      continue;
    }
    let cortadas = 0;
    while (contenido.length > 0) {
      sec.lineas = [...(cortadas > 0 ? [marca] : []), ...contenido, ...vaciasFin];
      texto = armar();
      if (texto.length <= libre) break;
      contenido.shift();
      cortadas++;
    }
    if (texto.length > libre) {
      sec.lineas = [marca, ...vaciasFin];
      texto = armar();
    }
    if (texto.length > libre) {
      sec.lineas = [...vaciasFin];
      texto = armar();
    }
  }
  return texto.length <= libre ? texto : texto.slice(0, libre).trimEnd();
}

/**
 * La bitácora de sesión que se devuelve tras compactar (`SessionStart` con `source: "compact"`): el `sesion.md` del líder (lo arma `pa`),
 * recortado a `tope` caracteres. Es la fuente de verdad de lo pendiente; la nota de compactar queda como complemento.
 */
export function textoDevolucionSesion({ idioma, sesion, minutos = null, archivo = "", tope = TOPE_SESION }) {
  const lang = idiomaValido(idioma);
  const cuerpo = String(sesion ?? "").trim();
  const min = typeof minutos === "number" && Number.isFinite(minutos) ? Math.max(0, Math.floor(minutos)) : null;
  const donde = archivo ? ` (${archivo})` : "";
  const encabezado =
    lang === "en"
      ? `Session log${donde}${min !== null ? `; updated ${min} min ago` : ""}. It is the source of truth for what is pending: continue from here. In course / awaiting integration / integrated are rebuilt by \`pa --sesion\`; log with \`pa --sesion anotar\` and close with \`pa --sesion cerrar pN\`.`
      : `Bitácora de la sesión${donde}${min !== null ? `; actualizada hace ${min} min` : ""}. Es la fuente de verdad de lo pendiente: seguí desde acá. En curso / Espera integración / Integrado los rearma \`pa --sesion\`; anotá con \`pa --sesion anotar\` y cerrá con \`pa --sesion cerrar pN\`.`;
  const completo = `${encabezado}\n\n${cuerpo}`;
  if (completo.length <= tope) return completo;
  const aviso = lang === "en" ? `\n\n[log truncated to ${tope} characters; full in ${archivo || "its file"}]` : `\n\n[bitácora recortada a ${tope} caracteres; completa en ${archivo || "su archivo"}]`;
  const libre = Math.max(0, tope - encabezado.length - 2 - aviso.length);
  return `${encabezado}\n\n${recortarBitacora(cuerpo, libre, lang)}${aviso}`.slice(0, tope);
}
