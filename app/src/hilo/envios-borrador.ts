// Un mensaje que salió de la caja y todavía no se confirmó. Mientras viaja se guarda con lo de su caja (si la app se cierra, al abrir está
// ahí); si falla vuelve, unido a lo que se haya escrito después. Uno que falló pudo haber llegado igual (se cortó la red antes de la
// respuesta): mandarlo tal cual usa la misma clave (datos/envio-unico.ts), y si se lo ve en el chat o en la cola, sale solo de la caja (`conciliar`).
// Lo prueba tests/envio-que-falla.test.ts.
import type { Imagen } from "../../electron/imagenes";
import { huella } from "../datos/envio-unico";
import { type Archivo, esArchivo, fotoAdjuntos, fotoArchivos, imagenesDe, leerAdjuntos, quitarAdjunto } from "./adjuntos";
import { alSoltarBorrador, fotoBorradores, leerBorrador, llenarBorrador, ponerBorrador, restaurarBorrador } from "./borradores";
import type { CajaGuardada } from "./cajas-locales";
import { huboCambio } from "./cambios";

/** `crudo`: lo que decía la caja. `t`: lo que salió (con las rutas). `desde` (ms): lo último dicho en el chat al mandarlo; `null`: no se puede comparar.
 *  `imagenes`: las fotos que van viajando (sólo en memoria; se guardan en IndexedDB). `fotos`: sus huellas, que sí se guardan con el texto. */
export type Envio = { id: number; crudo: string; t: string; desde: number | null; archivos: Archivo[]; imagenes?: Imagen[]; fotos?: string[] };
export type Dicho = { texto: string; ts: number };

/** Dónde se guardan entre lo que va aparte del texto (`Borrador.extra`), sólo al guardar. */
const EXTRA = "envios";
const viajando = new Map<string, Envio[]>();
const fallados = new Map<string, Envio[]>();
let n = 0;

const sacar = (m: Map<string, Envio[]>, clave: string, e: Envio) => {
  const l = (m.get(clave) ?? []).filter((x) => x !== e);
  if (l.length) m.set(clave, l);
  else m.delete(clave);
};
const sumar = (m: Map<string, Envio[]>, clave: string, e: Envio) => void m.set(clave, [...(m.get(clave) ?? []), e].sort((a, b) => a.id - b.id));

/** ¿Está entero, en sus propios renglones? (`sep`: qué lo separa del resto.) */
const tiene = (texto: string, parte: string, sep: string) => `${sep}${texto}${sep}`.includes(`${sep}${parte}${sep}`);
const SEP = "\n\n";
/** Los dos textos, uno abajo del otro; si uno ya está en el otro, no se repite. */
export function unir(a: string, b: string): string {
  if (!a.trim() || tiene(b, a, SEP)) return b;
  if (!b.trim() || tiene(a, b, SEP)) return a;
  return a + SEP + b;
}
function quitar(texto: string, parte: string): string {
  const todo = SEP + texto + SEP;
  const i = todo.indexOf(SEP + parte + SEP);
  if (i < 0) return texto;
  return [todo.slice(SEP.length, i), todo.slice(i + parte.length + 2 * SEP.length, -SEP.length)].filter(Boolean).join(SEP);
}

/** Sale de la caja (queda vacía) y viaja. */
export function partio(clave: string, x: Omit<Envio, "id">): Envio {
  const e: Envio = { ...x, id: ++n, ...(x.imagenes?.length ? { fotos: x.imagenes.map((i) => huella(i.datos)) } : {}) };
  sumar(viajando, clave, e);
  // Lo que había fallado y va adentro de éste ya no se busca aparte.
  for (const f of fallados.get(clave) ?? []) if (tiene(x.crudo, f.crudo, SEP)) sacar(fallados, clave, f);
  ponerBorrador(clave, { texto: "", error: null });
  return e;
}

export function llego(clave: string, e: Envio) {
  sacar(viajando, clave, e);
  huboCambio();
}

/** No salió: vuelve a la caja en su lugar, después de lo que se mandó antes y antes de lo que se escribió después. */
export function volvio(clave: string, e: Envio, error: string) {
  sacar(viajando, clave, e);
  const hay = leerBorrador(clave).texto;
  let texto = unir(e.crudo, hay);
  const previo = (fallados.get(clave) ?? []).filter((f) => f.id < e.id && f.crudo && tiene(hay, f.crudo, SEP)).at(-1);
  if (previo && texto !== hay) {
    const todo = hay + SEP;
    const fin = (SEP + todo).indexOf(SEP + previo.crudo + SEP) + previo.crudo.length;
    texto = [hay.slice(0, fin), e.crudo, hay.slice(fin + SEP.length)].filter(Boolean).join(SEP);
  }
  if (e.crudo) sumar(fallados, clave, e);
  llenarBorrador(clave, texto, error);
}

/** ¿Hay algo saliendo de esa caja? */
export const hayEnViaje = (clave: string) => viajando.has(clave);

/** ¿Volvió a esa caja algo que no se sabe si llegó? */
export const hayFallados = (clave: string) => fallados.has(clave);

/** ¿Desde cuándo mirar para saber si `t` llegó? Si ya se dijo lo mismo, no se puede distinguir (`null`). */
export const desdeCuando = (t: string, dichos: readonly Dicho[]): number | null => (!t || dichos.some((d) => tiene(d.texto, t, "\n")) ? null : dichos.reduce((m, d) => Math.max(m, d.ts), 0));

/** Los archivos y las fotos de algo que llegó salen de la caja. */
function soltarAdjuntos(clave: string, e: Envio) {
  const rutas = new Set(e.archivos.map((a) => a.ruta));
  const fotos = [...(e.fotos ?? [])];
  for (const a of leerAdjuntos(clave)) {
    if (esArchivo(a)) {
      if (rutas.has(a.ruta)) quitarAdjunto(clave, a.id);
      continue;
    }
    const i = fotos.indexOf(huella(a.datos));
    if (i < 0) continue;
    fotos.splice(i, 1);
    quitarAdjunto(clave, a.id);
  }
}

/** Lo que había fallado y sin embargo está en el chat o en la cola sale de la caja, con sus adjuntos. Devuelve lo que había llegado. */
export function conciliar(clave: string, dichos: readonly Dicho[]): Envio[] {
  const llegaron: Envio[] = [];
  for (const f of fallados.get(clave) ?? []) {
    const texto = leerBorrador(clave).texto;
    const sigue = tiene(texto, f.crudo, SEP);
    const esta = f.desde !== null && dichos.some((d) => d.ts > f.desde! && tiene(d.texto, f.t, "\n"));
    if (sigue && !esta) continue;
    sacar(fallados, clave, f);
    if (!sigue) continue; // lo cambió o lo borró: ya es otro texto
    llegaron.push(f);
    soltarAdjuntos(clave, f);
    llenarBorrador(clave, quitar(texto, f.crudo));
  }
  return llegaron;
}

/** Las fotos de cada caja: las que están viajando y las que están adentro. */
export function fotoImagenesSinMandar(): Record<string, Imagen[]> {
  const r: Record<string, Imagen[]> = {};
  for (const [clave, van] of viajando) r[clave] = van.flatMap((e) => e.imagenes ?? []);
  for (const [clave] of fotoAdjuntos()) (r[clave] ??= []).push(...imagenesDe(leerAdjuntos(clave)));
  for (const [clave, l] of Object.entries(r)) if (!l.length) delete r[clave];
  return r;
}

/** Lo de cada caja para guardar (sin imágenes): lo escrito, con lo que está viajando arriba. */
export function fotoGuardable(): Record<string, CajaGuardada> {
  const r: Record<string, CajaGuardada> = {};
  for (const [clave, b] of fotoBorradores()) r[clave] = { ...b };
  for (const [clave, archivos] of Object.entries(fotoArchivos())) r[clave] = { ...(r[clave] ?? { texto: "" }), archivos };
  for (const clave of new Set([...viajando.keys(), ...fallados.keys()])) {
    const van = viajando.get(clave) ?? [];
    const c = r[clave] ?? { texto: "" };
    const texto = van.reduceRight((t, e) => unir(e.crudo, t), c.texto);
    const rutas = new Set((c.archivos ?? []).map((a) => a.ruta));
    const archivos = [...van.flatMap((e) => e.archivos).filter((a) => !rutas.has(a.ruta) && rutas.add(a.ruta)), ...(c.archivos ?? [])];
    const envios = [...van, ...(fallados.get(clave) ?? [])].filter((e) => e.crudo && tiene(texto, e.crudo, SEP)).sort((a, b) => a.id - b.id);
    if (!texto && !archivos.length && !c.extra) continue;
    r[clave] = {
      texto,
      ...(c.extra || envios.length ? { extra: { ...c.extra, ...(envios.length ? { [EXTRA]: JSON.stringify(envios.map(({ id: _, imagenes: __, ...e }) => e)) } : {}) } } : {}),
      ...(archivos.length ? { archivos } : {}),
    };
  }
  return r;
}

/** Lo guardado de una caja vuelve: con `reemplazar`, tal cual (lo cambió otra pestaña); si no, sólo a una caja vacía. */
export function restaurarCaja(clave: string, texto: string, extra?: Record<string, string>, reemplazar?: (clave: string, texto: string, extra?: Record<string, string>) => void) {
  const { [EXTRA]: envios, ...resto } = extra ?? {};
  if (reemplazar || !leerBorrador(clave).texto) {
    fallados.delete(clave);
    try {
      for (const x of JSON.parse(envios ?? "[]") as Partial<Envio>[])
        if (typeof x?.crudo === "string" && typeof x.t === "string") sumar(fallados, clave, { id: ++n, crudo: x.crudo, t: x.t, desde: typeof x.desde === "number" ? x.desde : null, archivos: Array.isArray(x.archivos) ? x.archivos : [], ...(Array.isArray(x.fotos) ? { fotos: x.fotos } : {}) });
    } catch {
      // Roto: el texto vuelve igual.
    }
  }
  (reemplazar ?? restaurarBorrador)(clave, texto, Object.keys(resto).length ? resto : undefined);
}

alSoltarBorrador((clave) => {
  viajando.delete(clave);
  fallados.delete(clave);
});
