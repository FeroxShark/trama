import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { EXCLUIDO, MARCAS, marcasAgregadas, RUTAS } from "../scripts/chequeo-marcas.mjs";

// Ninguna marca del autor en lo que se publica (el exportador público lo revisa igual). Un grep sin
// distinguir mayúsculas; este archivo se excluye a sí mismo. El patrón y las rutas son los de scripts/chequeo-marcas.mjs, que
// mira lo mismo sólo en las líneas que agrega la rama (`npm run check:rapido`, antes de los tests al integrar).
const RAIZ = fileURLToPath(new URL("../", import.meta.url));

test("ninguna marca del autor en src/, electron/, scripts/, tests/ ni vite.config.ts", () => {
  const r = spawnSync(
    "grep",
    ["-rniIE", `--exclude=${EXCLUIDO}`, MARCAS, ...RUTAS],
    { cwd: RAIZ, encoding: "utf8" },
  );
  // grep sale 1 cuando no encuentra nada y 2 si falló: eso no es "sin marcas", es un test roto.
  assert.notEqual(r.status, 2, r.stderr);
  assert.equal(r.stdout, "", `marcas encontradas:\n${r.stdout}`);
});

test("chequeo-marcas: sólo las líneas agregadas, con su archivo y su número", () => {
  const marca = ["fe", "rox"].join(""); // partida: el exportador también revisa este archivo
  const diff = [
    "diff --git a/app/src/a.ts b/app/src/a.ts",
    "--- a/app/src/a.ts",
    "+++ b/app/src/a.ts",
    "@@ -3,2 +3 @@ function x() {",
    `-// de ${marca}`,
    "-otra",
    "+limpia",
    "@@ -10,0 +10,3 @@",
    "+++ no es un encabezado",
    `+const casa = "/home/${marca.toUpperCase()}/x";`,
    "+nada",
    "diff --git a/app/src/b.ts b/app/src/b.ts",
    "--- a/app/src/b.ts",
    "+++ b/app/src/b.ts",
    "@@ -0,0 +1 @@",
    `+// ${marca}`,
    "",
  ].join("\n");
  assert.deepEqual(marcasAgregadas(diff), [`app/src/a.ts:11: const casa = "/home/${marca.toUpperCase()}/x";`, `app/src/b.ts:1: // ${marca}`]);
});
