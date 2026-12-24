// Un «Cómo verificar» con un hueco sin completar (`<los tuyos>`) no se corre: el shell lo lee como redirección y sale rojo sin nada roto.
import { test } from "node:test";
import assert from "node:assert/strict";
import { comandoDelBrief } from "../electron/cli/pa/verificar.ts";
import { avisarBrief } from "../electron/cli/pa/cli.ts";

const brief = (v: string) => `Objetivo: x\nListo cuando: y\nCómo verificar: ${v}\nNo tocar: z`;
const aviso = (v: string) => {
  let err = "";
  avisarBrief({ out: () => {}, err: (s) => (err += s) }, brief(v));
  return err;
};

test("hueco: el comando no se corre y al lanzar se avisa", () => {
  for (const v of ["node scripts/test.mjs <los tuyos>", "`npm test -- <archivo.test.ts>` desde app/", "<comando exacto>"]) {
    assert.equal(comandoDelBrief(brief(v), undefined, "linux"), null, v);
    assert.match(aviso(v), /falta completar <[^>]+>/, v);
  }
});

test("hueco: si hay otro comando completo, se corre ése", () => {
  assert.equal(comandoDelBrief(brief("\n- npm test -- <los tuyos>\n- npx tsc --noEmit"), undefined, "linux"), "npx tsc --noEmit");
});

test("hueco: las redirecciones de verdad y los `<` entre comillas se corren", () => {
  for (const v of ["node x.mjs <entrada.txt", "node x.mjs <entrada.txt >salida.txt", "python3 - <<EOF", "node x.mjs <(echo a) >b", "git log --grep '<b>'", 'node -e "a<b>0"', "npm test 2>&1"]) {
    assert.equal(comandoDelBrief(brief(v), undefined, "linux"), v, v);
    assert.equal(aviso(v), "", v);
  }
});
