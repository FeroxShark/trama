// Corte por cupo de Codex («You've hit your usage limit»): pa lo detecta, marca el grupo `codex` agotado en reparto hasta el reset y la
// corrida no cuenta como fallo del modelo en medicion.tsv. reparto (TS, por `motor/bin/reparto`) no vuelve a elegir Codex ni `-m codex:*`
// lo lanza hasta entonces. Lo puro lo cubre electron/cli/pa/cupo-codex.ts; el resto corre el reparto TS real con cupos y estado fijos.
import { after } from "node:test";
import { testPosix as test } from "./plataforma.ts";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { codexAgotadoHasta, codexSinCupo } from "../electron/cli/pa/cupo-codex.ts";
import { datoDeFila } from "../electron/cli/pa/dato-medicion.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const BIN = path.join(import.meta.dirname, "..", "electron", "cli", "reparto.ts");
const tmp = carpetaTemporal("cupo-codex-");
after(() => rmSync(tmp, { recursive: true, force: true }));

const AHORA = "2026-11-29T12:00:00Z";
const AHORA_S = Date.parse(AHORA) / 1000;
let n = 0;
const arch = (j: object) => {
  const f = path.join(tmp, `a${n++}.json`);
  writeFileSync(f, JSON.stringify(j));
  return f;
};
const carpeta = () => {
  const d = path.join(tmp, `d${n++}`);
  mkdirSync(d, { recursive: true });
  return d;
};

// Codex con cupo de sobra, Claude y Google apagados: lo único que puede elegir reparto es Codex.
const codex = [
  { id: "openai", nombre: "ChatGPT", proveedor: "openai", ventanas: [{ id: "5h", usado: 0.1, vuelve: "2026-11-29T15:00:00Z" }], grupos: [{ id: "codex", nombre: "Codex", ventanas: [{ id: "5h", usado: 0.1, vuelve: "2026-11-29T15:00:00Z" }] }] },
];

function reparto(args: string[], estado: string, cupos = arch({ version: 1, leido: AHORA, suscripciones: codex })) {
  return spawnSync(process.execPath, [BIN, ...args], {
    encoding: "utf8",
    env: {
      ...process.env,
      HOME: tmp,
      TZ: "UTC",
      REPARTO_AHORA: AHORA,
      REPARTO_AA: "0",
      REPARTO_AA_FOTO: "0",
      REPARTO_AA_SUPLEMENTO: "0",
      REPARTO_CARGA_FIJA: "{}",
      REPARTO_AGY: "0",
      REPARTO_DSH: "0",
      REPARTO_CLAUDE: "0",
      REPARTO_OPENCODE: "0",
      REPARTO_CUPOS_FIJOS: cupos,
      REPARTO_AGY_MODELOS_FIJO: "",
      TRAMA_MODELOS: arch({ version: 1 }),
      PA_STATE: carpeta(),
      HILOS_STATE: carpeta(),
      CODEX_HOME: carpeta(),
      REPARTO_MEDICION: path.join(tmp, "med.tsv"),
      REPARTO_STATE: estado,
    },
  });
}

test("un corte de Codex por cupo se reconoce y se marca hasta el reset (o 5 h si no lo dice)", () => {
  const texto = "ERROR: You've hit your usage limit. Upgrade to Pro or try again at 3:00 PM (UTC).";
  assert.equal(codexSinCupo(texto), true);
  assert.equal(codexSinCupo("error: model gpt-6.2-sol-high is not available"), false);
  assert.equal(codexSinCupo("RESULTADO: listo, sin errores"), false);
  assert.equal(codexAgotadoHasta("You've hit your usage limit.", { TZ: "UTC" } as NodeJS.ProcessEnv, AHORA_S), AHORA_S + 5 * 3600);
  assert.equal(codexAgotadoHasta("tarea normal", { TZ: "UTC" } as NodeJS.ProcessEnv, AHORA_S), null);
});

test("la fila de una corrida cortada por cupo no es dato de fallo: is_error vacío no cuenta", () => {
  // medir() deja is_error vacío cuando l.cupoCorte: sin integración y sin is_error no hay dato
  assert.deepEqual(datoDeFila({ leer: false, integrada: "", retrabajo: "", is_error: "" }), { dato: false, ok: false });
  // la misma corrida con is_error=true sí contaba como fallo (lo que se corrige)
  assert.deepEqual(datoDeFila({ leer: false, integrada: "", retrabajo: "", is_error: "true" }), { dato: true, ok: false });
});

test("con el grupo codex agotado, `-m codex:*` no se lanza (--enfriado lo dice hasta el reset) y sin marca no", () => {
  const estado = carpeta();
  const id = "codex:gpt-6.2-sol-high";
  const antes = reparto(["--enfriado", id], estado);
  assert.equal(antes.status, 1);
  const marca = reparto(["--agotar", id, "--hasta", "2026-11-29T18:00:00Z"], estado);
  assert.equal(marca.status, 0, marca.stderr);
  assert.match(marca.stdout, /codex agotado hasta 2026-11-29T18:00:00Z/);
  const despues = reparto(["--enfriado", id], estado);
  assert.equal(despues.status, 0, despues.stderr);
  assert.match(despues.stdout, /2026-11-29T18:00:00Z/);
});

test("reparto --tipo no elige Codex con el grupo agotado (y sin marca sí lo elegiría)", () => {
  const sinMarca = reparto(["--tipo", "codigo-acotado", "--json"], carpeta());
  const sm = JSON.parse(sinMarca.stdout || "{}") as { modelo?: string | null };
  assert.match(String(sm.modelo ?? ""), /^codex:/, "sin marca, Codex es el único candidato");

  const estado = carpeta();
  const marca = reparto(["--agotar", "codex:gpt-6.2-sol-high", "--hasta", "2026-11-29T18:00:00Z"], estado);
  assert.equal(marca.status, 0, marca.stderr);
  const con = reparto(["--tipo", "codigo-acotado", "--json"], estado);
  const cm = JSON.parse(con.stdout || "{}") as { modelo?: string | null; todo_lleno?: boolean };
  assert.ok(!String(cm.modelo ?? "").startsWith("codex:"), `no debería elegir Codex agotado, eligió ${cm.modelo}`);
});

test("con las 5 h de Codex agotadas, la semana conserva lo medido en vez de quedar en cero", () => {
  const medido = (cinco: number) => arch({
    version: 1, leido: AHORA,
    suscripciones: [{ id: "openai", nombre: "ChatGPT", proveedor: "openai", grupos: [{ id: "codex", nombre: "Codex", ventanas: [
      { id: "5h", usado: cinco, vuelve: "2026-11-29T15:00:00Z" },
      { id: "7d", usado: 0.16, vuelve: "2026-12-05T12:00:00Z" },
    ] }] }],
  });
  const leer = (cinco: number) => {
    const estado = carpeta();
    assert.equal(reparto(["--agotar", "codex", "--hasta", "2026-11-29T15:00:00Z"], estado).status, 0);
    const r = reparto(["--cupos", "--json"], estado, medido(cinco));
    const g = (JSON.parse(r.stdout) as { suscripciones: { grupos: { agotado?: string; ventanas: { id: string; usado: number }[] }[] }[] }).suscripciones[0]!.grupos[0]!;
    assert.ok(g.agotado, "el grupo sigue marcado");
    return g.ventanas.map((w) => w.usado);
  };
  assert.deepEqual(leer(1), [1, 0.16]);
  // Sin una ventana medida en 100 %, cortó la que vuelve a la hora que dijo el corte (la de 5 h): la semana conserva lo medido.
  assert.deepEqual(leer(0.5), [1, 0.16]);
});
