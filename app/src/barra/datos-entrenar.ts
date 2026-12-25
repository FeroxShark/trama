// Quién puede usar los chats para entrenar, sin React: el aviso de abajo de «Tus suscripciones» y los renglones de su detalle. Lo que se sabe de cada
// proveedor sale de datos/proveedores.ts; lo que marcó la persona, de preferencias.json (`datosApagado`: proveedor → día AAAA-MM-DD).
// Trama no puede ver ese ajuste: ningún texto dice «apagado» ni «comprobado» a secas, sino que lo dijo la persona.
// Puro: lo prueba `tests/datos-entrenar.test.ts`.
import { entradaDe, marcaDe } from "../datos/proveedores.ts";
import { locale, t } from "../i18n/index.ts";
import { fechaCorta } from "../tiempo.ts";

export type Apagados = Readonly<Record<string, string>>;
export type EstadoDatos = "prendido" | "nosabe" | "modelos" | "vos";
export type FilaDatos = { id: string; nombre: string; estado: EstadoDatos; texto: string };
/** `pide`: alguno viene prendido y no está marcado; `nosabe`: quedan sólo los que no se sabe; `listo`: no queda nada por marcar (renglón chico y gris). */
export type AvisoDatos = { tono: "pide" | "nosabe" | "listo"; texto: string; detalle: string | null };

const ORDEN = ["prendido", "nosabe", "modelos"] as const;

/** Un renglón por proveedor conectado del que hay algo dicho: primero los que vienen prendidos. Marcar uno no lo cambia de lugar. */
export function filasDatos(conectados: readonly { proveedor: string; nombre: string }[], apagados: Apagados): FilaDatos[] {
  return ORDEN.flatMap((entrena) =>
    conectados.flatMap(({ proveedor: id, nombre }): FilaDatos[] => {
      if (entradaDe(id).datos?.entrena !== entrena) return [];
      const dia = entrena === "modelos" ? undefined : apagados[id];
      if (dia) return [{ id, nombre, estado: "vos", texto: t("susc.e.vos", { dia: fechaCorta(dia) }) }];
      return [{ id, nombre, estado: entrena, texto: t(entrena === "prendido" ? "susc.e.prendido" : entrena === "nosabe" ? "susc.e.nosabe" : "susc.e.modelos") }];
    }),
  );
}

const juntar = (filas: readonly FilaDatos[]) => new Intl.ListFormat(locale(), { type: "conjunction" }).format(filas.map((f) => marcaDe(f.id, f.nombre)));

/** `null`: ningún conectado del que haya algo que decir. */
export function avisoDatos(filas: readonly FilaDatos[]): AvisoDatos | null {
  if (!filas.length) return null;
  const de = (e: EstadoDatos) => filas.filter((f) => f.estado === e);
  const [prendidos, dudosos, modelos, vos] = [de("prendido"), de("nosabe"), de("modelos"), de("vos")];
  const deModelos = modelos.length ? t("susc.a.modelos", { quien: juntar(modelos) }) : null;
  const detalle = (...x: (string | null)[]) => x.filter(Boolean).join(" ") || null;
  if (prendidos.length)
    return {
      tono: "pide",
      texto: t(prendidos.length > 1 ? "susc.a.prendidos" : "susc.a.prendido", { quien: juntar(prendidos) }),
      detalle: detalle(dudosos.length ? t("susc.a.deNoSabe", { quien: juntar(dudosos) }) : null, deModelos),
    };
  if (dudosos.length) return { tono: "nosabe", texto: t(dudosos.length > 1 ? "susc.a.nosabeN" : "susc.a.nosabe1", { quien: juntar(dudosos) }), detalle: deModelos };
  return vos.length ? { tono: "listo", texto: t("susc.a.listo", { quien: juntar(vos) }), detalle: deModelos } : { tono: "listo", texto: deModelos!, detalle: null };
}
