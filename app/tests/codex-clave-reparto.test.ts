// Un `codex` conectado con clave de API se cobra por uso: `reparto` no lo elige solo. Sólo vale «Logged in using ChatGPT», y si no se
// puede saber tampoco lo elige. Con un codex de mentira que anota cada `login status`.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import { CHATGPT, CLAVE, codexFalso } from "./codex-falso-login.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const REPARTO = path.resolve(import.meta.dirname, "..", "electron", "cli", "reparto.ts");
const tmp = carpetaTemporal("trama-codex-clave-");
after(() => rmSync(tmp, { recursive: true, force: true }));
let n = 0;

const AHORA = "2026-12-16T14:30:00Z";

function mundo(login: string) {
  const raiz = path.join(tmp, `m${n++}`);
  const home = path.join(raiz, "codex");
  const pa = path.join(raiz, "pa");
  for (const d of [home, pa]) mkdirSync(d, { recursive: true });
  writeFileSync(path.join(home, "auth.json"), "{}");
  const { bin, poner, consultas } = codexFalso(raiz, login);
  const modelos = path.join(raiz, "modelos.json");
  writeFileSync(modelos, '{"version":1}');
  const base = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(PA_|REPARTO_|TRAMA_|CODEX_)/.test(k) && k !== "STATE"));
  const env = {
    ...base, HOME: raiz, USERPROFILE: raiz, APPDATA: raiz, LOCALAPPDATA: raiz, TZ: "UTC", CODEX_HOME: home, HILOS_CODEX: bin, REPARTO_CODEX_VIVO: "0", REPARTO_STATE: path.join(raiz, "estado"), PA_STATE: pa,
    REPARTO_AGY: "0", REPARTO_CLAUDE: "0", REPARTO_DSH: "0", REPARTO_OPENCODE: "0", REPARTO_AVISAR: "0", REPARTO_AA: "0", REPARTO_AA_FOTO: "0",
    REPARTO_CUENTAS_BIN: path.join(raiz, "no-hay"), TRAMA_MODELOS: modelos, REPARTO_MEDICION: path.join(raiz, "no-hay.tsv"), REPARTO_AHORA: AHORA,
  };
  const correr = (...args: string[]) => spawnSync(process.execPath, [REPARTO, ...args], { encoding: "utf8", env, timeout: 40_000 });
  const elegir = () => {
    const r = correr("--tipo", "codigo-acotado", "--json");
    return { modelo: (JSON.parse(r.stdout) as { modelo: string | null }).modelo ?? "", err: r.stderr };
  };
  return { home, pa, modelos, correr, elegir, consultas, poner };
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

// espera-justificada: es el codex de mentira que no contesta; la prueba espera el tope de reparto, no un reloj propio
for (const [caso, cuerpo] of [["falla", "process.exit(3);"], ["no contesta", "setTimeout(() => {}, 30_000);"]]) {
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

for (const [caso, login, sirve] of [["la suscripción de ChatGPT", CHATGPT, true], ["clave de API", CLAVE, false]] as const) {
  test(`reparto fijo en un modelo de codex, con ${caso}: ${sirve ? "lo devuelve" : "elige otro"}`, () => {
    const m = mundo(login);
    writeFileSync(m.modelos, JSON.stringify({ version: 1, reparto: "fijo", workers: { default: { modelo: "codex:gpt-6.2-sol-high", effort: "high" } } }));
    const r = m.elegir();
    if (sirve) assert.equal(r.modelo, "codex:gpt-6.2-sol-high");
    else assert.doesNotMatch(r.modelo, /^codex:/);
  });
}

test("una suscripción que tarda en contestar no queda afuera", { timeout: 60_000 }, () => {
  // espera-justificada: el codex de mentira tarda más que el tope viejo de 4 s
  const m = mundo(`setTimeout(() => process.stderr.write("Logged in using ChatGPT\\n"), 5500);`);
  assert.match(m.elegir().modelo, /^codex:/);
});
