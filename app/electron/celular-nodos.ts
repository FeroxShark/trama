// La identidad fija de cada equipo del celular (`Node.StableID` de Tailscale). `remoto.json` los anota por nombre, y un nombre lo
// puede heredar otro equipo: la primera vez que uno permitido entra se guarda su identidad en `$HILOS_STATE/celular-nodos.json`
// (`{ version: 1, equipos: { "<nombre>": { nodo, otro? } } }`) y desde entonces se le exige. `otro` es la identidad que llegó con
// ese nombre y no entró: Ajustes > Celular lo dice y con un toque la permite. Falla abierto a propósito (sin identidad, sin archivo
// o con el archivo roto vale lo de `remoto.json`): el dueño no puede quedar afuera por esto. Sin `electron`.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { silencio } from "./log.js";
import { ESTADO } from "./pa.js";

export const ARCHIVO_NODOS = path.join(ESTADO, "celular-nodos.json");

type Equipo = { nodo: string; otro?: string };

/** Todo sincrónico: dos pedidos a la vez no pueden anotar identidades distintas para el mismo nombre. */
export function crearNodos(archivo = ARCHIVO_NODOS) {
  /** `null`: no se pudo leer (no es que falte): ni se exige ni se pisa. */
  function leer(): Map<string, Equipo> | null {
    let texto: string;
    try {
      texto = readFileSync(archivo, "utf8");
    } catch (e) {
      return (e as NodeJS.ErrnoException).code === "ENOENT" ? new Map() : null;
    }
    const m = new Map<string, Equipo>();
    try {
      const j = JSON.parse(texto) as { version?: unknown; equipos?: Record<string, { nodo?: unknown; otro?: unknown } | null> };
      if (j?.version === 1)
        for (const [nombre, e] of Object.entries(j.equipos ?? {}))
          if (typeof e?.nodo === "string") m.set(nombre, { nodo: e.nodo, ...(typeof e.otro === "string" ? { otro: e.otro } : {}) });
    } catch {
      // Roto: se vuelve a anotar desde cero.
    }
    return m;
  }

  function guardar(m: Map<string, Equipo>): void {
    try {
      mkdirSync(path.dirname(archivo), { recursive: true });
      const tmp = `${archivo}.${process.pid}.tmp`;
      writeFileSync(tmp, JSON.stringify({ version: 1, equipos: Object.fromEntries(m) }, null, 2) + "\n");
      renameSync(tmp, archivo);
    } catch (e) {
      silencio("celular-nodos")(e);
    }
  }

  return {
    /** ¿Ese equipo, ya permitido por nombre, es el mismo de siempre? La primera vez lo anota. */
    admite(nombre: string, nodo: string | undefined): boolean {
      const m = nodo ? leer() : null;
      if (!nodo || !m) return true;
      const e = m.get(nombre);
      if (!e || e.nodo === nodo) {
        if (!e || e.otro) guardar(m.set(nombre, { nodo }));
        return true;
      }
      if (e.otro !== nodo) guardar(m.set(nombre, { nodo: e.nodo, otro: nodo }));
      return false;
    },
    /** Los nombres con los que llegó un equipo de otra identidad y no entró. */
    cambiados(): string[] {
      return [...(leer() ?? [])].filter(([, e]) => e.otro).map(([nombre]) => nombre);
    },
    /** El toque de Ajustes: desde ahora ese nombre es el equipo que no había entrado. */
    permitir(nombre: string): void {
      const m = leer();
      const otro = m?.get(nombre)?.otro;
      if (m && otro) guardar(m.set(nombre, { nodo: otro }));
    },
    /** Deja sólo los de `conservar`: quitar un equipo y volver a agregarlo empieza de cero. */
    olvidar(conservar: readonly string[]): void {
      const m = leer();
      if (!m) return;
      const ok = new Set(conservar.map((c) => c.toLowerCase()));
      const fuera = [...m.keys()].filter((k) => !ok.has(k));
      for (const k of fuera) m.delete(k);
      if (fuera.length) guardar(m);
    },
  };
}

/** El de esta corrida (el de remoto-armar.ts y el de Ajustes). */
export const nodosCelular = crearNodos();
