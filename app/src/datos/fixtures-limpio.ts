// Captura `lider-limpio`: «Seguir en un chat limpio». Sin variante, la oferta en un chat que ya compactó nueve veces; `nuevo`, el chat que se
// abrió (el mensaje lo arma el mismo `textoLimpio` del main); `viejo`, el de antes con su enlace. Todo inventado.
import { textoLimpio } from "../../electron/chat-limpio";
import type { Mensaje, RespuestaLideres } from "./contrato";
import { charlaLider } from "./fixtures";

const NOMBRE = "Catálogo de la tienda";
const VIEJO = `${NOMBRE} (anterior)`;

/** El líder abierto (el primero vivo de la app) y otro hacen de los dos chats. */
export function conLimpio(r: RespuestaLideres, variante: string | null): RespuestaLideres {
  const app = r.lideres.filter((l) => l.origen === "app");
  const abierto = app.find((l) => l.vivo) ?? app[0];
  const otro = r.lideres.find((l) => l.id !== abierto?.id && !l.caido);
  if (!abierto || !otro) return r;
  const viejo = variante === "nuevo" ? otro : abierto;
  const nuevo = variante === "nuevo" ? abierto : variante === "viejo" ? otro : null;
  return {
    ...r,
    lideres: r.lideres.map((l) =>
      l.id === nuevo?.id ? { ...l, nombre: NOMBRE } : l.id === viejo.id && nuevo ? { ...l, nombre: VIEJO, sigueEn: { sid: nuevo.id, ts: 1 } } : l.id === abierto.id ? { ...l, nombre: NOMBRE } : l,
    ),
  };
}

export function charlaLimpio(sid: string, variante: string | null): Mensaje[] {
  const c = charlaLider(sid);
  if (variante !== "nuevo" || !c[0]) return c;
  const texto = textoLimpio({
    sid: "11111111-1111-4111-8111-111111111111",
    titulo: VIEJO,
    dueno: "Ana",
    datos: {
      objetivo: "Armar el catálogo de la tienda con filtros por talle y color",
      pedidos: ["Que los filtros queden en la dirección, así se pueden compartir", "El precio con descuento va primero"],
      decisiones: ["Los filtros se guardan en la dirección y no en el navegador"],
      archivos: ["src/catalogo/Filtros.tsx", "src/catalogo/precio.ts"],
      verificaciones: [],
      commits: 0,
      hechos: [],
      pendientes: ["Probar el pago con una tarjeta vencida", "Achicar las fotos de más de 1 MB"],
      estado: "El catálogo filtra por talle y color. Falta el orden por precio y la prueba del pago.",
      ultimaAccion: "",
      sigue: [],
      planes: [],
      preguntas: ["¿Mostramos lo que no tiene stock? → Sí, apagado y al final"],
    },
    bitacora: null,
    nota: null,
    workers: [
      { id: "20261222-101500-4821", proyecto: "tienda", titulo: "Ordenar el catálogo por precio", estado: "trabajando" },
      { id: "20261222-102200-5310", proyecto: "tienda", titulo: "Fotos más livianas", estado: "trabajando" },
      { id: "20261222-095000-3977", proyecto: "tienda", titulo: "Filtros por color", estado: "listo" },
    ],
    preguntas: ["¿El envío gratis arranca en 30 mil o en 50 mil?"],
  });
  const ultimo = c.findLast((m) => m.rol === "assistant");
  return [
    { ...c[0], i: 0, rol: "user", texto, imagenes: undefined },
    ...(ultimo ? [{ ...ultimo, i: 1, texto: "Retomo el catálogo de la tienda: ya filtra por talle y color. Falta el orden por precio, que está en marcha, y probar el pago.", herramientas: [], det: [] }] : []),
  ] as Mensaje[];
}
