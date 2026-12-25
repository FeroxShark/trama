// El nombre de un proyecto y su slug, en un solo lugar y sin imports (lo usan la app, `pa`, `tablero`, `workers` y el MCP).
// El slug nombra ramas (`pa/<slug>/…`), worktrees y carpetas de estado que YA existen: lo que hoy da un slug válido no puede cambiar.

/**
 * `slug_de` sobre el nombre de la carpeta: lo raro a `-`, en minúscula. Nunca empieza con `-` (`Índice` daba `-ndice`, que parece una
 * opción) ni con `.` (`.dotfiles`: git no acepta la rama `pa/.dotfiles/…`): ahí lleva una `p` adelante. No se le saca lo del principio
 * para no juntar `.config` con `config`. El bash congelado no lo hace.
 */
export function slugDeNombre(nombre: string): string {
  const s = nombre.replace(/[^A-Za-z0-9._-]/g, "-").toLowerCase();
  return /^[-.]/.test(s) ? `p${s}` : s;
}

/**
 * Un nombre de proyecto que llega de afuera (slug o nombre del registry): letras y números de cualquier idioma, con espacios por dentro,
 * hasta 100. Nunca `/`, comillas, saltos, `.` ni `..` a secas, ni un `-` al principio (sería una opción de `pa`).
 */
export const NOMBRE_PROYECTO = /^(?!\.{1,2}$)[\p{L}\p{N}._](?:[\p{L}\p{M}\p{N}._ -]{0,98}[\p{L}\p{M}\p{N}._-])?$/u;
