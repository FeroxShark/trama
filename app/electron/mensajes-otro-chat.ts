// Lo que otro chat le manda a un chat del celular (Claude Code Remote Control, por la herramienta ReadNotifications).
// De la notificación sale sólo lo que escribió (el último <note>) y las citas del dueño; el id de la otra sesión nunca.
// Sin <note> no hay tarjeta: se ve como antes. Función pura: sin imports de Node (la ventana también la puede usar).

const NOTA = /<note>([\s\S]*?)<\/note>/g;
const CITA = /<cited\b([^>]*)>([\s\S]*?)<\/cited>/g;
const OTRA_SESION = /<cross-session-message\b[^>]*>([\s\S]*?)<\/cross-session-message>/;

const sangria = (l: string) => /^[ \t]*/.exec(l)?.[0].length ?? 0;

/** Quita la sangría común de las líneas y los bordes: el texto tal como lo escribió el otro chat. */
export function sinSangria(s: string): string {
  const lineas = s.split("\n");
  const con = lineas.filter((l) => l.trim() !== "");
  const base = con.length ? Math.min(...con.map(sangria)) : 0;
  return lineas.map((l) => l.slice(Math.min(base, sangria(l)))).join("\n").trim();
}

/** `{ nota, citas }` de un `content` de notificación, o `null` si no trae un `<note>` con texto. */
export function notaDeOtroChat(content: string): { nota: string; citas: string[] } | null {
  const ult = [...content.matchAll(NOTA)].at(-1);
  const nota = ult ? sinSangria(ult[1] ?? "") : "";
  if (!nota) return null;
  const citas = [...content.matchAll(CITA)]
    .filter((c) => /\bauthor="user"/.test(c[1] ?? ""))
    .map((c) => sinSangria(c[2] ?? ""))
    .filter((c) => c !== "");
  return { nota, citas };
}

/** Lo que se ve de una nota: las citas del dueño entre comillas y después la nota. */
export const textoDeNota = (x: { nota: string; citas: string[] }): string => [...x.citas.map((c) => `«${c.replace(/^«|»$/g, "")}»`), x.nota].join("\n\n");

/** Un mensaje de otra sesión (`<cross-session-message>`) como se ve: sólo lo de adentro, sin el párrafo técnico. Sin la etiqueta, el texto como vino. */
export function textoDeOtraSesion(texto: string): string {
  const m = OTRA_SESION.exec(texto);
  return (m ? sinSangria(m[1] ?? "") : "") || texto;
}
