// Los textos del hook `nota-compactar.mjs` en UN solo lugar (es y en), sin disco, sin reloj y sin efectos al importarlo.
// Viaja junto al hook (en Windows, `app\hooks`). Lo prueba app/tests/nota-compactar-hook.test.ts.

export const TOPE_NOTA = 12_000;

export const idiomaValido = (x) => (x === "en" ? "en" : "es");

/**
 * Qué secciones pide la nota. `completo`: el líder sin bitácora (la nota es lo único que le vuelve). `corto`: con bitácora de sesión (lo
 * demás ya está ahí) y los workers (tienen su encargo y cierran con SIGUE). Los nombres son los que reconoce `CLASES_NOTA` al recortar.
 */
const SECCIONES = {
  es: {
    completo: ["- Objetivo", "- Pedidos de la persona (textuales)", "- Estado (hecho / a medias)", "- Decisiones y por qué", "- Qué sigue (pasos exactos)", "- Rutas, ids y comandos exactos", "- Qué NO hacer"],
    corto: ["- A medias (qué le falta a cada cosa)", "- Qué sigue (el próximo paso exacto)", "- Rutas, ids y comandos exactos", "- Qué NO hacer"],
  },
  en: {
    completo: ["- Objective", "- User requests (verbatim)", "- Status (done / in progress)", "- Decisions and why", "- What is next (exact steps)", "- Exact paths, ids and commands", "- What NOT to do"],
    corto: ["- Half-done (what each thing still needs)", "- What is next (the exact next step)", "- Exact paths, ids and commands", "- What NOT to do"],
  },
};

const TAGS = { es: "entre `[[nota-compactar]]` y `[[/nota-compactar]]`", en: "between `[[nota-compactar]]` and `[[/nota-compactar]]`" };

/** Lo que cambia en el pedido según quién lo recibe: cómo se presenta la lista y qué se le agrega. */
const PERFILES = {
  es: {
    completo: { lista: "completo", con: "con estas secciones (máximo ~600 palabras)", extra: "" },
    sesion: {
      lista: "corto",
      con: "sólo con esto (máximo ~250 palabras)",
      extra:
        "Este chat ya lleva una bitácora de sesión (`pa --sesion`) y se te devuelve sola: no la repitas en la nota. Si le falta algo (objetivo, pedidos textuales, hecho, pendientes, decisiones), anotalo antes con `pa --sesion anotar` (`--objetivo`, `--pedido`, `--hecho`, `--pendiente`, `--no-perder`).",
    },
    worker: { lista: "corto", con: "sólo con esto (máximo ~150 palabras; el encargo no hace falta copiarlo)", extra: "" },
  },
  en: {
    completo: { lista: "completo", con: "with these sections (max ~600 words)", extra: "" },
    sesion: {
      lista: "corto",
      con: "with only this (max ~250 words)",
      extra:
        "This chat already keeps a session log (`pa --sesion`) and it is returned to you automatically: do not repeat it in the note. If it lacks something (objective, verbatim requests, done, pending, decisions), log it first with `pa --sesion anotar` (`--objetivo`, `--pedido`, `--hecho`, `--pendiente`, `--no-perder`).",
    },
    worker: { lista: "corto", con: "with only this (max ~150 words; no need to copy your brief)", extra: "" },
  },
};

const armarPedido = (lang, perfil, inicio, cierre) => {
  const p = PERFILES[lang][perfil];
  return [`${inicio} ${TAGS[lang]} ${p.con}:`, ...SECCIONES[lang][p.lista], ...(p.extra ? [p.extra] : []), cierre].join("\n");
};

const perfilDe = ({ sesion, worker }) => (worker ? "worker" : sesion ? "sesion" : "completo");

const CIERRE_FUERTE = {
  es: {
    completo:
      "Si te falta poco para un corte natural, terminá y escribila; si no, escribila ahora. Después de compactar se te va a devolver entera. Después de escribirla, cerrá el pedazo que estás haciendo y no abras otro; si sos un worker, hacé commit y terminá con SIGUE: lo que falta.",
    sesion: "Si te falta poco para un corte natural, terminá y escribila; si no, escribila ahora. Después de escribirla, cerrá el pedazo que estás haciendo y no abras otro.",
    worker: "Después de escribirla, cerrá el pedazo que estás haciendo, hacé commit y terminá con SIGUE: lo que falta.",
  },
  en: {
    completo:
      "If you are close to a natural cutoff, finish up and write it; otherwise write it now. After compacting, it will be returned to you in full. After writing it, finish the piece you are on and do not start another; if you are a worker, commit and end with SIGUE: what is left.",
    sesion: "If you are close to a natural cutoff, finish up and write it; otherwise write it now. After writing it, finish the piece you are on and do not start another.",
    worker: "After writing it, finish the piece you are on, commit and end with SIGUE: what is left.",
  },
};

/**
 * El pedido fuerte para que el modelo se escriba su nota antes de compactar. `sesion`: el líder lleva bitácora (`pa --sesion`) y la nota pide
 * sólo lo que ella no tiene. `worker`: el pedido corto de los workers de `pa`.
 */
export function textoPedidoNota({ idioma, sesion = false, worker = false } = {}) {
  const lang = idiomaValido(idioma);
  const perfil = perfilDe({ sesion, worker });
  const inicio =
    lang === "en"
      ? "[Trama · context] You are running low on context before compaction. In your NEXT response, write a note to yourself"
      : "[Trama · contexto] Te queda poco espacio antes de compactar. En tu PRÓXIMA respuesta, escribí una nota para vos mismo";
  return armarPedido(lang, perfil, inicio, CIERRE_FUERTE[lang][perfil]);
}

/** Pedido suave cuando el contexto pasa el umbral de tarea: pide cerrar con la nota recién al terminar la tarea actual. */
export function textoPedidoNotaSuave({ idioma, pct, sesion = false, worker = false } = {}) {
  const lang = idiomaValido(idioma);
  const p = typeof pct === "number" && Number.isFinite(pct) ? Math.max(1, Math.min(100, Math.round(pct))) : null;
  const inicio =
    lang === "en"
      ? `[Trama · context] Context is${p !== null ? ` at ${p}%` : " filling up"}. When you finish the current task and reach a natural cutoff, end your final response with a note to yourself`
      : `[Trama · contexto] El contexto está${p !== null ? ` al ${p} %` : " subiendo"}. Cuando termines la tarea actual y llegues a un corte natural, cerrá tu respuesta final con una nota para vos mismo`;
  const cierre =
    lang === "en"
      ? "If you are in the middle of a task, do not write it yet. After compacting, it will be returned to you in full."
      : "Si estás en medio de algo, todavía no la escribas. Después de compactar se te va a devolver entera.";
  return armarPedido(lang, perfilDe({ sesion, worker }), inicio, cierre);
}

/** Corta `t` a `n` caracteres sin partir un emoji por la mitad. */
const cortar = (t, n) => t.slice(0, Math.max(0, n)).replace(/[\uD800-\uDBFF]$/, "").trimEnd();

/**
 * Las secciones de la nota que se reconocen (es y en), de la primera que se recorta a la última. `sigue` y `no` (peso `Infinity`) no se pierden
 * nunca: sólo se acortan si ellas solas no entran.
 */
const CLASES_NOTA = [
  { clase: "no", peso: Infinity, re: /^(?:qu[eé] no\b(?: hacer)?|no hacer|no tocar|what not to do|not to do|do not|don['’]?t)/i },
  { clase: "sigue", peso: Infinity, re: /^(?:qu[eé] sigue|lo que sigue|sigue|(?:el )?pr[oó]ximos? pasos?|siguientes? pasos?|pendientes?|what(?:['’]s| is) next|next(?: steps?)?(?!\.\w)|pending|remaining)/i },
  { clase: "estado", peso: 1, re: /^(?:estado|hecho|status|state|done)/i },
  { clase: "otra", peso: 2, re: null },
  { clase: "decisiones", peso: 3, re: /^(?:decisiones(?: y por qu[eé])?|decisi[oó]n|decisions?(?: and why)?)/i },
  { clase: "rutas", peso: 4, re: /^(?:rutas(?:,? ids)?(?: y comandos)?(?: exactos)?|ids|comandos|archivos|(?:exact )?paths(?:,? ids)?(?: and commands)?|commands|files)/i },
  { clase: "medias", peso: 5, re: /^(?:a medias|en curso|half[- ]done|in progress)/i },
  { clase: "objetivo", peso: 6, re: /^(?:objetivos?|objectives?|goals?)/i },
  { clase: "pedidos", peso: 7, re: /^(?:pedidos?(?: del? (?:la )?[\p{L}]+)?|(?:user |verbatim )?requests?)/iu },
];
const pesoNota = (clase) => CLASES_NOTA.find((c) => c.clase === clase).peso;
const protegida = (clase) => pesoNota(clase) === Infinity;

/** La clase de un título, o `null`. `estricto`: tras el nombre sólo va un paréntesis y dos puntos o el fin (si no, «- Estado del CI: verde» sería un título). */
function claseNota(titulo, estricto) {
  const t = titulo.replace(/^[^\p{L}]+/u, "");
  for (const { clase, re } of CLASES_NOTA) {
    const m = re?.exec(t);
    if (!m) continue;
    const resto = t.slice(m[0].length);
    if (estricto ? /^\??(?:\*\*|__)?\s*(?:\([^)]*\))?(?:\*\*|__)?\s*(?::|—|–|$)/.test(resto) : !/^[\p{L}\d]/u.test(resto)) return clase;
  }
  return null;
}

/**
 * Parte la nota en secciones `{ clase, texto }`. Los modelos titulan con `## X`, con `**X:** …` o con `- X: …`: los dos primeros valen siempre;
 * las viñetas, sólo si la nota no trae otro título para eso (adentro de una sección son contenido). Lo que está en una cerca de código no cuenta.
 */
function partirNota(cuerpo) {
  const lineas = cuerpo.split(/\r?\n/);
  const esCerca = (l) => /^\s*(?:`{3}|~{3})/.test(l);
  const conCercas = lineas.filter(esCerca).length % 2 === 0;
  const fuertes = [];
  const debiles = [];
  let cerca = false;
  lineas.forEach((l, i) => {
    if (conCercas && esCerca(l)) cerca = !cerca;
    if (cerca) return;
    const md = /^ {0,3}(#{1,6})\s+(.*)$/.exec(l);
    if (md) return void fuertes.push({ i, nivel: md[1].length, clase: claseNota(md[2], false) ?? "otra" });
    if (/^(?:\*\*|__)/.test(l)) {
      const clase = claseNota(l, false);
      if (clase) fuertes.push({ i, nivel: 0, clase });
      return;
    }
    const suelta = /^(?:(?:[-*+]|\d+[.)])\s+)?(\S.*)$/.exec(l);
    const clase = suelta && claseNota(suelta[1], true);
    if (clase) debiles.push({ i, nivel: 0, clase });
  });
  const conocidas = new Set(fuertes.map((t) => t.clase).filter((c) => c !== "otra"));
  const titulos = [...fuertes, ...debiles.filter((t) => !conocidas.size || (protegida(t.clase) && !conocidas.has(t.clase)))].sort((a, b) => a.i - b.i);
  const partes = [{ clase: "otra", nivel: 0, desde: 0 }];
  for (const t of titulos) {
    const actual = partes[partes.length - 1];
    // Un subtítulo (`### …`) es contenido de su sección, salvo que nombre otra; adentro de una protegida, siempre lo es.
    if (actual.nivel && t.nivel > actual.nivel && !protegida(t.clase) && (t.clase === "otra" || protegida(actual.clase))) continue;
    partes.push({ clase: t.clase, nivel: t.nivel, desde: t.i });
  }
  return partes
    .map((p, k) => ({ clase: p.clase, texto: lineas.slice(p.desde, partes[k + 1]?.desde ?? lineas.length).join("\n").trimEnd() }))
    .filter((p) => p.texto);
}

/** Una sección en a lo sumo `max` caracteres. El estado pierde el principio (lo ya hecho); las demás, el final. Si no entra nada útil, `""`. */
function achicarSeccion({ clase, texto }, max, marca) {
  if (texto.length <= max) return texto;
  if (clase === "estado") {
    const [titulo, ...resto] = texto.split("\n");
    let libre = max - titulo.length - marca.length - 2;
    let desde = resto.length;
    while (desde > 0 && resto[desde - 1].length + 1 <= libre) libre -= resto[--desde].length + 1;
    // Si ni la última línea entra, queda su final.
    const cola = desde < resto.length || libre < 40 || !resto.length ? resto.slice(desde).join("\n") : `…${resto.at(-1).slice(1 - libre).replace(/^[\uDC00-\uDFFF]/, "")}`;
    if (cola.trim()) return `${titulo}\n${marca}\n${cola}`;
  }
  const libre = max - marca.length - 1;
  return libre < 20 ? "" : `${cortar(texto, libre)} ${marca}`;
}

/**
 * Recorta la nota a `libre` caracteres por secciones: primero el estado, después lo demás por peso; «Qué sigue» y «Qué NO hacer» quedan
 * enteras y sólo se acortan (nunca se van) si ellas solas no entran. Una nota sin secciones conocidas se corta por el final.
 */
function recortarNota(cuerpo, libre, lang) {
  if (cuerpo.length <= libre) return cuerpo;
  const partes = partirNota(cuerpo);
  if (partes.every((p) => p.clase === "otra")) return cortar(cuerpo, libre);
  const marca = lang === "en" ? "_(truncated)_" : "_(recortado)_";
  const textos = partes.map((p) => p.texto);
  const largo = () => textos.reduce((n, t) => n + (t ? t.length + 1 : 0), -1);
  const indices = partes.map((_, i) => i);
  const recortables = indices.filter((i) => !protegida(partes[i].clase)).sort((a, b) => pesoNota(partes[a].clase) - pesoNota(partes[b].clase));
  // Primero cada una cede hasta quedar en un resumen; recién si no alcanza, se van enteras.
  for (const minimo of [200, 0]) {
    for (const i of recortables) {
      const sobra = largo() - libre;
      if (sobra <= 0) break;
      textos[i] = achicarSeccion(partes[i], Math.max(minimo, textos[i].length - sobra), marca);
    }
  }
  if (largo() > libre) {
    const fijas = indices.filter((i) => protegida(partes[i].clase)).sort((a, b) => textos[a].length - textos[b].length);
    let queda = libre - (fijas.length - 1);
    fijas.forEach((i, k) => {
      textos[i] = achicarSeccion(partes[i], Math.floor(queda / (fijas.length - k)), marca);
      queda -= textos[i].length;
    });
  }
  return textos.filter(Boolean).join("\n");
}

const RETOMO = {
  es: "Empezá tu primera respuesta a la persona con una línea «Retomo X, falta Y» (en qué estabas y qué queda). No la pongas si lo que sigue es un aviso automático y no hay nada que contarle.",
  en: "Start your first reply to the user with one line: \"Resuming X, still to do: Y\" (what you were on and what is left). Skip it if what comes next is an automatic notice and there is nothing to tell them.",
};
/** El encabezado de lo que se devuelve, con el pedido de la línea de retomo pegado abajo si va. */
const conRetomo = (encabezado, lang, retomo) => (retomo ? `${encabezado}\n${RETOMO[lang]}` : encabezado);

/**
 * La nota que se devuelve tras compactar (`SessionStart` con `source: "compact"`), con encabezado de tiempo y recorte a `tope`
 * caracteres (12 000 por defecto), por secciones (`recortarNota`) y con aviso de recorte si se pasa.
 * `retomo`: suma el pedido de la línea «Retomo X, falta Y».
 */
export function textoDevolucionNota({ idioma, nota, minutos = null, archivo = "", retomo = false, tope = TOPE_NOTA }) {
  const lang = idiomaValido(idioma);
  const cuerpo = String(nota ?? "").trim();
  const min = typeof minutos === "number" && Number.isFinite(minutos) ? Math.max(0, Math.floor(minutos)) : null;
  const titulo =
    lang === "en"
      ? min !== null
        ? `Note you wrote to yourself before compacting; written ${min} min ago`
        : "Note you wrote to yourself before compacting"
      : min !== null
        ? `Nota que te escribiste antes de compactar; escrita hace ${min} min`
        : "Nota que te escribiste antes de compactar";
  const encabezado = conRetomo(titulo, lang, retomo);
  const completo = `${encabezado}\n\n${cuerpo}`;
  if (completo.length <= tope) return completo;
  const aviso =
    lang === "en"
      ? `\n\n[note truncated to ${tope} characters (original: ${cuerpo.length})${archivo ? `; full note in ${archivo}` : ""}]`
      : `\n\n[nota recortada a ${tope} caracteres (original: ${cuerpo.length})${archivo ? `; completa en ${archivo}` : ""}]`;
  const libre = Math.max(0, tope - encabezado.length - 2 - aviso.length);
  return `${encabezado}\n\n${recortarNota(cuerpo, libre, lang)}${aviso}`.slice(0, tope);
}

export const TOPE_SESION = 8_000;
/** Tope conjunto de `additionalContext` en el hook de Claude Code (que corta en 10 000 caracteres). */
export const TOPE_HOOK = 9_500;

const NADA = "_(nada)_";

/**
 * Recorta el cuerpo de la bitácora a `libre` caracteres. Los pedidos abiertos de la persona no se sacan nunca. Orden, hasta que entre:
 *   1. salen las líneas viejas de Hecho e Integrado y los pendientes ya cerrados;
 *   2. se acortan las líneas largas de lo demás (menos Objetivo y Pedidos);
 *   3. salen las de En curso y Espera integración (las rearma `pa --sesion`);
 *   4. se acortan juntos Pedidos, Pendiente y No perder;
 *   5. último recurso: salen las más viejas de No perder y de Pendiente, y los pedidos quedan en una línea corta cada uno.
 */
function recortarBitacora(cuerpo, libre, lang) {
  if (cuerpo.length <= libre) return cuerpo;
  const partes = [];
  const preambulo = [];
  for (const l of cuerpo.split("\n")) {
    const m = /^##\s+(.*)$/.exec(l);
    if (m) partes.push({ titulo: m[1].trim(), encabezado: l, entradas: [], cortada: false });
    else if (!partes.length) preambulo.push(l);
    else if (l.trim()) partes[partes.length - 1].entradas.push(l);
  }
  if (!partes.length) return cortar(cuerpo, libre);

  const marca = lang === "en" ? "_(earlier entries truncated)_" : "_(entradas anteriores recortadas)_";
  const armar = () => [preambulo.join("\n").trimEnd(), ...partes.map((p) => [p.encabezado, ...(p.cortada ? [marca] : []), ...p.entradas].join("\n"))].filter(Boolean).join("\n\n");
  const cabe = () => armar().length <= libre;
  const de = (re) => partes.filter((p) => re.test(p.titulo));
  const [hecho, integrado, pendiente, noPerder, pedidos, objetivo] = [/^hecho\b/i, /^integrado\b/i, /^pendiente/i, /^no perder\b/i, /^pedidos\b/i, /^objetivo\b/i].map(de);
  const auto = partes.filter((p) => ![hecho, integrado, pendiente, noPerder, pedidos, objetivo].some((l) => l.includes(p)));

  /** Saca, de la más vieja a la más nueva, las entradas que cumplan `vale`. */
  const sacarViejas = (secciones, vale = () => true) => {
    for (const p of secciones) {
      for (let i = 0; i < p.entradas.length && !cabe(); ) {
        if (p.entradas[i].trim() === NADA || !vale(p.entradas[i])) i++;
        else {
          p.entradas.splice(i, 1);
          p.cortada = true;
        }
      }
    }
  };
  /** Acorta las líneas largas de esas secciones todas al mismo largo: el mayor con el que entra, sin bajar de `minimo`. Conserva el `(#N)` del tablero. */
  const acortar = (secciones, minimo) => {
    if (cabe()) return;
    const antes = secciones.map((p) => p.entradas);
    const poner = (n) =>
      secciones.forEach((p, i) => {
        p.entradas = antes[i].map((l) => {
          if (l.length <= n) return l;
          const cola = /\s\(#\d+\)$/.exec(l)?.[0] ?? "";
          return `${cortar(l, n - 1 - cola.length)}…${cola}`;
        });
      });
    let bajo = minimo;
    let alto = Math.max(minimo, ...antes.flat().map((l) => l.length));
    while (bajo < alto) {
      const medio = Math.ceil((bajo + alto) / 2);
      poner(medio);
      if (cabe()) bajo = medio;
      else alto = medio - 1;
    }
    poner(bajo);
  };

  sacarViejas(hecho);
  sacarViejas(integrado);
  sacarViejas(pendiente, (l) => /^- \[x\]/i.test(l));
  sacarViejas(pedidos, (l) => /^- \[x\]/i.test(l));
  acortar([...auto, ...pendiente, ...noPerder], 160);
  sacarViejas(auto);
  acortar([...pedidos, ...pendiente, ...noPerder], 80);
  sacarViejas(noPerder);
  sacarViejas(pendiente);
  acortar(pedidos, 24);
  return cortar(armar(), libre);
}

/**
 * La línea de aviso si la bitácora tiene pedidos de la persona sin cumplir (`pa --sesion`; una línea sin `[x]` está abierta, también las de
 * antes, sin número). Los nombra por número y no los repite: el texto de cada uno ya va, en su línea, en la sección de pedidos, y esas no
 * se sacan nunca. Vacío si no queda ninguno.
 */
function avisoPedidos(cuerpo, lang) {
  const seccion = cuerpo.split(/\n(?=## )/).find((s) => /^## Pedidos\b/i.test(s));
  if (!seccion) return "";
  const [titulo, ...lineas] = seccion.split("\n");
  const abiertos = lineas.filter((l) => l.startsWith("- ") && !l.startsWith("- [x]"));
  if (!abiertos.length) return "";
  const nombre = titulo.replace(/^##\s+/, "").trim();
  const ids = abiertos.flatMap((l) => /^- \[ \] (k\d+) · /.exec(l)?.[1] ?? []).join(", ");
  const cuales = ids ? ` (${ids})` : "";
  return lang === "en"
    ? `Still open: ${abiertos.length} request(s)${cuales}, the lines without \`[x]\` in «${nombre}». Compare each with what was done before calling anything finished; close with \`pa --sesion cerrar kN --prueba "…"\`.`
    : `Sin cumplir: ${abiertos.length} pedido(s)${cuales}, las líneas sin \`[x]\` de «${nombre}». Compará cada uno con lo hecho antes de dar algo por terminado; se cierran con \`pa --sesion cerrar kN --prueba "…"\`.`;
}

/** La línea que arma `pa` debajo del título («_Actualizada …_»): dice lo mismo que el encabezado con que se devuelve. */
const LINEA_DE_PA = /^_Actualizada .*_\n+/m;

/** La bitácora sin las líneas de Integrado cuya corrida ya cuenta Hecho (por su id). */
function sinIntegradoRepetido(cuerpo) {
  const secciones = cuerpo.split(/\n(?=## )/);
  const hecho = secciones.find((s) => /^## Hecho\b/i.test(s)) ?? "";
  return secciones
    .flatMap((s) => {
      if (!/^## Integrado\b/i.test(s)) return [s];
      const lineas = s.split("\n");
      const quedan = lineas.filter((l) => {
        const id = l.startsWith("- ") && /\b\d{8}-\d{6}-\d+\b/.exec(l)?.[0];
        return !id || !hecho.includes(id);
      });
      return quedan.length < lineas.length && !quedan.some((l) => l.startsWith("- ")) ? [] : [quedan.join("\n")];
    })
    .join("\n");
}

/**
 * La bitácora de sesión que se devuelve tras compactar (`SessionStart` con `source: "compact"`): el `sesion.md` del líder (lo arma `pa`),
 * recortado a `tope` caracteres y sin lo que dice dos veces. Es la fuente de verdad de lo pendiente; la nota de compactar queda como
 * complemento. `retomo`: suma el pedido de la línea «Retomo X, falta Y».
 */
export function textoDevolucionSesion({ idioma, sesion, minutos = null, archivo = "", retomo = false, tope = TOPE_SESION }) {
  const lang = idiomaValido(idioma);
  const cuerpo = String(sesion ?? "").trim().replace(LINEA_DE_PA, "");
  const min = typeof minutos === "number" && Number.isFinite(minutos) ? Math.max(0, Math.floor(minutos)) : null;
  const donde = archivo ? ` (${archivo})` : "";
  const titulo =
    lang === "en"
      ? `Session log${donde}${min !== null ? `; updated ${min} min ago` : ""}. It is the source of truth for what is pending: continue from here. In course / awaiting integration / integrated are rebuilt by \`pa --sesion\`; log with \`pa --sesion anotar\` and close with \`pa --sesion cerrar pN\`.`
      : `Bitácora de la sesión${donde}${min !== null ? `; actualizada hace ${min} min` : ""}. Es la fuente de verdad de lo pendiente: seguí desde acá. En curso / Espera integración / Integrado los rearma \`pa --sesion\`; anotá con \`pa --sesion anotar\` y cerrá con \`pa --sesion cerrar pN\`.`;
  const encabezado = [conRetomo(titulo, lang, retomo), avisoPedidos(cuerpo, lang)].filter(Boolean).join("\n\n");
  // Si ni así entra, se recorta la original: lo que se saque de Hecho puede ser justo lo que se quitó de Integrado.
  const completo = `${encabezado}\n\n${sinIntegradoRepetido(cuerpo)}`;
  if (completo.length <= tope) return completo;
  const aviso = lang === "en" ? `\n\n[log truncated to ${tope} characters; full in ${archivo || "its file"}]` : `\n\n[bitácora recortada a ${tope} caracteres; completa en ${archivo || "su archivo"}]`;
  const libre = Math.max(0, tope - encabezado.length - 2 - aviso.length);
  return `${encabezado}\n\n${recortarBitacora(cuerpo, libre, lang)}${aviso}`.slice(0, tope);
}

/** Si no se pudo tomar el candado de la nota, el líder recibe la bitácora y esto: dónde quedó la nota para que la lea él. */
export function textoNotaSinDevolver({ idioma, archivo }) {
  return idiomaValido(idioma) === "en"
    ? `[Trama] The note you wrote before compacting could not be returned here (its lock stayed busy). It is in ${archivo}: read it before going on.`
    : `[Trama] La nota que te escribiste antes de compactar no se pudo devolver acá (su candado siguió ocupado). Está en ${archivo}: leela antes de seguir.`;
}

const AVISO_SIN_NOTA = { es: "- Aviso de Trama (nota de compactar) · ", en: "- Trama notice (compaction note) · " };

/** La línea que queda en la bitácora cuando se compacta sin nota en disco. */
export function textoAvisoSinNota({ idioma, ahoraMs, transcript = "" }) {
  const lang = idiomaValido(idioma);
  const d = new Date(ahoraMs);
  const dos = (n) => String(n).padStart(2, "0");
  const sello = `${dos(d.getMonth() + 1)}-${dos(d.getDate())} ${dos(d.getHours())}:${dos(d.getMinutes())}`;
  return lang === "en"
    ? `${AVISO_SIN_NOTA.en}${sello} · compacted with no note saved to disk: what was half-done may be missing here${transcript ? `; look for it in ${transcript}` : ""}`
    : `${AVISO_SIN_NOTA.es}${sello} · se compactó sin nota guardada en disco: lo que estaba a medias puede faltar acá${transcript ? `; buscalo en ${transcript}` : ""}`;
}

/**
 * La bitácora con el aviso puesto al final de «Pendiente» (`pa` conserva esa línea tal cual y no la cuenta como pendiente), o sin él si
 * `aviso` es `null`. Nunca deja más de uno.
 */
export function ponerAvisoSinNota(texto, aviso) {
  const prefijos = Object.values(AVISO_SIN_NOTA);
  const lineas = texto.split("\n").filter((l) => !prefijos.some((p) => l.startsWith(p)));
  if (!aviso) return lineas.join("\n");
  const seccion = lineas.findIndex((l) => /^##\s+Pendiente/i.test(l));
  if (seccion < 0) return `${lineas.join("\n").trimEnd()}\n\n## Pendiente\n${aviso}\n`;
  let donde = seccion;
  for (let i = seccion + 1; i < lineas.length && !/^##\s/.test(lineas[i]); i++) {
    if (lineas[i].trim() === NADA) lineas.splice(i--, 1);
    else if (lineas[i].startsWith("- ")) donde = i;
  }
  lineas.splice(donde + 1, 0, aviso);
  return lineas.join("\n");
}

/** Tope de las instrucciones para el resumen (Claude Code corta el stdout de PreCompact en 10 000 caracteres). */
export const TOPE_INSTRUCCIONES = 6_000;

const INSTRUCCIONES = {
  es: {
    inicio: [
      "Este resumen lo lee el mismo asistente para seguir el trabajo. Si la persona pidió algo para esta compactación, manda lo suyo. Además de lo habitual, conservá:",
      "- Las reglas y decisiones que dijo la persona en esta sesión, con sus palabras, aunque sean del principio.",
      "- Lo que quedó a medias y el próximo paso exacto, con rutas, ids y comandos literales.",
      "- Qué NO hacer (lo que la persona prohibió o lo que ya se descartó), en una sección aparte.",
    ],
    curso: "Workers corriendo (no relanzarlos; copiá los ids tal cual):",
    espera: "Workers por cobrar y ramas sin integrar (todavía no están en la rama principal; copiá los ids tal cual):",
    reglas: "Reglas y datos ya anotados en la bitácora (siguen valiendo):",
    no: "Qué NO hacer, según la última nota:",
    mas: (n) => `- (y ${n} más en la bitácora)`,
    fin: "La bitácora de la sesión y la nota vuelven aparte después de compactar: no copies de ahí la lista de lo hecho ni la de lo integrado.",
  },
  en: {
    inicio: [
      "This summary is read by the same assistant to carry on the work. If the user asked for something specific in this compaction, theirs wins. Besides the usual, keep:",
      "- The rules and decisions the user stated in this session, in their own words, even the early ones.",
      "- What is half-done and the exact next step, with literal paths, ids and commands.",
      "- What NOT to do (what the user ruled out or what was already discarded), in its own section.",
    ],
    curso: "Workers running (do not relaunch them; copy the ids as they are):",
    espera: "Workers to collect and branches not integrated (not in the main branch yet; copy the ids as they are):",
    reglas: "Rules and facts already in the session log (still in force):",
    no: "What NOT to do, from the latest note:",
    mas: (n) => `- (and ${n} more in the log)`,
    fin: "The session log and the note are returned separately after compacting: do not copy the done or integrated lists from them.",
  },
};

/**
 * Las instrucciones que PreCompact le da al resumen de Claude Code: qué conservar y, tomado de la bitácora y de la nota, los workers vivos y
 * por cobrar, las ramas sin integrar, las reglas anotadas y qué no hacer. `""` si no hay nada concreto. Para entrar en el tope se acortan
 * las líneas (el id va al principio) y después salen las reglas más viejas; los ids no se sacan nunca.
 */
export function textoInstruccionesResumen({ idioma, bitacora = "", nota = "", tope = TOPE_INSTRUCCIONES } = {}) {
  const t = INSTRUCCIONES[idiomaValido(idioma)];
  const lineasDe = (re) =>
    String(bitacora)
      .split(/\n(?=## )/)
      .filter((s) => re.test(s))
      .flatMap((s) => s.split("\n").filter((l) => l.startsWith("- ")));
  const curso = lineasDe(/^## En curso\b/i);
  const espera = lineasDe(/^## Espera integraci/i);
  const reglas = lineasDe(/^## No perder\b/i);
  const no = nota ? partirNota(String(nota).trim()).filter((p) => p.clase === "no").map((p) => p.texto).join("\n") : "";
  if (!bitacora && !no) return "";
  const corta = (l, n) => (l.length > n ? `${cortar(l, n - 1)}…` : l);
  const armar = (n, sacar) => {
    const bloques = [
      [t.curso, curso.map((l) => corta(l, n))],
      [t.espera, espera.map((l) => corta(l, n))],
      [t.no, no ? [corta(no, n * 5)] : []],
      [t.reglas, [...(sacar ? [t.mas(sacar)] : []), ...reglas.slice(sacar).map((l) => corta(l, n * 2))]],
    ];
    return [t.inicio.join("\n"), ...bloques.filter(([, l]) => l.length).map(([titulo, l]) => [titulo, ...l].join("\n")), ...(bitacora ? [t.fin] : [])].join("\n\n");
  };
  let texto = "";
  for (const n of [240, 160, 100]) if ((texto = armar(n, 0)).length <= tope) return texto;
  for (let sacar = 1; sacar <= reglas.length && texto.length > tope; sacar++) texto = armar(100, sacar);
  return texto;
}
