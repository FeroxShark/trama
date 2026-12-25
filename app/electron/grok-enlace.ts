// ¿Ese enlace es una página oficial de xAI? La misma regla en el main (que lo saca de lo que imprime `grok login`) y en la ventana (que lo abre).
// Los dominios son los de las guías del programa (`auth.x.ai`, `docs.x.ai`, `grok.com`): https, sin usuario ni puerto. Puro, sin Node.
export function enlaceOficialGrok(x: unknown): string | null {
  if (typeof x !== "string") return null;
  try {
    const u = new URL(x);
    if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
    return ["x.ai", "grok.com"].some((d) => u.hostname === d || u.hostname.endsWith(`.${d}`)) ? u.href : null;
  } catch {
    return null;
  }
}
