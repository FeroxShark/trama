// Precarga de cada archivo de `node --test` (scripts/test.mjs y `npm run test:paridad`): arma electron/aislar.ts en el
// archivo. Así un acceso al home de la persona (escribir su lideres.json, leer ~/.claude, lanzar un binario de ~/.local/bin)
// queda anotado en stderr y el archivo sale con 97: falla. Lo permitido es el checkout (HILOS_AISLAR_PERMITE lo arma
// scripts/test.mjs). tests/aislar.test.ts comprueba que este cable existe.
process.env.TRAMA_AISLAR ??= "1";
// La foto de Artificial Analysis del repo (motor/datos/aa-foto.json) es lo que usa `reparto` sin caché: los tests que dicen «sin caché» no la
// quieren (esperan los defaults). Quien la pruebe la nombra con REPARTO_AA_FOTO (tests/reparto-aa-foto.test.ts).
process.env.REPARTO_AA_FOTO ??= "0";
// El cupo en vivo sólo se prueba con el ejecutable falso y un CODEX_HOME temporal.
process.env.REPARTO_CODEX_VIVO ??= "0";
// Un caso sincrónico (la paridad: spawnSync tras spawnSync) no deja salir lo que ya terminó hasta el final del archivo, y el tope de
// scripts/test.mjs mira justo eso: tras cada caso se le da una vuelta al bucle. Sólo con --paridad y en el proceso del archivo, no en el
// que lo corre: en el resto, esa vuelta dejaría correr entre caso y caso temporizadores que hoy corren después.
if (process.env.NODE_TEST_CONTEXT && process.env.TRAMA_TEST_CEDER === "1") {
  const { afterEach } = await import("node:test");
  afterEach(() => new Promise((listo) => setImmediate(listo)));
}
await import("../electron/aislar.ts");
