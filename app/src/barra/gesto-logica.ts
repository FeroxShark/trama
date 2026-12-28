// Qué gesto hace el logo de un chat en la lista y qué frase lo acompaña (`LogoChat.tsx`). Sin React ni DOM: `tests/gesto-chat.test.ts`.
// Sólo datos reales: lo que dice el motor que está haciendo (`hace`) y cuántos ayudantes tiene en marcha. Sin eso, el logo queda quieto y la fila
// dice lo de siempre. Las frases y los íconos salen de las mismas funciones que la escena de adentro del chat, así dicen lo mismo.
import type { HaceLider } from "../datos/contrato.ts";
import { dichoDe, iconoDe } from "../hilo/actividad-logica.ts";
import { dichoDeAccion, queHaceComando } from "../hilo/comando-logica.ts";
import { MINIMO_MS } from "../hilo/logo-trabaja-logica.ts";
import { entradaDe } from "../hilo/trabajando.ts";
import type { Dicho } from "../hilo/trabajando-tipos.ts";
import type { EstadoCaliente } from "./calientes-logica.ts";

export type Gesto = "quieto" | "piensa" | "lee" | "escribe" | "corre" | "busca" | "reparte";
/** Lo que se lee al lado: un dicho (el mismo de la escena) o una frase propia de la lista. */
export type Frase = Dicho | { clave: "lch.pensando" | "lch.respondiendo" | "lch.ayudante1" | "lch.ayudantesN" | "hace.compactando"; n?: number };
export type GestoChat = { gesto: Gesto; frase: Frase | null; porSaber?: true };

const QUIETO: GestoChat = { gesto: "quieto", frase: null };
const IMAGEN = /\.(?:png|jpe?g|gif|webp|bmp|avif|heic)$/i;

const reparte = (ayudantes: number, sino: Frase | null): GestoChat => ({
  gesto: "reparte",
  frase: ayudantes === 1 ? { clave: "lch.ayudante1" } : ayudantes > 1 ? { clave: "lch.ayudantesN", n: ayudantes } : sino,
});

export function gestoDe(x: { estado: EstadoCaliente; hace: HaceLider | null; compactando: boolean; ayudantes: number }): GestoChat {
  // Terminó, falló, te espera, sigue solo o está tibio: quieto, con su ícono y su palabra de siempre.
  if (x.estado !== "corre") return QUIETO;
  if (x.compactando) return { gesto: "piensa", frase: { clave: "hace.compactando" } };
  const h = x.hace;
  if (!h) return x.ayudantes > 0 ? reparte(x.ayudantes, null) : QUIETO;
  if (h.que === "compactando") return { gesto: "piensa", frase: { clave: "hace.compactando" } };
  if (h.que === "escribiendo") return { gesto: "escribe", frase: { clave: "lch.respondiendo" } };
  if (h.que !== "herramienta") return { gesto: "piensa", frase: { clave: "lch.pensando" } };
  const dicho = () => dichoDe(h.nombre, entradaDe(h, undefined));
  const icono = iconoDe(h);
  if ((h.nombre === "Bash" || h.nombre === "PowerShell") && icono !== "esperar") {
    const r = queHaceComando(h.detalle ?? "");
    const f = dichoDeAccion(r, dicho());
    if (r.que === "delega") return reparte(x.ayudantes, f);
    if (r.que === "escribe") return { gesto: "escribe", frase: f };
    if (r.que === "lee") return { gesto: "lee", frase: f };
    if (r.que === "busca") return { gesto: "busca", frase: f };
    // Mientras el modelo escribe el comando sólo llega el nombre: la retención no le cambia una lectura o escritura por esto.
    return { gesto: "corre", frase: f, ...(h.detalle ? {} : { porSaber: true as const }) };
  }
  switch (icono) {
    case "editar":
    case "escribir":
      return { gesto: "escribe", frase: dicho() };
    case "leer": {
      const d = dicho();
      return { gesto: "lee", frase: h.detalle && IMAGEN.test(h.detalle) && "c" in d && d.v ? { c: "mirar", v: d.v } : d };
    }
    case "buscar":
      return { gesto: "busca", frase: dicho() };
    case "web":
      return { gesto: h.nombre === "WebFetch" ? "lee" : "busca", frase: dicho() };
    case "delegar":
      return reparte(x.ayudantes, dicho());
    case "esperar":
      return /--esperar/.test(h.detalle ?? "") ? reparte(x.ayudantes, { c: "workers" }) : { gesto: "corre", frase: dicho() };
    case "permiso":
      return { gesto: "piensa", frase: { clave: "lch.pensando" } };
    default:
      return { gesto: "corre", frase: dicho() };
  }
}

/** Retención mínima de un gesto en la lista de chats: igual que la escena (`MINIMO_MS`), nunca arma fila ni retiene al dejar de correr. */
export type RetencionGesto = { visible: GestoChat; entro: number; pendiente: GestoChat | null };

export const retencionInicial = (g: GestoChat, ahora: number): RetencionGesto => ({ visible: g, entro: ahora, pendiente: null });

export function recibirGesto(r: RetencionGesto, g: GestoChat, ahora: number, sinRetener = false): RetencionGesto {
  if (g.porSaber && (r.visible.gesto === "lee" || r.visible.gesto === "busca" || r.visible.gesto === "escribe")) return r;
  if (g.gesto === r.visible.gesto) return g === r.visible && !r.pendiente ? r : { ...r, visible: g, pendiente: null };
  // Dejar de correr (`quieto`), arrancar desde quieto o con movimiento reducido: entra al instante.
  if (sinRetener || g.gesto === "quieto" || r.visible.gesto === "quieto" || ahora - r.entro >= MINIMO_MS) return { visible: g, entro: ahora, pendiente: null };
  return { ...r, pendiente: g };
}

export const faltaGesto = (r: RetencionGesto, ahora: number): number | null => (r.pendiente ? Math.max(0, MINIMO_MS - (ahora - r.entro)) : null);

export const avanzarGesto = (r: RetencionGesto, ahora: number): RetencionGesto =>
  r.pendiente && ahora - r.entro >= MINIMO_MS ? { visible: r.pendiente, entro: ahora, pendiente: null } : r;
