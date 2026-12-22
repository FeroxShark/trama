// Lo que espera sudo, junto (idea 47): los pedidos sin contestar de todos los líderes y los comandos con sudo que hay en el campo «prueba»
// de los items abiertos del tablero. Lo muestra una sola lista (src/hilo/ColaSudo.tsx), en la PC y en el celular, y se resuelve de a uno.
// Puro: la vista del tablero, las máquinas, el que corre y el que contesta el item se inyectan. Lo prueba tests/sudo-espera.test.ts.
//
// Del tablero sale texto libre que escribió cualquiera, así que:
//  - se corre sólo lo que está entre comillas invertidas: afuera no se sabe dónde termina el comando y dónde sigue la oración. Lo que empieza
//    con `sudo`/`ssh` al principio de la línea o después de «: » se muestra para copiar; un «sudo» suelto en una oración no es un comando;
//  - y de eso, sólo lo que da lo mismo desde cualquier carpeta y corrido entero como root (`correSolo`, sudo-comando.ts). Lo demás, copiar;
//  - `ssh <host> '…'` va a la máquina del panel con ese host, nunca a la que se llama así en el panel. Si pueden ser dos, a ninguna;
//  - un comando con caracteres que no se ven no se corre ni se copia, y el de un texto cortado tampoco se corre;
//  - aprobar lleva el texto que la persona leyó: si el item cambió desde entonces, no corre;
//  - un guion de una carpeta temporal se copia, y de los demás se muestra lo que hay en el archivo (sudo-archivos.ts);
//  - una vez corrido o rechazado no vuelve a la lista: la respuesta queda en el item, que no se cierra.
import { correSolo, escaparInvisibles, porQueNoCorre, tieneInvisibles } from "./sudo-comando.ts";
import type { VistaArchivos } from "./sudo-archivos.ts";
import type { ResultadoAprobar, OrigenSudo } from "./sudo-pedidos.ts";

/** Por qué un comando del tablero se copia y no se corre desde acá. `suelto`: no está entre comillas invertidas. `dudosa`: puede ser más de una máquina. `temporal`: corre un archivo de una carpeta temporal. */
export type PorqueCopiar = "windows" | "mezcla" | "maquina" | "suelto" | "cortado" | "invisibles" | "dudosa" | "temporal";
export type EsperaTablero = {
  /** `<item>:<n>`: un item puede traer varios. */
  id: string;
  item: number;
  titulo: string;
  proyecto: string;
  /** Quién lo anotó en el tablero (pa, trama, a mano…). */
  origen: string;
  /** El campo «prueba»: qué tiene que pasar. */
  prueba: string;
  /** `prueba` no entró entera. */
  cortado?: true;
  comando: string;
  /** Dónde se puede correr. Con más de una, la elige la persona. Vacío: sólo copiar. */
  maquinas: string[];
  porque?: PorqueCopiar;
};
/**
 * `apagado`: el panel no está prendido y no hay nada que mostrar, en ninguna plataforma. `copiar`: Windows, sin otra máquina donde correr.
 * `frenado`: los minutos que faltan. `trabado`: sudo no aceptó la contraseña, y hasta destrabarlo no se prueba otra. `hosts`: a dónde va cada máquina del panel que no es ésta.
 */
export type ListaEspera<P = unknown> = { modo: "apagado" | "copiar" | "correr"; pedidos: P[]; tablero: EsperaTablero[]; frenado: number | null; trabado: boolean; hosts: Record<string, string> };

/** Las columnas que se miran: lo que está en `ideas` todavía no se decidió hacer. */
const COLUMNAS = ["espera-dueno", "bandeja", "sigue", "en-curso", "espera-externo"];
const MAX_COMANDO = 4000;
/** Lo que se muestra del campo «prueba». */
export const MAX_PRUEBA = 2000;

/**
 * Los comandos con sudo de un campo «prueba», en orden y sin repetir. `entero`: estaba entre comillas invertidas, así que se sabe dónde
 * empieza y dónde termina. En Windows, también los que piden una ventana de administrador.
 */
export function comandosDePrueba(prueba: string, win = false): { comando: string; entero: boolean }[] {
  const out: { comando: string; entero: boolean }[] = [];
  const sumar = (c: string, entero: boolean) => {
    const comando = c.trim();
    if (!comando || comando.length > MAX_COMANDO) return;
    const ya = out.find((x) => x.comando === comando);
    if (ya) ya.entero ||= entero;
    else out.push({ comando, entero });
  };
  const admin = win && /administra(dor|tor)|elevad/i.test(prueba);
  for (const linea of prueba.split(/\r?\n/)) {
    const entre = [...linea.matchAll(/`([^`]+)`/g)].map((m) => m[1]!).filter((c) => admin || /(^|[\s'"(;&|])sudo\s+\S/.test(c));
    if (entre.length) {
      for (const c of entre) sumar(c, true);
      continue;
    }
    const m = /(?:^|:)\s*(?:\$\s+)?((?:sudo|ssh)\s+\S.*)$/.exec(linea);
    if (!m || !/(^|[\s'"(;&|])sudo\s+\S/.test(m[1]!)) continue;
    // «sudo smartctl -a /dev/sda   (tiene que decir PASSED)»: la nota del final no es del comando.
    sumar(m[1]!.replace(/([^|&;(\s])\s+\([^()]*\s[^()]*\)\s*\.?$/, "$1"), false);
  }
  return out;
}

/** `ssh -t servidor 'sudo …'`: la máquina y lo que corre allá; `null` si no es así de simple. */
export function deSsh(comando: string): { host: string; comando: string } | null {
  const m = /^ssh\s+(?:-(?:t|tt|T)\s+)*([A-Za-z0-9][\w.@-]*)\s+(?:'([^']+)'|"([^"$`\\]+)"|([^'"|&;<>$`]+))$/.exec(comando);
  return m ? { host: m[1]!, comando: (m[2] ?? m[3] ?? m[4])!.trim() } : null;
}

type Maquinas = Record<string, { host?: string }>;
const hostsDe = (m: Maquinas): Record<string, string> => Object.fromEntries(Object.entries(m).flatMap(([n, x]) => (x.host ? [[n, x.host]] : [])));
/** Sin el usuario: `ana@servidor` y `servidor` pueden ser la misma. */
const pelado = (host: string) => host.replace(/^.*@/, "").toLowerCase();
const texto = (x: unknown, n: number) => (typeof x === "string" ? x.trim().slice(0, n) : "");

/** Los comandos con sudo de los items abiertos y sin contestar de la vista del tablero. */
export function esperaDelTablero(vista: unknown, o: { win: boolean; encendido: boolean; maquinas: Maquinas }): EsperaTablero[] {
  // Apagado, el panel no existe: tampoco en Windows.
  if (!o.encendido) return [];
  const columnas = (vista as { columnas?: Record<string, unknown> } | null)?.columnas ?? {};
  // En Windows no hay sudo de esta máquina.
  const aca = Object.keys(o.maquinas).filter((m) => o.maquinas[m]!.host || !o.win);
  const copiar = (comando: string, porque: PorqueCopiar) => ({ comando, maquinas: [], porque });
  const donde = (comando: string, entero: boolean, cortado: boolean): Pick<EsperaTablero, "comando" | "maquinas" | "porque"> => {
    if (tieneInvisibles(comando)) return copiar(comando, "invisibles");
    const remoto = deSsh(comando);
    if (o.win && !remoto) return copiar(comando.replace(/^sudo\s+(?!-)/, ""), "windows");
    if (cortado) return copiar(comando, "cortado");
    if (!entero) return copiar(comando, "suelto");
    if (porQueNoCorre(remoto?.comando ?? comando) === "temporal") return copiar(comando, "temporal");
    if (remoto) {
      // Por el host, que es lo que dice el comando: el nombre es sólo cómo se la llama en el panel, y otra puede tener ese host.
      const m = aca.filter((n) => o.maquinas[n]!.host && pelado(o.maquinas[n]!.host) === pelado(remoto.host));
      if (m.length > 1) return copiar(comando, "dudosa");
      if (!m.length || o.maquinas[m[0]!]!.host !== remoto.host) return copiar(comando, "maquina");
      return correSolo(remoto.comando) ? { comando: remoto.comando, maquinas: m } : copiar(comando, "mezcla");
    }
    if (!correSolo(comando)) return copiar(comando, "mezcla");
    return aca.length ? { comando, maquinas: aca } : copiar(comando, "maquina");
  };
  return COLUMNAS.flatMap((c) => (Array.isArray(columnas[c]) ? (columnas[c] as Record<string, unknown>[]) : [])).flatMap((i) => {
    if (!i || typeof i.id !== "number" || typeof i.prueba !== "string" || i.respuesta) return [];
    const item = i.id;
    const cortado = i.prueba.trim().length > MAX_PRUEBA;
    const comun = { item, titulo: texto(i.titulo_simple, 300) || texto(i.titulo, 300), proyecto: texto(i.proyecto, 80), origen: texto(i.origen, 80), prueba: texto(i.prueba, MAX_PRUEBA), ...(cortado ? { cortado } : {}) };
    return comandosDePrueba(i.prueba, o.win).map((c, n) => ({ id: `${item}:${n}`, ...comun, ...donde(c.comando, c.entero, cortado) }));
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
  trabado: () => Promise<boolean>;
  correr: (x: { id: string; origen: OrigenSudo; maquina: string; comando: string; clave: string; leido?: unknown }) => Promise<ResultadoAprobar>;
  /** Los guiones que corre un comando en esa máquina. */
  archivos: (maquina: string, comando: string) => Promise<VistaArchivos>;
  /** Deja la respuesta en el item (que sigue abierto). */
  contestar: (item: number, r: { anda: boolean; nota: string }) => Promise<unknown>;
  /** Cambió la lista. */
  avisar: () => void;
};

/** Lo que pasó con un comando del tablero cuando la persona dijo «no» o el pedido ya no es el que leyó. */
export type ResultadoTablero = ResultadoAprobar | { ok: true } | { error: "cambio" | "no pendiente" | "en curso" | "no se corre desde acá" };

export function crearSudoEspera<P>(d: DepEspera<P>) {
  const enCurso = new Set<string>();
  /** Lo resuelto en cada item (comando y máquina → cómo terminó): no vuelve a la lista aunque el item no se haya podido contestar. */
  const resueltos = new Map<number, Map<string, { bien: boolean; nota: string }>>();
  const llave = (e: EsperaTablero) => JSON.stringify([e.comando, e.maquinas]);
  const resuelto = (e: EsperaTablero) => resueltos.get(e.item)?.has(llave(e)) === true;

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
    resueltos.set(e.item, suyos.set(llave(e), { bien: r.bien, nota: `${r.nota}: ${escaparInvisibles(e.comando)}` }));
    d.avisar();
    const quedan = (await todos()).some((x) => x.item === e.item && !resuelto(x));
    if (quedan) return;
    // Con la respuesta en el item ya no hace falta recordarlo: si la persona la borra, el comando vuelve a la lista.
    await d.contestar(e.item, { anda: [...suyos.values()].every((x) => x.bien), nota: [...suyos.values()].map((x) => x.nota).join(" · ") }).then(() => resueltos.delete(e.item), () => {});
  };

  return {
    async lista(): Promise<ListaEspera<P>> {
      if (!d.encendido()) return { modo: "apagado", pedidos: [], tablero: [], frenado: null, trabado: false, hosts: {} };
      const hosts = hostsDe(d.maquinas());
      const modo = d.win && !Object.keys(hosts).length ? "copiar" : "correr";
      return { modo, pedidos: d.pedidos(), tablero: (await todos()).filter((e) => !resuelto(e)), frenado: await d.frenado().catch(() => null), trabado: await d.trabado().catch(() => false), hosts };
    },
    /** Los guiones que corre un comando del tablero; `null` si ya no está o no se corre ahí. */
    async archivos(id: string, leido: string, maquina: string): Promise<VistaArchivos | null> {
      const e = await buscar(id, leido);
      return "error" in e || !e.maquinas.includes(maquina) ? null : d.archivos(maquina, e.comando);
    },
    /** Corre un comando del tablero. `leido`: el que la persona tuvo a la vista, que es el único que corre; `visto`: a dónde iba y sus guiones. */
    async aprobar(id: string, leido: string, maquina: string, clave: string, visto?: unknown): Promise<ResultadoTablero> {
      const e = await buscar(id, leido);
      if ("error" in e) return e;
      if (!e.maquinas.includes(maquina)) return { error: "no se corre desde acá" };
      // Entre leer el tablero y acá pudo entrar otra aprobación: se mira de nuevo, sin esperar nada en el medio.
      if (enCurso.has(id) || resuelto(e)) return { error: "en curso" };
      enCurso.add(id);
      try {
        // Sin comprobar: el item lo pudo escribir cualquiera.
        const r = await d.correr({ id: `tablero-${id}`, origen: { comprobado: false, nombre: `tablero #${e.item}`, proyecto: e.proyecto }, maquina, comando: e.comando, clave, leido: visto });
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
