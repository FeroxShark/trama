// La lista de chats en carpetas por proyecto (`ListaGrupos.tsx`), sin React: cada proyecto una sola vez, con sus chats calientes siempre a la
// vista y el resto detrás de «N más». Qué grupos hay, en qué orden, qué queda escondido al plegar y qué recorre el teclado.
// Pura: la prueba `tests/grupos-logica.test.ts`.
import { GENERAL } from "../datos/contrato.ts";
import { atencionItem, liderNecesita, type Item, type Rama } from "./arbol.ts";
import { necesitaAlgo, workersRecorribles, type Caliente, type Suelto } from "./calientes-logica.ts";
import type { EntradaFirma } from "./deslizar-chats-logica.ts";
import type { EntradaPlana } from "./lista-plana-logica.ts";
import { porManual } from "./orden.ts";

export type Grupo = {
  proyecto: string;
  /** Siempre a la vista. */
  calientes: Caliente[];
  sueltos: Suelto[];
  /** Lo que se pliega. */
  frias: EntradaPlana[];
  /** Sus conversaciones de Claude Code y archivados: van al final, con el grupo abierto. */
  otros: number;
  noTerminados?: number;
};

type Entrada = {
  calientes: readonly Caliente[];
  sueltos: readonly Suelto[];
  frias: readonly EntradaPlana[];
  /** Todos los proyectos, en el orden de «Demás proyectos» (`fichasBandeja`, o por nombre). */
  proyectos: readonly string[];
  /** El orden de los proyectos puesto a mano (`Orden.carpetas`) y el de los chats de cada uno (`Orden.lideres`). */
  manual?: readonly string[];
  lideres?: Readonly<Record<string, readonly string[]>>;
  otros?: (proyecto: string) => number;
  /** Cuántos no terminaron (`sin-terminar.ts`): un proyecto con sólo eso también se ve. */
  noTerminados?: (proyecto: string) => number;
  /** Lo que ya se contestó o se vio y no cuenta como pendiente (`atencion-vigente.ts`). */
  resueltos?: ReadonlySet<string>;
};

/**
 * Los proyectos con algo caliente (por urgencia de su primer chat) y los demás. En cada parte van arriba de todos los que tienen un chat que no
 * avanza sin la persona, aunque haya un orden puesto a mano; entre ellos, y en el resto, manda lo puesto a mano, con el home primero.
 */
export function armarGrupos({ calientes, sueltos, frias, proyectos, manual = [], lideres = {}, otros = () => 0, noTerminados = () => 0, resueltos }: Entrada): { vivos: Grupo[]; demas: Grupo[] } {
  const grupos = new Map<string, Grupo>();
  const de = (p: string) => grupos.get(p) ?? grupos.set(p, { proyecto: p, calientes: [], sueltos: [], frias: [], otros: otros(p), ...(noTerminados(p) ? { noTerminados: noTerminados(p) } : null) }).get(p)!;
  for (const c of calientes) de(c.proyecto).calientes.push(c);
  for (const s of sueltos) de(s.proyecto).sueltos.push(s);
  const vivos = [...grupos.values()];
  for (const e of frias) de(e.proyecto).frias.push(e);
  for (const p of proyectos) de(p);
  const lugar = new Map(proyectos.map((p, i) => [p, i]));
  const conVida = new Set(vivos);
  const demas = [...grupos.values()].filter((g) => !conVida.has(g) && (g.frias.length > 0 || g.otros > 0 || !!g.noTerminados));
  const defecto = new Map([...vivos, ...demas.sort((a, b) => (lugar.get(a.proyecto) ?? Infinity) - (lugar.get(b.proyecto) ?? Infinity))].map((g, i) => [g, i]));
  const comparar = porManual(manual, (g: Grupo) => g.proyecto, (a, b) => defecto.get(a)! - defecto.get(b)!);
  const conCasa = (a: Grupo, b: Grupo) => (manual.length ? Number(b.proyecto === GENERAL) - Number(a.proyecto === GENERAL) : 0) || comparar(a, b);
  const urgen = new Set([...grupos.values()].filter((g) => urge(g, resueltos)));
  const porUrgencia = (a: Grupo, b: Grupo) => Number(urgen.has(b)) - Number(urgen.has(a)) || conCasa(a, b);
  for (const g of grupos.values()) {
    const antes = new Map(g.frias.map((e, i) => [e, i]));
    g.frias.sort(porManual(lideres[g.proyecto], (e: EntradaPlana) => e.rama.lider?.id ?? e.clave, (a, b) => antes.get(a)! - antes.get(b)!));
  }
  return { vivos: vivos.sort(porUrgencia), demas: demas.sort(porUrgencia) };
}

/** ¿Está abierto a la derecha este chat o uno de sus workers? `activa`: el id de un worker o `lider:<sid>`. */
export const esLaAbierta = (r: Rama, activa: string | null): boolean => activa !== null && (r.clave === activa || r.vivas.some((it) => it.h.id === activa));

/** Lo frío que se dibuja: todo si el grupo está abierto; plegado, sólo el chat que se está mirando (no se pierde de vista). */
export const friasVisibles = (g: Grupo, abierto: boolean, activa: string | null): EntradaPlana[] => (abierto ? g.frias : g.frias.filter((e) => esLaAbierta(e.rama, activa)));

/** La clave con la que se recuerda si «Demás proyectos» quedó abierto (ningún proyecto se llama así). */
export const DEMAS = "·demas";

/** Lo que un grupo plegado no puede callar, en orden de urgencia. */
export type Oculto = { murieron: number; fallaron: number; esperan: number; integrar: number };

export function ocultoDe(frias: readonly EntradaPlana[], { resueltos, integrar }: { resueltos?: ReadonlySet<string>; integrar: ReadonlySet<string> }): Oculto {
  const out: Oculto = { murieron: 0, fallaron: 0, esperan: 0, integrar: 0 };
  for (const { rama: r } of frias) {
    if (r.lider?.caido === "murio") out.murieron++;
    if (r.lider && liderNecesita(r.lider)) out.esperan++;
    for (const it of [...r.vivas, ...r.viejas]) {
      const at = atencionItem(it, resueltos);
      if (at === "fallo") it.estado === "murio" ? out.murieron++ : out.fallaron++;
      else if (at === "decision") out.esperan++;
      if (integrar.has(it.h.id)) out.integrar++;
    }
  }
  return out;
}

const NADA: ReadonlySet<string> = new Set();
/** ¿Tiene algo que no avanza sin la persona? Un chat que pregunta o se cortó, o un worker que pide decidir; también si quedó plegado. */
const urge = (g: Grupo, resueltos?: ReadonlySet<string>): boolean =>
  g.calientes.some((c) => necesitaAlgo(c.estado)) || g.sueltos.some((s) => s.estado === "espera") || ocultoDe(g.frias, { resueltos, integrar: NADA }).esperan > 0;

/** Los workers que recorre el teclado, en el orden en que se dibujan. */
export function filasDeGrupos(
  grupos: readonly Grupo[],
  v: { abierto: (p: string) => boolean; activa: string | null; calPlegados: ReadonlySet<string>; plegados: (r: Rama) => boolean },
): Item[] {
  return grupos.flatMap((g) => [
    ...workersRecorribles(g.calientes, v.calPlegados, g.sueltos),
    ...friasVisibles(g, v.abierto(g.proyecto), v.activa).flatMap((e) => (e.rama.lider && v.plegados(e.rama) ? [] : e.rama.vivas)),
  ]);
}

/** La firma de orden para deslizar (`deslizar-chats.tsx`): el bloque es la parte de la lista donde se dibuja cada chat. */
export function firmaGrupos(vivos: readonly Grupo[], demas: readonly Grupo[], abierto: (p: string) => boolean, activa: string | null): EntradaFirma[] {
  const de = (gs: readonly Grupo[], bloque: "cal" | "ant") =>
    gs.flatMap((g): EntradaFirma[] => [
      ...g.calientes.map((c) => ({ clave: `l:${c.lider.id}`, bloque })),
      ...g.sueltos.map((s) => ({ clave: `s:${s.item.h.id}`, bloque })),
      ...friasVisibles(g, abierto(g.proyecto), activa).map((e) => ({ clave: e.rama.lider ? `l:${e.rama.lider.id}` : `s:${e.rama.vivas[0]?.h.id}`, bloque })),
    ]);
  return [...de(vivos, "cal"), ...de(demas, "ant")];
}
