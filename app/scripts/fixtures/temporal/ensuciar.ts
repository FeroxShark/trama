// Lo que comparten los fixtures de esta carpeta (tests/runner-tope.test.ts): dejan su temporal sucio, como una prueba que no
// limpia, con una carpeta sin permisos y un enlace hacia afuera que no se puede seguir. Anotan cuál les tocó.
import { appendFileSync, chmodSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

export function ensuciar(): void {
  const d = mkdtempSync(path.join(os.tmpdir(), "resto-"));
  writeFileSync(path.join(d, "a.txt"), "x");
  mkdirSync(path.join(d, "trabada"));
  writeFileSync(path.join(d, "trabada", "b.txt"), "x");
  chmodSync(path.join(d, "trabada"), 0o500);
  symlinkSync(process.env.TRAMA_TEST_AFUERA!, path.join(d, "afuera"), "junction");
  appendFileSync(process.env.TRAMA_TEST_ANOTA!, `${os.tmpdir()}\n`);
}
