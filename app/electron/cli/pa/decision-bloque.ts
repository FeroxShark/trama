// Lógica pura (sin imports de Node: la comparten el CLI `pa`, el motor `avisos-worker.ts` y la vista)
// para decidir qué DECISION / PREGUNTA de un worker entra al tablero del dueño y cuál le toca al líder.
import { decisionEsNada } from "./decision-nada.ts";

/** Los únicos motivos por los que un bloque PREGUNTA de un worker con líder entra directo al tablero. */
export const MOTIVOS_PREGUNTA = ["publicar", "borrar", "plata", "alcance", "se-ve"] as const;
export type MotivoPregunta = (typeof MOTIVOS_PREGUNTA)[number];

export interface Pregunta {
  p: string;
  c: string;
  o: string[];
  d: string;
  /** Motivo válido (`MOTIVO: publicar | borrar | plata | alcance | se-ve`), o `undefined` si falta o no es uno de los 5. */
  m?: MotivoPregunta;
  /** Las rutas de `IMAGEN:`: la de la pregunta entera (`f`) y las de sus opciones (`fo`, por posición). Sólo si vinieron; que sirvan lo mira ganchos.ts. */
  f?: string;
  fo?: Record<number, string>;
}

export interface Bloque {
  /** null = sin preguntas válidas (sin bloque, o alguna con menos de 2 o más de 4 opciones). */
  preguntas: Pregunta[] | null;
  pruebas: string[];
}

const limpio = (t: string) => t.replace(/^[*_ \t]+|[*_ \t]+$/g, "");
const valor = (s: string) => limpio(s.replace(/^[^:]*:/, ""));

/**
 * Una DECISION que empieza con «nada» seguida de punto, coma, dos puntos, paréntesis, guion, salto o fin
 * nunca crea un item, sea lo que sea lo que siga («nada. Supuestos: …», «nada. Quedó sin terminar…»).
 * «Nada de esto se publica sin…» NO matchea.
 */
export function decisionEmpiezaConNada(d: string): boolean {
  const x = d.replace(/[*_`]/g, "").trim();
  return /^nada(?:[ \t]*(?:[.,:()\-–—\r\n]|$))/i.test(x);
}

/** Valida el valor de `MOTIVO:` (uno de los 5 motivos); `null` si falta o es otro. */
export function motivoPreguntaDe(v: string): MotivoPregunta | null {
  const t = limpio(v).toLowerCase().replace(/[.;]+$/, "");
  return (MOTIVOS_PREGUNTA as readonly string[]).includes(t) ? (t as MotivoPregunta) : null;
}

/** La ruta de un `IMAGEN:` sin comillas ni acentos graves; "" si no trae ninguna («nada», «ninguna», «-»). */
const rutaDeImagen = (v: string): string => {
  const r = v.trim().replace(/^[`"'<]+|[`"'>]+$/g, "").trim();
  return /^(?:nada|ninguna?|no|-)?[.]?$/i.test(r) ? "" : r;
};

/** `bloque_de`: las PREGUNTA/MOTIVO/CONTEXTO/OPCION/DEFECTO (con su IMAGEN) y los PROBAR del RESULTADO. No rompe bloques viejos sin MOTIVO. */
export function bloqueDe(res: string): Bloque {
  const ps: Pregunta[] = [];
  const pruebas: string[] = [];
  let q: (typeof ps)[number] | null = null;
  let enctx = false;
  let entest = 0;
  const cierra = () => {
    enctx = false;
    entest = 0;
  };
  const lineas = res.split("\n");
  if (lineas[lineas.length - 1] === "") lineas.pop();
  for (const linea of lineas) {
    const s = linea.replace(/^[*#> \t-]+/, "");
    const h = s.toUpperCase();
    if (/^[ \t]*$/.test(s)) {
      cierra();
      continue;
    }
    if (/^(RESULTADO|ARCHIVOS|DECISI(O|Ó)N|SIGUE|FREN(O|Ó)|HALLAZGO|FALTA|CAMBIO)[ \t*_]*:/.test(h)) {
      q = null;
      cierra();
      continue;
    }
    if (/^PROBAR[ \t*_]*:/.test(h)) {
      q = null;
      cierra();
      const v = valor(s);
      entest = 1;
      if (v !== "") pruebas.push(v);
      else entest = 2;
      continue;
    }
    if (entest && !/^(PREGUNTA|MOTIVO|CONTEXTO|IMAGEN|OPCI(O|Ó)N|DEFECTO)[ \t*_]*:/.test(h)) {
      const v = limpio(s);
      if (entest === 2 || /^[ \t]*[-*•][ \t]/.test(linea)) pruebas.push(v);
      continue;
    }
    if (/^PREGUNTA[ \t*_]*:/.test(h)) {
      cierra();
      q = { p: valor(s), c: "", o: [], d: "" };
      ps.push(q);
      continue;
    }
    if (!q) continue;
    if (/^MOTIVO[ \t*_]*:/.test(h)) {
      cierra();
      const m = motivoPreguntaDe(valor(s));
      if (m) q.m = m;
      else delete q.m;
      continue;
    }
    if (/^IMAGEN[ \t*_]*:/.test(h)) {
      cierra();
      // Debajo de una OPCION es de esa opción; antes de la primera, de la pregunta entera. Una vacía o de más no rompe el bloque.
      const r = rutaDeImagen(s.replace(/^[^:]*:[*_]*/, ""));
      if (r && q.o.length) q.fo = { ...q.fo, [q.o.length - 1]: r };
      else if (r) q.f = r;
      continue;
    }
    if (/^CONTEXTO[ \t*_]*:/.test(h)) {
      cierra();
      q.c = valor(s);
      enctx = true;
      continue;
    }
    if (/^OPCI(O|Ó)N[ \t*_]*:/.test(h)) {
      cierra();
      q.o.push(valor(s));
      continue;
    }
    if (/^(DEFECTO|POR DEFECTO|DEFAULT)[ \t*_]*:/.test(h)) {
      cierra();
      q.d = valor(s);
      continue;
    }
    if (enctx && q.c !== "") q.c += ` ${limpio(s)}`;
  }
  const defecto = (v0: string, q2: { o: string[] }): string => {
    let v = limpio(v0).toLowerCase();
    v = v.replace(/^opci(o|ó)n[ \t]+/, "").replace(/[.)]$/, "");
    const n = q2.o.length;
    if (/^[0-9]+$/.test(v)) return Number(v) >= 1 && Number(v) <= n ? String(Number(v)) : "";
    if (/^[a-d]$/.test(v)) {
      const i = "abcd".indexOf(v) + 1;
      return i <= n ? String(i) : "";
    }
    for (let i = 0; i < n; i++) if (q2.o[i]!.toLowerCase().replace(/[.]$/, "") === v) return String(i + 1);
    return "";
  };
  const ok = ps.length > 0 && ps.every((x) => x.p !== "" && x.o.length >= 2 && x.o.length <= 4);
  return {
    preguntas: ok
      ? ps.map((x) => ({
          p: x.p,
          c: x.c,
          o: x.o,
          d: x.d === "" ? "" : defecto(x.d, x),
          ...(x.m ? { m: x.m } : {}),
          ...(x.f ? { f: x.f } : {}),
          ...(x.fo ? { fo: x.fo } : {}),
        }))
      : null,
    pruebas,
  };
}

const OTRO_ENC = /^[*#> \t-]*(RESULTADO|ARCHIVOS|DECISI(O|Ó)N|SIGUE|FREN(O|Ó)|HALLAZGO|FALTA|CAMBIO|PREGUNTA|MOTIVO|CONTEXTO|IMAGEN|OPCI(O|Ó)N|DEFECTO|PROBAR)[*]*:/i;

function campoPuro(re: string, texto: string, todo = false): string {
  const l = texto.split("\n");
  if (l.length > 1 && l[l.length - 1] === "" && texto.endsWith("\n")) l.pop();
  const anc = new RegExp(`^[*#> \\t-]*${re}[*]*:`);
  let a = -1;
  for (let i = 0; i < l.length; i++) if (anc.test(l[i]!)) a = i;
  if (a < 0) return "";
  let t = l[a]!.replace(new RegExp(`^[*#> \\t-]*${re}[*]*:[*]*`), "");
  if (todo) {
    for (let j = a + 1; j < l.length && !OTRO_ENC.test(l[j]!); j++) t += "\n" + l[j];
  } else if (/^[ \t]*$/.test(t)) {
    t = "";
    for (let j = a + 1; j < l.length && !OTRO_ENC.test(l[j]!); j++) {
      if (/^[ \t]*$/.test(l[j]!)) {
        if (t !== "") break;
        continue;
      }
      t += (t === "" ? "" : " ") + l[j];
    }
  }
  t = t.replace(/[*#> \t-]*SIGUE[*]*:[\s\S]*$/, "").trim();
  const cs = Array.from(t);
  return (cs.length > (todo ? 2000 : 400) ? cs.slice(0, todo ? 2000 : 400).join("") : t).replace(/\n+$/, "");
}

/**
 * Dado el `result` crudo de un worker lanzado por un líder: ¿dejó una DECISION que NO entró al tablero
 * y le toca resolver al líder (prosa sin PREGUNTA válida, o PREGUNTA sin MOTIVO válido)?
 * También avisa `esNada` cuando la DECISION empezaba con «nada…» (no es decisión para nadie).
 */
export function decisionParaLiderDe(res: string): { paraLider: boolean; texto: string; esNada: boolean } {
  const f = campoPuro("FALTA", res);
  if (f.replace(/\*/g, "").trim() !== "" && !decisionEsNada(f)) return { paraLider: false, texto: "", esNada: false };
  const primera = campoPuro("DECISI(O|Ó)N", res, false);
  const esNada = primera !== "" && (decisionEsNada(primera) || decisionEmpiezaConNada(primera));
  if (esNada) return { paraLider: false, texto: "", esNada: true };
  const todo = primera ? campoPuro("DECISI(O|Ó)N", res, true) : "";
  const bloque = bloqueDe(res);
  if (bloque.preguntas) {
    const sinMotivo = bloque.preguntas.filter((q) => !q.m);
    if (!sinMotivo.length) return { paraLider: false, texto: "", esNada: false };
    return { paraLider: true, texto: todo || sinMotivo.map((q) => q.p).join("\n"), esNada: false };
  }
  if (todo) return { paraLider: true, texto: todo, esNada: false };
  return { paraLider: false, texto: "", esNada: false };
}
