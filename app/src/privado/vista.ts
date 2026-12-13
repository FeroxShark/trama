import type { Pantalla, Res } from "./tipos.ts";

export type SeleccionDoc = {
  isCollapsed: boolean;
  toString(): string;
};

export type DocVista = {
  readonly hidden: boolean;
  readonly activeElement?: unknown;
  getSelection?(): SeleccionDoc | null;
  addEventListener(tipo: "visibilitychange" | "selectionchange", fn: () => void): void;
  removeEventListener(tipo: "visibilitychange" | "selectionchange", fn: () => void): void;
};

export type EstadoVista =
  | { lista: false; pantalla: null; error: string | null }
  | { lista: true; pantalla: Pantalla | null; error: null };

export const VISTA_PENDIENTE: EstadoVista = { lista: false, pantalla: null, error: null };

/** Indica si hay texto seleccionado en el documento o dentro de un campo activo. */
export function haySeleccion(doc: DocVista): boolean {
  const sel = doc.getSelection?.();
  if (sel && !sel.isCollapsed && sel.toString().length > 0) return true;
  const activo = doc.activeElement as { selectionStart?: unknown; selectionEnd?: unknown } | null | undefined;
  if (activo && typeof activo.selectionStart === "number" && typeof activo.selectionEnd === "number") {
    return activo.selectionEnd > activo.selectionStart;
  }
  return false;
}

/**
 * Coordina la visibilidad de Privado con el proceso principal y lleva en memoria si hubo selección
 * (para limpiar PRIMARY al salir o al ocultarse el documento).
 */
export function controlarVista(o: {
  vista(visible: boolean, seleccion?: boolean): Promise<Res<{ pantalla: Pantalla | null }>>;
  doc: DocVista | null;
  alCambiar(estado: EstadoVista): void;
}): { pedir(): void; cerrar(): void } {
  let vivo = true;
  let turno = 0;
  let visibleEnviada = false;
  let huboSeleccion = false;

  function invocar(visible: boolean, seleccion?: boolean): Promise<Res<{ pantalla: Pantalla | null }>> {
    try {
      return Promise.resolve(o.vista(visible, seleccion));
    } catch {
      return Promise.resolve({ ok: false, error: "generico" });
    }
  }

  function mostrar() {
    if (!vivo || o.doc?.hidden) return;
    const actual = ++turno;
    visibleEnviada = true;
    o.alCambiar(VISTA_PENDIENTE);
    void invocar(true).then(
      (r) => {
        if (!vivo || turno !== actual || o.doc?.hidden) return;
        if (r.ok) o.alCambiar({ lista: true, pantalla: r.pantalla, error: null });
        else o.alCambiar({ lista: false, pantalla: null, error: r.error });
      },
      () => {
        if (!vivo || turno !== actual || o.doc?.hidden) return;
        o.alCambiar({ lista: false, pantalla: null, error: "generico" });
      },
    );
  }

  function ocultar() {
    turno++;
    const seleccion = huboSeleccion || (o.doc ? haySeleccion(o.doc) : false);
    huboSeleccion = false;
    if (visibleEnviada || seleccion) {
      visibleEnviada = false;
      void invocar(false, seleccion).catch(() => {});
    }
    if (vivo) o.alCambiar(VISTA_PENDIENTE);
  }

  function alSeleccionar() {
    if (o.doc && haySeleccion(o.doc)) huboSeleccion = true;
  }

  function alVisibilidad() {
    if (!vivo) return;
    if (o.doc?.hidden) ocultar();
    else mostrar();
  }

  o.doc?.addEventListener("selectionchange", alSeleccionar);
  o.doc?.addEventListener("visibilitychange", alVisibilidad);

  if (o.doc?.hidden) o.alCambiar(VISTA_PENDIENTE);
  else mostrar();

  return {
    pedir: mostrar,
    cerrar() {
      if (!vivo) return;
      vivo = false;
      o.doc?.removeEventListener("selectionchange", alSeleccionar);
      o.doc?.removeEventListener("visibilitychange", alVisibilidad);
      ocultar();
    },
  };
}
