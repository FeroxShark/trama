// "Integrar solo lo seguro" (B22): qué rama se puede integrar sin preguntarle a
// nadie. Sin imports: lo prueba tests/seguro.test.ts. El motor que lo corre está
// en autointegrar.ts.

/** Lo que se mira de una fila de `pa --hilos --json`. */
export type HiloSeguro = {
  id: string;
  proyecto: string;
  estado: string;
  inicio: number;
  rama: string | null;
  commits: number | null;
  decision_nada: boolean | null;
  /** El texto de su DECISION; `null`: no dijo ninguna. */
  decision?: string | null;
  /** Cómo le fue a `pa` al repetir la prueba del encargo: "ok", "rojo", "ocupado" (no corrió: el turno de pruebas) o "no-repetida". Sin venir: no había nada para repetir. */
  verificacion?: string | null;
  en_cola?: boolean;
  /** Frenó a medias y sigue sola en esta otra corrida, sobre la misma rama (cli/pa/seguir-solo.ts). */
  continua?: string | null;
  jefe_id?: string | null;
  /** La corrida que continúa (`--seguir`, `--actualizar`). */
  sigue_de?: string | null;
  /** Si algún día `pa` lo manda: el código de salida del worker. */
  rc?: number | null;
};

const VIVO = new Set(["trabajando", "colgado"]);
/** Con estos estados la rama ya no está pendiente. */
export const RESUELTO = new Set(["integrado", "descartado", "revertido", "archivado"]);

/** El worker sigue (o espera puesto): su rama no se toca. */
export const vivo = (h: Pick<HiloSeguro, "estado" | "en_cola">) => VIVO.has(h.estado) || !!h.en_cola;

/**
 * Una fila por rama, la de la corrida más nueva: un `--seguir` o un
 * `--actualizar` trabaja sobre la rama de la corrida que continúa, y mientras
 * corre la vieja sigue diciendo "listo".
 */
export function ultimasPorRama<H extends HiloSeguro>(hilos: H[]): Map<string, H> {
  const m = new Map<string, H>();
  for (const h of hilos) {
    if (!h.rama) continue;
    const otro = m.get(h.rama);
    if (!otro || h.inicio > otro.inicio) m.set(h.rama, h);
  }
  return m;
}

/**
 * Qué se sabe del líder que lanzó una rama. `reciente`: sin proceso, pero activo hace poco (la PC se reinició y Trama todavía no lo
 * levantó, o la persona lo cerró hace un rato); `desconocido`: no hay de dónde sacar su última actividad.
 */
export type EstadoLider = "vivo" | "reciente" | "inactivo" | "archivado" | "desconocido";

/** Sin actividad por más de esto, el líder ya no tiene la rama entre manos. */
export const LIDER_RECIENTE_S = 48 * 3600;

/** `actividad` y `ahora` en epoch s; `actividad` null: no se sabe. */
export function estadoLider(l: { vivo: boolean; archivado: boolean; actividad: number | null }, ahora: number): EstadoLider {
  if (l.vivo) return "vivo";
  if (l.archivado) return "archivado";
  if (l.actividad === null || !(l.actividad > 0)) return "desconocido";
  return ahora - l.actividad > LIDER_RECIENTE_S ? "inactivo" : "reciente";
}

/**
 * Los líderes de cada rama: los de todas sus corridas, no sólo la última. Un `--actualizar` que lanza Trama no tiene líder propio, y la
 * rama sigue siendo de quien la empezó. "" (nadie lo conoce): continúa una corrida que ya no está en la lista.
 */
export function lideresPorRama(hilos: readonly HiloSeguro[]): Map<string, string[]> {
  const ids = new Set(hilos.map((h) => h.id));
  const m = new Map<string, Set<string>>();
  for (const h of hilos) {
    if (!h.rama) continue;
    let s = m.get(h.rama);
    if (!s) m.set(h.rama, (s = new Set()));
    if (h.jefe_id) s.add(h.jefe_id);
    else if (h.sigue_de && !ids.has(h.sigue_de)) s.add("");
  }
  return new Map([...m].map(([r, s]) => [r, [...s]]));
}

/**
 * Las ramas con la prueba del encargo fallando (`verificacion=rojo`, cli/pa/devolver.ts). Manda el último veredicto: un verde posterior la
 * saca. Una corrida sin veredicto (ausente, «no se pudo comprobar») no dice nada: ni pone un rojo ni tapa el de antes (un `--actualizar` no
 * trae prueba que repetir). Un rojo que alguien integró igual a mano ya está resuelto.
 */
export function ramasEnRojo(hilos: readonly HiloSeguro[]): Set<string> {
  const r = new Set<string>();
  for (const h of [...hilos].sort((a, b) => a.inicio - b.inicio)) {
    if (!h.rama) continue;
    if (h.estado === "integrado" || h.verificacion === "ok") r.delete(h.rama);
    else if (h.verificacion === "rojo") r.add(h.rama);
  }
  return r;
}

/**
 * Las ramas donde la prueba no llegó a correr porque el turno estaba ocupado (`verificacion=ocupado`): no está en rojo, pero tampoco
 * comprobada. La saca un verde o un rojo posterior (el rojo ya la frena solo), o haberla integrado a mano.
 */
export function ramasSinComprobar(hilos: readonly HiloSeguro[]): Set<string> {
  const r = new Set<string>();
  for (const h of [...hilos].sort((a, b) => a.inicio - b.inicio)) {
    if (!h.rama) continue;
    if (h.estado === "integrado" || h.verificacion === "ok" || h.verificacion === "rojo") r.delete(h.rama);
    else if (h.verificacion === "ocupado") r.add(h.rama);
  }
  return r;
}

const MOTIVO_OCUPADO = "no se pudo comprobar: el turno de pruebas estaba ocupado";
const MOTIVO_ROJO = "la prueba que pedía el encargo sigue fallando";
const MOTIVO_DECISION = "pide una decisión";

export type Contexto = {
  /** El proyecto (la carpeta de `pa --hilos`) tiene `tests` en el registry. */
  tests: (proyecto: string) => boolean;
  /** Qué es del líder que la lanzó: mientras la tenga entre manos, la integra ese líder. */
  lider: (sid: string) => EstadoLider;
  /** El motivo con que alguien frenó la rama a mano (`pa --no-integrar`), o null. */
  freno: (h: HiloSeguro) => string | null;
};

/** Por qué la rama no es de Trama aunque el trabajo haya salido bien: la frenaron, o un líder la tiene (o puede tenerla) entre manos. */
export function motivoAjena(h: HiloSeguro, ctx: Contexto, lideres: readonly string[] = h.jefe_id ? [h.jefe_id] : []): string | null {
  const freno = ctx.freno(h);
  if (freno !== null) return `está frenada a mano: ${freno}`;
  const estados = lideres.map((sid) => (sid ? ctx.lider(sid) : "desconocido"));
  if (estados.includes("vivo")) return "la integra el líder que la lanzó";
  if (estados.includes("reciente")) return "la integra el líder que la lanzó (estuvo activo hace menos de 48 horas)";
  if (estados.includes("desconocido")) return "no se sabe si el líder que la lanzó todavía la tiene entre manos";
  return null;
}

/**
 * Por qué una rama NO se integra sola, en pocas palabras (`null`: es segura). Es la fuente de `esSeguro`: un solo lugar para la
 * regla y para decírsela al líder (electron/autointegrar.ts, `integracionDe`). `lideres`: los de la rama (`lideresPorRama`); `rojo`: si
 * la rama está en rojo (`ramasEnRojo`; sin la lista, lo que diga la corrida) y `sinComprobar` igual (`ramasSinComprobar`).
 */
export function motivoNoSeguro(
  h: HiloSeguro,
  ultima: HiloSeguro | undefined,
  ctx: Contexto,
  lideres?: readonly string[],
  rojo = h.verificacion === "rojo",
  sinComprobar = h.verificacion === "ocupado",
): string | null {
  if (!h.rama) return "no tiene rama";
  const freno = motivoAjena(h, ctx, []);
  if (freno) return freno;
  if (ultima && ultima.id !== h.id) return "su rama tiene una corrida más nueva";
  if (h.continua) return `siguió sola con ${h.continua}`;
  if (h.rc != null && h.rc !== 0) return `salió con código ${h.rc}`;
  // `--esperar` cobra el resultado (`.listo` pasa a `.entregado`) y la fila queda «entregado»: con rc 0 durable el éxito no se pierde por haberlo leído
  const evaluable = h.estado === "listo" || h.estado === "decision" || (h.estado === "entregado" && h.rc === 0);
  if (!evaluable) return h.estado === "entregado" ? "ya se entregó y no se sabe si terminó bien" : "no terminó bien";
  if (rojo) return MOTIVO_ROJO;
  if (sinComprobar) return MOTIVO_OCUPADO;
  if (h.decision_nada !== true) return MOTIVO_DECISION;
  if (!((h.commits ?? 0) > 0)) return "no tiene commits";
  if (vivo(h)) return "sigue corriendo";
  if (!ctx.tests(h.proyecto)) return "el proyecto no tiene tests registrados";
  return motivoAjena(h, ctx, lideres);
}

/**
 * Por qué NO se reintenta después de un `--actualizar` que terminó (`null`: se reintenta). Es la misma regla de la primera vez para el rojo
 * y la DECISION. Si salió mal sin pedir nada se reintenta igual: `pa` ve si la rama quedó bien, y otro conflicto queda como falla.
 */
export function motivoNoReintentar(actualizada: HiloSeguro, rojo = actualizada.verificacion === "rojo", sinComprobar = actualizada.verificacion === "ocupado"): string | null {
  if (rojo) return MOTIVO_ROJO;
  if (sinComprobar) return MOTIVO_OCUPADO;
  if (actualizada.rc != null && actualizada.rc !== 0 && !actualizada.decision) return null;
  return actualizada.decision_nada === true ? null : MOTIVO_DECISION;
}

/**
 * El motivo para el aviso de fin de un worker (autointegrar.ts, `integracionDe`). La fila es de la última barrida: si ahí el worker
 * seguía, su motivo de entonces («no terminó bien», «sigue corriendo») ya no vale, porque el aviso llega justo porque terminó.
 */
export function motivoAlTerminar(h: HiloSeguro, ultima: HiloSeguro | undefined, ctx: Contexto, lideres?: readonly string[], rojo?: boolean, sinComprobar?: boolean): string | null {
  if (vivo(h)) return motivoAjena(h, ctx, lideres) ?? "la barrida todavía no la tomó";
  return motivoNoSeguro(h, ultima, ctx, lideres, rojo, sinComprobar);
}

/**
 * Seguro = terminó bien y no pide nada (listo o decision con "DECISION: nada"),
 * sin la prueba del encargo en rojo, rc 0 si se sabe, con commits, el worker ya no corre, el proyecto tiene `tests`
 * (`--integrar --tests` es la red), nadie la frenó a mano y no la tiene entre
 * manos un líder (`EstadoLider`: vivo, activo hace menos de 48 h, o no se sabe).
 * Se mira la última corrida de su rama (`ultima`): si es otra, tiene que ser ella.
 */
export const esSeguro = (h: HiloSeguro, ultima: HiloSeguro | undefined, ctx: Contexto, lideres?: readonly string[], rojo?: boolean, sinComprobar?: boolean): boolean =>
  motivoNoSeguro(h, ultima, ctx, lideres, rojo, sinComprobar) === null;

/** Las ramas que se pueden integrar solas, en orden de llegada (lo más viejo primero). */
export function seguras<H extends HiloSeguro>(hilos: H[], ctx: Contexto): H[] {
  const ultimas = ultimasPorRama(hilos);
  const lideres = lideresPorRama(hilos);
  const rojas = ramasEnRojo(hilos);
  const sinComprobar = ramasSinComprobar(hilos);
  return [...ultimas.values()]
    .filter((h) => !RESUELTO.has(h.estado) && esSeguro(h, ultimas.get(h.rama!), ctx, lideres.get(h.rama!), rojas.has(h.rama!), sinComprobar.has(h.rama!)))
    .sort((a, b) => a.inicio - b.inicio);
}

/** El id de la corrida que lanzó `pa … --async` ("… (id: 20261003-…, log: …)"); `null` si no lo dijo. */
export function idLanzado(salida: string): string | null {
  return salida.match(/\(id: (\d{8}-\d{6}-\d+)[,)]/)?.[1] ?? null;
}

/** Con este código `pa --integrar` avisa de conflictos con main (propone `--actualizar`). */
export const RC_CONFLICTO = 80;
/** Con éste, que algo lo tiene ocupado (otra integración, un worker): no es una falla, se intenta más tarde. */
export const RC_OCUPADO = 75;
