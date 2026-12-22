// Lo que espera sudo, junto (idea 47): los pedidos sin contestar de todos los líderes y los comandos con sudo que hay en el campo «prueba»
// de los items abiertos del tablero. Lo muestra una sola lista (src/hilo/ColaSudo.tsx), en la PC y en el celular, y se resuelve de a uno.
// Puro: la vista del tablero, las máquinas, el que corre y el que contesta el item se inyectan. Lo prueba tests/sudo-espera.test.ts.
//
// Del tablero sale texto libre que escribió cualquiera, así que:
//  - se toma sólo lo que a simple vista es un comando (entre comillas invertidas, o desde `sudo`/`ssh` al principio de la línea o después de
//    «: »); un «sudo» suelto en una oración no es un comando;
//  - se corre sólo lo que da lo mismo corrido entero como root (`correSolo`): el que lo pega en una terminal corre como root cada tramo con
//    `sudo` y el resto como él. Lo demás se muestra igual, para copiar;
//  - aprobar lleva el texto que la persona leyó: si el item cambió desde entonces, no corre;
//  - una vez corrido o rechazado no vuelve a la lista: la respuesta queda en el item, que no se cierra.
import type { ResultadoAprobar, OrigenSudo } from "./sudo-pedidos.ts";

/** Por qué un comando del tablero se copia y no se corre desde acá. */
export type PorqueCopiar = "windows" | "mezcla" | "maquina";
export type EsperaTablero = {
  /** `<item>:<n>`: un item puede traer varios. */
  id: string;
  item: number;
  titulo: string;
  proyecto: string;
  /** Quién lo anotó en el tablero (pa, trama, a mano…). */
  origen: string;
  /** El campo «prueba» entero: qué tiene que pasar. */
  prueba: string;
  comando: string;
  /** Dónde se puede correr. Con más de una, la elige la persona. Vacío: sólo copiar. */
  maquinas: string[];
  porque?: PorqueCopiar;
};
/** `apagado`: el panel no está prendido y no hay nada que mostrar. `copiar`: Windows, sin sudo. */
export type ListaEspera<P = unknown> = { modo: "apagado" | "copiar" | "correr"; pedidos: P[]; tablero: EsperaTablero[]; frenado: number | null };

/** Las columnas que se miran: lo que está en `ideas` todavía no se decidió hacer. */
const COLUMNAS = ["espera-dueno", "bandeja", "sigue", "en-curso", "espera-externo"];
const MAX_COMANDO = 4000;

/** Los comandos con sudo de un campo «prueba», en orden y sin repetir. En Windows, también los que piden una ventana de administrador. */
export function comandosDePrueba(prueba: string, win = false): string[] {
  const out: string[] = [];
  const sumar = (c: string) => {
    const x = c.trim();
    if (x && x.length <= MAX_COMANDO && !out.includes(x)) out.push(x);
  };
  const admin = win && /administra(dor|tor)|elevad/i.test(prueba);
  for (const linea of prueba.split(/\r?\n/)) {
    const entre = [...linea.matchAll(/`([^`]+)`/g)].map((m) => m[1]!).filter((c) => admin || /(^|[\s'"(;&|])sudo\s+\S/.test(c));
    if (entre.length) {
      entre.forEach(sumar);
      continue;
    }
    const m = /(?:^|:)\s*(?:\$\s+)?((?:sudo|ssh)\s+\S.*)$/.exec(linea);
    if (!m || !/(^|[\s'"(;&|])sudo\s+\S/.test(m[1]!)) continue;
    // «sudo smartctl -a /dev/sda   (tiene que decir PASSED)»: la nota del final no es del comando.
    sumar(m[1]!.replace(/([^|&;(\s])\s+\([^()]*\s[^()]*\)\s*\.?$/, "$1"));
  }
  return out;
}

/** ¿Corrido entero como root hace lo mismo que pegado en una terminal? Ante la duda, no. */
export function correSolo(comando: string): boolean {
  // La carpeta, el usuario y las redirecciones serían los de root; y nada que quede en segundo plano.
  if (/[~`<>\n]|\$|(^|[\s'"=])\.{1,2}\//.test(comando) || /(^|[^&])&([^&]|$)/.test(comando)) return false;
  return comando.split(/&&|\|\||[;|]/).every((tramo) => /^\s*sudo\s+(?!-)\S/.test(tramo) && !/^\s*sudo\s+(su|bash|sh|zsh|fish)\s*$/.test(tramo));
}

/** `ssh -t servidor 'sudo …'`: la máquina y lo que corre allá; `null` si no es así de simple. */
export function deSsh(comando: string): { host: string; comando: string } | null {
  const m = /^ssh\s+(?:-(?:t|tt|T)\s+)*([A-Za-z0-9][\w.@-]*)\s+(?:'([^']+)'|"([^"$`\\]+)"|([^'"|&;<>$`]+))$/.exec(comando);
  return m ? { host: m[1]!, comando: (m[2] ?? m[3] ?? m[4])!.trim() } : null;
}

type Maquinas = Record<string, { host?: string }>;
const texto = (x: unknown, n: number) => (typeof x === "string" ? x.trim().slice(0, n) : "");

/** Los comandos con sudo de los items abiertos y sin contestar de la vista del tablero. */
export function esperaDelTablero(vista: unknown, o: { win: boolean; encendido: boolean; maquinas: Maquinas }): EsperaTablero[] {
  // Apagado y con sudo en la máquina, el panel no existe. En Windows no hay nada que prender: los comandos se copian.
  if (!o.encendido && !o.win) return [];
  const columnas = (vista as { columnas?: Record<string, unknown> } | null)?.columnas ?? {};
  // En Windows no hay sudo de esta máquina.
  const aca = Object.keys(o.maquinas).filter((m) => o.maquinas[m]!.host || !o.win);
  const donde = (comando: string): Pick<EsperaTablero, "comando" | "maquinas" | "porque"> => {
    const remoto = o.encendido ? deSsh(comando) : null;
    if (remoto) {
      const m = aca.filter((n) => o.maquinas[n]!.host && (n === remoto.host || o.maquinas[n]!.host === remoto.host));
      if (!m.length) return { comando, maquinas: [], porque: "maquina" };
      return correSolo(remoto.comando) ? { comando: remoto.comando, maquinas: m.slice(0, 1) } : { comando, maquinas: [], porque: "mezcla" };
    }
    if (o.win) return { comando: comando.replace(/^sudo\s+(?!-)/, ""), maquinas: [], porque: "windows" };
    if (!correSolo(comando)) return { comando, maquinas: [], porque: "mezcla" };
    return aca.length ? { comando, maquinas: aca } : { comando, maquinas: [], porque: "maquina" };
  };
  return COLUMNAS.flatMap((c) => (Array.isArray(columnas[c]) ? (columnas[c] as Record<string, unknown>[]) : [])).flatMap((i) => {
    if (!i || typeof i.id !== "number" || typeof i.prueba !== "string" || i.respuesta) return [];
    const item = i.id;
    const comun = { item, titulo: texto(i.titulo_simple, 300) || texto(i.titulo, 300), proyecto: texto(i.proyecto, 80), origen: texto(i.origen, 80), prueba: texto(i.prueba, 2000) };
    return comandosDePrueba(i.prueba, o.win).map((comando, n) => ({ id: `${item}:${n}`, ...comun, ...donde(comando) }));
  });
}

export type DepEspera<P> = {
  win: boolean;
  encendido: () => boolean;
  maquinas: () => Maquinas;
  /** `vista.json` del tablero, o `null`. */
  vista: () => Promise<unknown>;
  pedidos: () => P[];
  frenado: () => Promise<number | null>;
  correr: (x: { id: string; origen: OrigenSudo; maquina: string; comando: string; clave: string }) => Promise<ResultadoAprobar>;
  /** Deja la respuesta en el item (que sigue abierto). */
  contestar: (item: number, r: { anda: boolean; nota: string }) => Promise<unknown>;
  /** Cambió la lista. */
  avisar: () => void;
};

/** Lo que pasó con un comando del tablero cuando la persona dijo «no» o el pedido ya no es el que leyó. */
export type ResultadoTablero = ResultadoAprobar | { ok: true } | { error: "cambio" | "no pendiente" | "en curso" | "no se corre desde acá" };

export function crearSudoEspera<P>(d: DepEspera<P>) {
  const enCurso = new Set<string>();
  /** Lo resuelto en cada item (`comando` → cómo terminó): no vuelve a la lista aunque el item no se haya podido contestar. */
  const resueltos = new Map<number, Map<string, { bien: boolean; nota: string }>>();
  const resuelto = (e: EsperaTablero) => resueltos.get(e.item)?.has(e.comando) === true;

  const todos = async (): Promise<EsperaTablero[]> => {
    const encendido = d.encendido();
    return esperaDelTablero(await d.vista().catch(() => null), { win: d.win, encendido, maquinas: d.maquinas() });
  };
  /** El comando que la persona leyó, si el item lo sigue diciendo igual. */
  const buscar = async (id: string, leido: string): Promise<EsperaTablero | { error: "cambio" | "no pendiente" | "en curso" }> => {
    const e = (await todos()).find((x) => x.id === id);
    if (!e || resuelto(e)) return { error: "no pendiente" };
    if (e.comando !== leido) return { error: "cambio" };
    return enCurso.has(id) ? { error: "en curso" } : e;
  };
  /** Anota cómo terminó; con todos los comandos del item resueltos, la respuesta va al tablero. */
  const cerrar = async (e: EsperaTablero, r: { bien: boolean; nota: string }) => {
    const suyos = resueltos.get(e.item) ?? new Map<string, { bien: boolean; nota: string }>();
    resueltos.set(e.item, suyos.set(e.comando, r));
    d.avisar();
    const quedan = (await todos()).some((x) => x.item === e.item && !resuelto(x));
    if (quedan) return;
    // Con la respuesta en el item ya no hace falta recordarlo: si la persona la borra, el comando vuelve a la lista.
    await d.contestar(e.item, { anda: [...suyos.values()].every((x) => x.bien), nota: [...suyos].map(([c, x]) => `${x.nota}: ${c}`).join(" · ") }).then(() => resueltos.delete(e.item), () => {});
  };

  return {
    async lista(): Promise<ListaEspera<P>> {
      const encendido = d.encendido();
      const modo = encendido ? "correr" : d.win ? "copiar" : "apagado";
      if (modo === "apagado") return { modo, pedidos: [], tablero: [], frenado: null };
      return { modo, pedidos: encendido ? d.pedidos() : [], tablero: (await todos()).filter((e) => !resuelto(e)), frenado: encendido ? await d.frenado().catch(() => null) : null };
    },
    /** Corre un comando del tablero. `leido`: el que la persona tuvo a la vista, que es el único que corre. */
    async aprobar(id: string, leido: string, maquina: string, clave: string): Promise<ResultadoTablero> {
      const e = await buscar(id, leido);
      if ("error" in e) return e;
      if (!e.maquinas.includes(maquina)) return { error: "no se corre desde acá" };
      // Entre leer el tablero y acá pudo entrar otra aprobación: se mira de nuevo, sin esperar nada en el medio.
      if (enCurso.has(id) || resuelto(e)) return { error: "en curso" };
      enCurso.add(id);
      try {
        const r = await d.correr({ id: `tablero-${id}`, origen: { comprobado: true, nombre: `tablero #${e.item}`, proyecto: e.proyecto }, maquina, comando: e.comando, clave });
        if ("estado" in r && r.estado === "ejecutado") await cerrar(e, { bien: r.codigo === 0, nota: `Corrió con sudo en ${maquina}, código ${r.codigo}` });
        return r;
      } finally {
        clave = "";
        enCurso.delete(id);
      }
    },
    async rechazar(id: string, leido: string): Promise<ResultadoTablero> {
      const e = await buscar(id, leido);
      if ("error" in e) return e;
      await cerrar(e, { bien: false, nota: "No se corre, lo rechazó la persona" });
      return { ok: true };
    },
  };
}
export type SudoEspera = ReturnType<typeof crearSudoEspera>;
