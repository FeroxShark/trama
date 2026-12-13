// Menú «/» y parseo de comandos propios de Privado (/compact, /clear, /plan y las skills del init de claude). Puro.
import type { Comando } from "../../electron/lider-arma.ts";

export type ClaveComandoPrivado =
  | "privado.comando.compact"
  | "privado.comando.clear"
  | "privado.comando.plan";

export type SugerenciaPrivada = {
  nombre: string;
  args: string | null;
  clave: ClaveComandoPrivado | null;
  descripcion: string | null;
};

export type MenuPrivado = {
  filas: SugerenciaPrivada[];
  ini: number;
  fin: number;
};

export type AccionPrivada =
  | { tipo: "texto" }
  | { tipo: "plan"; resto: string }
  | { tipo: "limpiar" };

const PROPIOS_CLAUDE: readonly { nombre: string; clave: ClaveComandoPrivado }[] = [
  { nombre: "compact", clave: "privado.comando.compact" },
  { nombre: "clear", clave: "privado.comando.clear" },
  { nombre: "plan", clave: "privado.comando.plan" },
];

const PROPIOS_DSH: readonly { nombre: string; clave: ClaveComandoPrivado }[] = [
  { nombre: "clear", clave: "privado.comando.clear" },
];

const NOMBRES_PROPIOS = new Set(["compact", "clear", "plan"]);

/** Comandos de Claude Code que abren pantallas interactivas de terminal y no aplican en `-p`. */
const SOLO_TERMINAL = new Set([
  "config", "settings", "doctor", "login", "logout", "status", "permissions", "allowed-tools",
  "agents", "hooks", "ide", "terminal-setup", "resume", "continue", "theme", "vim", "help",
  "memory", "statusline", "keybindings", "install-github-app", "model", "effort", "output-style", "mcp",
]);

/** Filtra los comandos propios y las skills informadas por el `init` de claude según el texto `/…`. */
export function sugerenciasPrivado(
  texto: string,
  skills: readonly Comando[],
  conModos: boolean,
): SugerenciaPrivada[] {
  const m = /^\/(\S*)$/.exec(texto);
  if (!m) return [];
  const q = m[1].toLowerCase();
  const base = conModos ? PROPIOS_CLAUDE : PROPIOS_DSH;
  const todos: SugerenciaPrivada[] = base.map((p) => ({
    nombre: p.nombre,
    args: null,
    clave: p.clave,
    descripcion: null,
  }));
  if (conModos) {
    const vistos = new Set<string>(NOMBRES_PROPIOS);
    for (const s of skills) {
      const nombre = s.nombre.trim();
      const clave = nombre.toLowerCase();
      if (!nombre || /\s/.test(nombre) || vistos.has(clave) || SOLO_TERMINAL.has(clave)) continue;
      vistos.add(clave);
      todos.push({ nombre, args: s.args || null, clave: null, descripcion: s.descripcion || null });
    }
  }
  const normal = (x: SugerenciaPrivada) => x.nombre.toLowerCase();
  return [
    ...todos.filter((x) => normal(x).startsWith(q)),
    ...todos.filter((x) => !normal(x).startsWith(q) && normal(x).includes(q)),
  ];
}

/**
 * Abre el menú cuando el cursor está sobre un token `/xxx` al inicio o tras un espacio/salto de línea
 * (nunca dentro de una palabra ni en una ruta con otra `/`).
 */
export function menuEnPrivado(
  texto: string,
  caret: number,
  skills: readonly Comando[],
  conModos: boolean,
): MenuPrivado | null {
  const pos = Math.max(0, Math.min(caret, texto.length));
  const antes = texto.slice(0, pos);
  const m = /(?:^|\s)(\/[^\s/]*)$/.exec(antes);
  if (!m) return null;
  const filas = sugerenciasPrivado(m[1], skills, conModos);
  if (!filas.length) return null;
  const resto = /^[^\s/]*/.exec(texto.slice(pos))?.[0].length ?? 0;
  return { filas, ini: pos - m[1].length, fin: pos + resto };
}

/** Texto que se inserta al elegir una opción del menú. */
export function completarComando(item: SugerenciaPrivada): string {
  return `/${item.nombre}${item.args ? " " : ""}`;
}

/** Reemplaza el tramo del menú por la opción elegida y devuelve la nueva posición del cursor. */
export function reemplazarComando(
  texto: string,
  menu: MenuPrivado,
  item: SugerenciaPrivada,
): { texto: string; caret: number } {
  const insercion = completarComando(item);
  const fin = menu.fin + (insercion.endsWith(" ") && /^[ \t]/.test(texto.slice(menu.fin)) ? 1 : 0);
  return {
    texto: texto.slice(0, menu.ini) + insercion + texto.slice(fin),
    caret: menu.ini + insercion.length,
  };
}

/** Si Tab todavía tiene algo que completar; si no, pasa de largo y el foco sale de la caja. */
export const tabCompleta = (texto: string, menu: MenuPrivado, item: SugerenciaPrivada): boolean =>
  reemplazarComando(texto, menu, item).texto !== texto;

/** Si elegir la fila con Enter al inicio la ejecuta directamente (no requiere argumentos). */
export const ejecutaDirecto = (item: SugerenciaPrivada): boolean => !item.args;

/** Desplaza la selección del menú con las flechas, Home o End. */
export function moverSeleccion(sel: number, total: number, tecla: string): number | null {
  if (total <= 0) return null;
  if (tecla === "ArrowDown") return (sel + 1) % total;
  if (tecla === "ArrowUp") return (sel - 1 + total) % total;
  if (tecla === "Home") return 0;
  if (tecla === "End") return total - 1;
  return null;
}

/** Decide si el texto enviado lo resuelve Privado (`/plan`, `/clear`) o va al modelo (`/compact`, skills, texto). */
export function parsearComandoPrivado(texto: string, conModos: boolean): AccionPrivada {
  const m = /^\/(\S+)(?:\s+([\s\S]*))?$/.exec(texto.trim());
  if (!m) return { tipo: "texto" };
  const nombre = m[1].toLowerCase();
  const resto = (m[2] ?? "").trim();
  if (nombre === "clear" && !resto) return { tipo: "limpiar" };
  if (nombre === "plan" && conModos) return { tipo: "plan", resto };
  return { tipo: "texto" };
}
