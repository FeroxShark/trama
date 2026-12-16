"use strict";
// Ventana translúcida en Windows: el material acrílico del sistema detrás de los paneles. La regla es la de
// app/electron/vidrio.ts (la carcasa es JS sin compilar y no puede importarlo): app/tests/ventana-vidrio.test.ts
// comprueba que las dos coinciden.
//
// Confirmado en las fuentes de Electron 44.5.1 (shell/browser/native_window*.cc):
//  - `backgroundMaterial` sólo anda desde Windows 11 22H2 y en ventanas sin marco; `titleBarStyle: "hidden"` (titulo.js) ya la deja sin marco;
//  - no lleva `transparent: true` (rompe maximizar y acomodar la ventana): alcanza con el fondo #00000000;
//  - `nativeTheme.prefersReducedTransparency` es «Efectos de transparencia» apagado (registro `EnableTransparency`).
// Sin probar en una PC: fondo negro al maximizar (Electron lo arregló en PR #45456) y el primer cuadro con `show: false`.

const fs = require("node:fs");

const COMPILACION_MINIMA = 22621; // Windows 11 22H2

/** `os.release()` de Windows es «10.0.22631»; sin número, 0. */
const compilacionDe = (release) => Number(String(release).split(".")[2]) || 0;

/** `"si"`: translúcida. `"no"`: se puede pero está apagada en Ajustes. `"sin"`: este sistema no puede (el ajuste no se muestra). */
function estadoVidrio({ plataforma, compilacion, efectos, ajuste }) {
  if (plataforma !== "win32" || !(compilacion >= COMPILACION_MINIMA) || efectos === false) return "sin";
  return ajuste === false ? "no" : "si";
}

/** Las opciones del BrowserWindow que cambian: el acrílico, o el fondo liso de siempre. */
const opcionesVidrio = (translucida, opaco) => (translucida ? { backgroundMaterial: "acrylic", backgroundColor: "#00000000" } : { backgroundColor: opaco });

/** ¿Es un color claro? `null` si no es `#rrggbb`. */
function esClaro(hex) {
  if (typeof hex !== "string" || !/^#[0-9a-f]{6}$/i.test(hex)) return null;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 127;
}

// El acrílico se tiñe claro u oscuro según `nativeTheme`, no según la página: con Windows en claro y Trama en oscuro
// quedaría texto claro sobre material claro. Por eso la ventana translúcida fija `themeSource` al tema pintado.

/** Antes del primer cuadro, desde lo guardado. Sin tema elegido es el oscuro (grafito). */
function modoGuardado({ tema, mio } = {}) {
  if (tema === "sistema") return "system";
  if (tema === "claro" || (tema === "mio" && esClaro(mio?.fondo))) return "light";
  return "dark";
}

/** Al cambiar el tema: la página manda el color del texto (claro = tema oscuro) y si sigue al sistema (`ventana:titulo`). */
function modoPintado(t) {
  if (t?.sigueSistema) return "system";
  return esClaro(t?.simbolo) === false ? "light" : "dark";
}

/** Lo guardado por el motor (preferencias.json); sin archivo o roto, nada elegido. */
function leerPreferencias(ruta, leer = (r) => fs.readFileSync(r, "utf8")) {
  try {
    const j = JSON.parse(leer(ruta));
    return { vidrio: typeof j?.vidrio === "boolean" ? j.vidrio : undefined, tema: j?.tema, mio: j?.mio };
  } catch {
    return {};
  }
}

module.exports = { COMPILACION_MINIMA, compilacionDe, estadoVidrio, opcionesVidrio, modoGuardado, modoPintado, leerPreferencias };
