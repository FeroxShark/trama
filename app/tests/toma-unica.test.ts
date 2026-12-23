// Una marca por corte: de dos Trama con la misma carpeta de estado, una sola manda el «Volvió el cupo» (electron/toma-unica.ts, cierre-chats.ts).
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { limpiarTomas, tomarUnaVez } from "../electron/toma-unica.ts";

const dir = mkdtempSync(path.join(os.tmpdir(), "toma-unica-"));
after(() => rmSync(dir, { recursive: true, force: true }));

test("cada clave se toma una vez; un disco que no deja escribir no pierde el mensaje; las viejas se van", () => {
  const d = path.join(dir, "tomas");
  assert.deepEqual([tomarUnaVez(d, "a:1"), tomarUnaVez(d, "a:1"), tomarUnaVez(d, "a:2")], [true, false, true]);
  writeFileSync(path.join(dir, "archivo"), "");
  assert.equal(tomarUnaVez(path.join(dir, "archivo"), "x"), true);
  utimesSync(path.join(d, "a_1"), 1, 1);
  limpiarTomas(d, 86_400_000);
  assert.deepEqual(readdirSync(d), ["a_2"]);
  limpiarTomas(path.join(dir, "no-hay"), 1);
});
