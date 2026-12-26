"use strict";
// Volver como estaba tras un reinicio pedido (instalar una versión, «reiniciar la ventana», volver a la anterior): quien se va anota si la
// ventana estaba a la vista y el que arranca lo gasta. Se gasta al leerlo y vence a los minutos. El par de Linux es app/electron/mostrar.ts.
const fs = require("node:fs");
const path = require("node:path");

const VALE_MS = 5 * 60_000;

function anotar(archivo, { visible, foco, version }, ahora = Date.now()) {
  try {
    fs.mkdirSync(path.dirname(archivo), { recursive: true });
    fs.writeFileSync(archivo, JSON.stringify({ cuando: ahora, visible: !!visible, foco: !!foco, version }));
  } catch {
    // Sin disco arranca como siempre; salir no se traba por esto.
  }
}

/** Lo anotado, y lo borra. Vencido, roto o ausente: `null` (se arranca como siempre). */
function gastar(archivo, ahora = Date.now()) {
  try {
    const texto = fs.readFileSync(archivo, "utf8");
    fs.rmSync(archivo, { force: true });
    const j = JSON.parse(texto);
    if (!Number.isFinite(j?.cuando) || typeof j.visible !== "boolean" || ahora - j.cuando >= VALE_MS) return null;
    return { visible: j.visible, foco: j.foco === true, version: typeof j.version === "string" ? j.version : null };
  } catch {
    return null;
  }
}

module.exports = { anotar, gastar, VALE_MS };
