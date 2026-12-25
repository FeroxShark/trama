"use strict";
// Las páginas oficiales que abre el asistente. Un solo lugar: la pantalla las usa en sus botones y main.js sólo deja abrir éstas.
// Trama no instala nada de esto: la persona lo baja de la página de cada uno. Carga como script de la página y con require().

const ENLACES = {
  claude: "https://code.claude.com/docs/en/quickstart",
  gemini: "https://antigravity.google/download#antigravity-cli",
  chatgpt: "https://learn.chatgpt.com/docs/codex/cli",
  ollama: "https://ollama.com/download",
};

if (typeof module !== "undefined") module.exports = { ENLACES };
