// La conexión con la PC vista desde el celular (o la ventana que es cliente del motor), una sola para quien la muestre: el cartel de arriba
// (Conexion.tsx) y la píldora de la lista (barra/PildoraCelular.tsx). `ultimo`: cuándo se cortó, que es hasta cuándo llegó algo.
import { useSyncExternalStore } from "react";
import { MODO } from "./modo";
import { main } from "./puente";

export type ConexionPc = { estado: "bien" | "caida" | "vieja"; ultimo: number | null };

let actual: ConexionPc =
  MODO.captura === "lista-celular" && MODO.variante?.includes("sin-conexion") ? { estado: "caida", ultimo: Date.now() - 180_000 } : MODO.captura === "conexion" ? { estado: MODO.variante === "vieja" ? "vieja" : "caida", ultimo: Date.now() - 180_000 } : { estado: "bien", ultimo: null };
let armado = false;
const oyentes = new Set<() => void>();

function oir(fn: () => void) {
  if (!armado) {
    armado = true;
    main?.conexion?.alCambiar((ok) => {
      const estado = ok === false ? "caida" : ok === "vieja" ? "vieja" : "bien";
      if (estado === actual.estado) return;
      actual = { estado, ultimo: estado === "bien" ? null : (actual.ultimo ?? Date.now()) };
      oyentes.forEach((f) => f());
    });
  }
  oyentes.add(fn);
  return () => void oyentes.delete(fn);
}

export const useConexionPc = () => useSyncExternalStore(oir, () => actual);

/** Probar ya, sin esperar al próximo intento: el puente reconecta en el acto cuando la pestaña vuelve a la vista (electron/remoto-cliente.ts). */
export const reintentarConexion = () => void document.dispatchEvent(new Event("visibilitychange"));
