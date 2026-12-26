// Un `codex` conectado con clave de API se cobra por uso: `reparto` no lo elige solo. Sólo vale «Logged in using ChatGPT», y si no se
// puede saber tampoco lo elige. Con un codex de mentira que anota cada `login status`.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync, existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after } from "node:test";
import { testPosix as test } from "./plataforma.ts";

const REPARTO = path.resolve(import.meta.dirname, "..", "electron", "cli", "reparto.ts");
const tmp = mkdtempSync(path.join(os.tmpdir(), "trama-codex-clave-"));
after(() => rmSync(tmp, { recursive: true, force: true }));
let n = 0;

const CHATGPT = 'echo "Logged in using ChatGPT" >&2';
const CLAVE = 'echo "Logged in using an API key - sk-inventada" >&2';
const AHORA = "2026-12-16T14:30:00Z";

function mundo(login: string) {
  const raiz = path.join(tmp, `m${n++}`);
  const home = path.join(raiz, "codex");
  const pa = path.join(raiz, "pa");
  const bin = path.join(raiz, "codex-bin");
  const pedidos = path.join(raiz, "pedidos");
  for (const d of [home, pa]) mkdirSync(d, { recursive: true });
  writeFileSync(path.join(home, "auth.json"), "{}");
  const poner = (cuerpo: string) => writeFileSync(bin, `#!/bin/sh\necho "$*" >> "${pedidos}"\n${cuerpo}\n`, { mode: 0o755 });
  poner(login);
  writeFileSync(path.join(raiz, "modelos.json"), '{"version":1}');
  const base = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(PA_|REPARTO_|TRAMA_|CODEX_)/.test(k) && k !== "STATE"));
  const env = {
    ...base, HOME: raiz, TZ: "UTC", CODEX_HOME: home, HILOS_CODEX: bin, REPARTO_CODEX_VIVO: "0", REPARTO_STATE: path.join(raiz, "estado"), PA_STATE: pa,
    REPARTO_AGY: "0", REPARTO_CLAUDE: "0", REPARTO_DSH: "0", REPARTO_OPENCODE: "0", REPARTO_AVISAR: "0", REPARTO_AA: "0", REPARTO_AA_FOTO: "0",
    REPARTO_CUENTAS_BIN: path.join(raiz, "no-hay"), TRAMA_MODELOS: path.join(raiz, "modelos.json"), REPARTO_MEDICION: path.join(raiz, "no-hay.tsv"), REPARTO_AHORA: AHORA,
  };
  const correr = (...args: string[]) => spawnSync(process.execPath, [REPARTO, ...args], { encoding: "utf8", env, timeout: 40_000 });
  const elegir = () => {
    const r = correr("--tipo", "codigo-acotado", "--json");
    return { modelo: (JSON.parse(r.stdout) as { modelo: string | null }).modelo ?? "", err: r.stderr };
  };
  const consultas = () => (existsSync(pedidos) ? readFileSync(pedidos, "utf8").split("\n").filter((l) => l === "login status").length : 0);
  return { home, pa, correr, elegir, consultas, poner, pedidos, anotar: (s: string) => appendFileSync(pedidos, s) };
}

test("con la suscripción de ChatGPT, reparto lo elige y no vuelve a preguntar enseguida", () => {
  const m = mundo(CHATGPT);
  assert.match(m.elegir().modelo, /^codex:/);
  assert.match(m.elegir().modelo, /^codex:/);
  assert.equal(m.consultas(), 1, "el veredicto queda guardado en disco");
});

test("con clave de API, reparto no lo elige solo; pedido a mano se sigue resolviendo", () => {
  const m = mundo(CLAVE);
  const r = m.elegir();
  assert.doesNotMatch(r.modelo, /^codex:/);
  assert.equal(r.err.split("\n").filter((l) => /clave de API/.test(l)).length, 1, r.err);
  assert.doesNotMatch(r.err, /sk-inventada/);
  const a = m.correr("--resolver", "codex:gpt-6.2-sol-high", "--json");
  assert.equal(a.status, 0, a.stderr);
  assert.equal((JSON.parse(a.stdout) as { motor: string }).motor, "codex");
});

for (const [caso, cuerpo] of [["falla", "exit 3"], ["no contesta", "exec sleep 30"]]) {
  test(`si «codex login status» ${caso}, no lo elige solo y lo dice en una línea`, { timeout: 60_000 }, () => {
    const m = mundo(cuerpo);
    const r = m.elegir();
    assert.doesNotMatch(r.modelo, /^codex:/);
    assert.equal(r.err.split("\n").filter((l) => /no pude saber/.test(l)).length, 1, r.err);
  });
}

test("vale lo que anotó Trama sin volver a preguntar; viejo, o con otro login encima, se pregunta de nuevo", () => {
  const m = mundo(CHATGPT);
  const archivo = path.join(m.pa, "codex-login.json");
  const auth = path.join(m.home, "auth.json");
  const anotar = (veredicto: string, ts: number) => writeFileSync(archivo, JSON.stringify({ version: 1, carpeta: m.home, veredicto, ts, auth: 1_000_000 }));
  utimesSync(auth, 1000, 1000);
  anotar("clave", Date.now());
  assert.doesNotMatch(m.elegir().modelo, /^codex:/);
  assert.equal(m.consultas(), 0);
  anotar("clave", Date.now() - 3_600_000);
  assert.match(m.elegir().modelo, /^codex:/, "vencido");
  assert.equal(m.consultas(), 1);
  anotar("clave", Date.now());
  utimesSync(auth, 2000, 2000);
  assert.match(m.elegir().modelo, /^codex:/, "auth.json cambió después de anotarlo");
  assert.equal(m.consultas(), 2);
});
