// El service worker del menú Compartir (public/compartir-sw.js): sólo en el navegador (el celular), con https. La ventana de la PC no lo usa.
import { MODO } from "../modo";
import { esVentana } from "../puente";

export function registrarCompartir(): void {
  if (MODO.captura || esVentana() || !window.isSecureContext || !("serviceWorker" in navigator)) return;
  // `updateViaCache: "none"`: un cambio suyo se toma en la siguiente apertura, no cuando venza una caché.
  void navigator.serviceWorker.register("./compartir-sw.js", { updateViaCache: "none" }).catch(() => {});
}
