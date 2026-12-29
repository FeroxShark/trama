// El mapa de flujo del chat abierto: si se ve, y el botón. Guarda sólo lo que eligió la persona, nunca lo que se corrió solo.
import { useCallback, useEffect, useState } from "react";
import { GUARDAR_MS, seVe } from "./flujo-lugar";
import { cuentaParaGuardar, leerLugar, lugarInicial, mirar, tocar, vencer, type LugarMapa } from "./flujo-lugar-estado";

const CLAVE_LUGAR = "hilos:flujo:lugar";

/** Dónde quiere la persona el mapa. Vale para todos los chats y queda guardado. */
export function useLugarMapa(): [LugarMapa, (l: LugarMapa) => void] {
  const [lugar, setLugar] = useState(() => {
    try {
      return leerLugar(localStorage.getItem(CLAVE_LUGAR));
    } catch {
      return leerLugar(null);
    }
  });
  const elegir = useCallback((l: LugarMapa) => {
    setLugar(l);
    try {
      localStorage.setItem(CLAVE_LUGAR, l);
    } catch {
      // Sin almacenamiento vale hasta cerrar.
    }
  }, []);
  return [lugar, elegir];
}

export function useLugarFlujo({ chat, hay, enUso, abiertoAntes, alElegir }: {
  /** El chat abierto: en otro se empieza de nuevo. */
  chat: string | null;
  /** Hay alguien trabajando en ese chat. */
  hay: boolean;
  /** Lo está usando: un detalle abierto o el mapa agrandado. */
  enUso: boolean;
  abiertoAntes: () => boolean;
  alElegir: (abierto: boolean) => void;
}) {
  const [estado, setEstado] = useState(() => lugarInicial(abiertoAntes(), chat, hay));
  // En el mismo render: al cambiar de chat no se llega a pintar el mapa del anterior.
  const lugar = mirar(estado, chat, hay);
  if (lugar !== estado) setEstado(lugar);

  const cuenta = cuentaParaGuardar(lugar, enUso);
  useEffect(() => {
    if (!cuenta) return;
    const id = setTimeout(() => setEstado(vencer), GUARDAR_MS);
    return () => clearTimeout(id);
  }, [cuenta]);

  const alternar = useCallback(() => {
    const sigue = tocar(lugar);
    setEstado(sigue);
    alElegir(sigue.abierto);
  }, [lugar, alElegir]);

  return { ve: seVe(lugar), guardado: lugar.abierto && lugar.guardado, alternar };
}
