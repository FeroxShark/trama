// Qué gesto hace el logo de un chat en la lista y qué frase lo acompaña (`LogoChat.tsx`). Sin React ni DOM: `tests/gesto-chat.test.ts`.
// Sólo datos reales: lo que dice el motor que está haciendo (`hace`) y cuántos ayudantes tiene en marcha. Sin eso, el logo queda quieto y la fila
// dice lo de siempre. Las frases y los íconos salen de las mismas funciones que la escena de adentro del chat, así dicen lo mismo.
import type { HaceLider } from "../datos/contrato.ts";
import { dichoDe, iconoDe } from "../hilo/actividad-logica.ts";
import { entradaDe } from "../hilo/trabajando.ts";
import type { Dicho } from "../hilo/trabajando-tipos.ts";
import type { EstadoCaliente } from "./calientes-logica.ts";

export type Gesto = "quieto" | "piensa" | "lee" | "escribe" | "corre" | "busca" | "reparte";
/** Lo que se lee al lado: un dicho (el mismo de la escena) o una frase propia de la lista. */
export type Frase = Dicho | { clave: "lch.pensando" | "lch.respondiendo" | "lch.ayudante1" | "lch.ayudantesN" | "hace.compactando"; n?: number };
export type GestoChat = { gesto: Gesto; frase: Frase | null };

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
  switch (iconoDe(h)) {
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
