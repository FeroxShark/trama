"use strict";
// En qué idioma habla la carcasa (el asistente, los avisos, el desinstalador y la bandeja): el que la persona eligió en Trama,
// si ya eligió uno; si no, el de Windows: español si empieza con «es», inglés para todo lo demás. Los textos: ui/textos.js.

const fs = require("node:fs");
const { IDIOMAS } = require("./ui/textos");

/** `guardado`: el de preferencias.json; `sistema`: app.getLocale(). */
function elegirIdioma({ guardado, sistema } = {}) {
  if (IDIOMAS.includes(guardado)) return guardado;
  return /^es([-_]|$)/i.test(String(sistema || "")) ? "es" : "en";
}

/** El idioma que guardó Trama (`idioma` en preferencias.json); sin archivo, roto o sin elegir, null. */
function idiomaGuardado(ruta, leer = (r) => fs.readFileSync(r, "utf8")) {
  try {
    const i = JSON.parse(leer(ruta))?.idioma;
    return IDIOMAS.includes(i) ? i : null;
  } catch {
    return null;
  }
}

module.exports = { elegirIdioma, idiomaGuardado };
