// Casos de paridad de reparto: motor/bin/reparto (python) contra app/electron/cli/reparto.ts. Mismo formato que casos.ts.
// Todo determinista: cupos fijos (REPARTO_CUPOS_FIJOS), hora fija (REPARTO_AHORA), dsh y opencode fijos, carga fija y la
// caché de Artificial Analysis de tests/fixtures. El estado de reparto (REPARTO_STATE) va a la carpeta de estado del sandbox
// para que se comparen agotado.json, enfriado.json, plan.json y asignaciones.json.
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Caso, Contexto } from "./arnes.ts";

const FIXTURES = fileURLToPath(new URL("../fixtures/", import.meta.url));
const AA = path.join(FIXTURES, "aa-real-2026-10-27.json");
const GO_TABLA = fileURLToPath(new URL("../../../motor/opencode/go-topes.json", import.meta.url));
const AHORA = "2026-10-26T12:00:00Z";

const escribir = (ruta: string, datos: unknown, modo?: number) => {
  mkdirSync(path.dirname(ruta), { recursive: true });
  writeFileSync(ruta, typeof datos === "string" ? datos : JSON.stringify(datos));
  if (modo) chmodSync(ruta, modo);
};

const w = (id: string, usado: number | null, vuelve?: string) => ({ id, usado, ...(vuelve ? { vuelve } : {}) });
/** Cupos de todos los días: Claude a medias, Gemini con poco uso, Argon casi lleno. */
const CUPOS = {
  version: 1,
  leido: AHORA,
  suscripciones: [
    { id: "claude", nombre: "Claude", proveedor: "claude", cuenta: "claude", ventanas: [w("5h", 0.2, "2026-10-26T14:00:00Z"), w("7d", 0.5, "2026-10-30T00:00:00Z")] },
    {
      id: "google",
      nombre: "Google AI Pro",
      grupos: [
        { id: "gemini", nombre: "Gemini", ventanas: [w("5h", 0.1, "2026-10-26T15:00:00Z"), w("7d", 0.3, "2026-10-29T00:00:00Z")] },
        { id: "claude-gpt", nombre: "Claude y GPT por Google", ventanas: [w("5h", 0.0, "2026-10-26T15:00:00Z"), w("7d", 0.6, "2026-10-29T00:00:00Z")] },
        { id: "gemini-4-argon", nombre: "Gemini 4 Argon", ventanas: [w("7d", 0.9, "2026-10-28T00:00:00Z")] },
      ],
    },
  ],
};
/** Cupos raros: enteros (1 y 0), una cuenta extra de Claude, una ventana sin dato, Gemini casi lleno y Codex. */
const CUPOS_RAROS = {
  version: 1,
  leido: AHORA,
  suscripciones: [
    { id: "claude", nombre: "Claude", proveedor: "claude", cuenta: "claude", ventanas: [w("5h", 1, "2026-10-26T14:00:00Z"), w("7d", 0, "2026-10-30T00:00:00Z")] },
    { id: "trabajo", nombre: "Trabajo", proveedor: "claude", cuenta: "trabajo", ventanas: [w("5h", 0.123456, "2026-10-26T14:00:00Z"), w("7d", 0.875, "2026-10-27T05:00:00Z")] },
    {
      id: "google",
      nombre: "Google AI Pro",
      grupos: [
        { id: "gemini", nombre: "Gemini", ventanas: [w("5h", 0.98, "2026-10-26T15:00:00Z"), w("7d", 0.3)] },
        { id: "claude-gpt", nombre: "Claude y GPT por Google", hasta: "2026-11-01", ventanas: [w("5h", 0.75, "2026-10-26T15:00:00Z"), w("7d", 0.6, "2026-10-29T00:00:00Z")] },
        { id: "gemini-4-argon", nombre: "Gemini 4 Argon", ventanas: [w("7d", null)] },
      ],
    },
    { id: "openai", nombre: "ChatGPT", grupos: [{ id: "codex", nombre: "Codex", ventanas: [w("5h", 0.5, "2026-10-26T13:00:00Z"), w("7d", 0.25, "2026-11-01T00:00:00Z")] }] },
  ],
};

/** Una cuenta de Google cuyo agy no ofrece lo de siempre (lista de `agy models` de tests/fixtures/agy-models-cuenta-b.txt): sin Argon ni los 5.5 de Claude. */
const AGY_B = readFileSync(path.join(FIXTURES, "agy-models-cuenta-b.txt"), "utf8");
const AGY_B_NOMBRES = readFileSync(path.join(FIXTURES, "agy-models-cuenta-b-nombres.txt"), "utf8");
const agyModelosB = [
  ["gemini-3.8-flash-high", "Gemini 3.8 Flash (High)"],
  ["gemini-3.8-flash-medium", "Gemini 3.8 Flash (Medium)"],
  ["gemini-3.8-flash-low", "Gemini 3.8 Flash (Low)"],
  ["claude-sonnet-4-6-thinking", "Claude Sonnet 4.6 (Thinking)"],
  ["claude-opus-4-6-thinking", "Claude Opus 4.6 (Thinking)"],
  ["gpt-oss-120b-medium", "GPT-OSS 120B (Medium)"],
].map(([id, nombre]) => ({ id, nombre }));
const CUPOS_AGY_B = { ...CUPOS, suscripciones: CUPOS.suscripciones.map((s) => (s.id === "google" ? { ...s, agy_modelos: agyModelosB } : s)) };

const cuposDe = (c: Contexto) => path.join(c.aux, "cupos.json");
const modelosDe = (c: Contexto) => path.join(c.aux, "modelos.json");

/** El entorno de todos los casos de reparto (cada caso suma o pisa lo suyo). */
const base = (c: Contexto, extra: Record<string, string> = {}): Record<string, string> => ({
  REPARTO_STATE: c.estado,
  REPARTO_CUPOS_FIJOS: cuposDe(c),
  REPARTO_AHORA: AHORA,
  REPARTO_DSH_FIJO: JSON.stringify({ ollama: ["qwen3:8b"], opencode: false, deepseek: true }),
  REPARTO_OPENCODE_FIJO: JSON.stringify(["opencode/big-pickle", "opencode/glm-5.3-flash-free"]),
  REPARTO_AA: AA,
  REPARTO_CARGA_FIJA: "{}",
  REPARTO_CLAUDE: "1",
  REPARTO_CODEX: "0",
  TRAMA_GO_SIN_RED: "1",
  TRAMA_MODELOS: modelosDe(c),
  ...extra,
});

interface Opciones {
  cupos?: unknown;
  modelos?: unknown;
  env?: Record<string, string> | ((c: Contexto) => Record<string, string>);
  preparar?: (c: Contexto) => void;
  estadoIgnorar?: RegExp[];
}

const preparar = (o: Opciones) => (c: Contexto) => {
  escribir(cuposDe(c), o.cupos ?? CUPOS);
  if (o.modelos !== undefined) escribir(modelosDe(c), o.modelos);
  o.preparar?.(c);
};
/** La caché de AA sin las filas de Fable 5.1 (sólo para `--aa-diag`). */
const rutaAaSinFable = (c: Contexto) => path.join(c.aux, "aa-sin-fable.json");
const aaSinFable = (c: Contexto) => {
  const j = JSON.parse(readFileSync(AA, "utf8")) as { modelos: { slug: string }[] };
  escribir(rutaAaSinFable(c), { ...j, modelos: j.modelos.filter((m) => !m.slug.startsWith("claude-fable-5-1")) });
};
const envAaSinFable = (c: Contexto) => ({ REPARTO_AA: rutaAaSinFable(c), REPARTO_AA_SUPLEMENTO: "0" });
const entornoDe = (o: Opciones) => (c: Contexto) => base(c, typeof o.env === "function" ? o.env(c) : o.env);

const rp = (nombre: string, args: string[], rc: number, o: Opciones = {}): Caso => ({
  herramienta: "reparto",
  nombre: `reparto: ${nombre}`,
  args,
  rc,
  preparar: preparar(o),
  env: entornoDe(o),
  estadoIgnorar: o.estadoIgnorar,
});

const rpPasos = (nombre: string, pasos: [string[], number][], o: Opciones = {}): Caso => ({
  herramienta: "reparto",
  nombre: `reparto: ${nombre}`,
  pasos: pasos.map(([args, rc]) => ({ args, rc })),
  preparar: preparar(o),
  env: entornoDe(o),
  estadoIgnorar: o.estadoIgnorar,
});

/** `--opencode-limite`: la salida de OpenCode llega por stdin. */
const rpStdin = (nombre: string, stdin: string, rc: number, o: Opciones = {}): Caso => ({
  herramienta: "reparto",
  nombre: `reparto: ${nombre}`,
  pasos: [{ args: ["--opencode-limite"], stdin, rc }],
  preparar: preparar(o),
  env: entornoDe(o),
  estadoIgnorar: o.estadoIgnorar,
});

/** Un `opencode` falso de shell para `--sondear-opencode`: `models` lista un gratis; `run` dice `respuesta` (por stderr si `error`). */
const opencodeFalso = (respuesta: string, error: boolean) => (c: Contexto) => {
  const salida = error ? `echo "${respuesta}" >&2` : `echo "${respuesta}"`;
  escribir(path.join(c.aux, "opencode-falso"), `#!/bin/sh\nif [ "$1" = models ]; then echo opencode/big-pickle; exit 0; fi\n${salida}\nexit ${error ? 1 : 0}\n`, 0o755);
};
const conOpencodeFalso = (c: Contexto) => ({ HILOS_OPENCODE: path.join(c.aux, "opencode-falso") });

/** Marcas de agotado, de enfriado y un plan ya guardados (con entradas vencidas que no cuentan). */
const conMarcas = (c: Contexto) => {
  escribir(path.join(c.estado, "agotado.json"), {
    "claude-oficial": { hasta: "2026-10-26T15:00:00Z" },
    gemini: { hasta: "2026-10-27T00:00:00+00:00" },
    "dsh-ollama": { hasta: "2026-10-26T13:00:00Z" },
    viejo: { hasta: "2026-10-20T00:00:00Z" },
    "claude-gpt@trabajo": { hasta: "2026-10-26T18:00:00Z" },
  });
  escribir(path.join(c.estado, "enfriado.json"), {
    "opencode:opencode/big-pickle": { hasta: "2026-10-26T14:30:00Z" },
    "Dsh:DeepSeek/deepseek-v4-flash": { hasta: "2026-10-26T13:00:00.500000+00:00" },
    pasado: { hasta: "2026-10-25T00:00:00Z" },
  });
  escribir(path.join(c.estado, "plan.json"), { version: 1, actualizado: "2026-10-26T10:00:00Z", ausente: ["2026-10-27", "2026-10-28", "2020-01-01", "malo"], hoy: { fecha: "2026-10-26", modo: "ahorrar" } });
};

/** La política de modelos (2026-11-10) vive sólo en el TS: el reparto de python está congelado y elige distinto en diseno (piso sonnet), frontend y codigo-multi (sin Opus) y, con `ahorro`, en lo que escribe sin historial. */
const DIVERGE_POLITICA = "política de modelos nueva sólo en el TS (reparto de python congelado): diseno con piso sonnet, sin Opus en frontend/codigo-multi, historial exigido en ahorro";
const TIPOS_DIVERGENTES = ["diseno", "codigo-multi", "frontend"];
const divergePolitica = (c: Caso): Caso => ({ ...c, divergenciaSalida: DIVERGE_POLITICA });
/** Sólo en el TS (2026-11-10): la banda de `preferido_por_tipo` se ancla en el preferido sólo si está vivo. En estos casos el preferido de codigo-acotado (haiku) no tiene cupo: elige el mismo modelo, pero el python suma al motivo «se prefiere la calidad de haiku». */
const DIVERGE_PREFERIDO = "la banda del preferido sólo vale si el preferido está vivo (sólo en el TS; reparto de python congelado)";
const divergePreferido = (c: Caso): Caso => ({ ...c, divergenciaSalida: DIVERGE_PREFERIDO });
/** Gemini 4 Hydrogen (2026-11-12) es una familia sólo del TS: donde entra como candidato o en el camino de hoy, el python no lo nombra. */
const DIVERGE_HYDROGEN = "Gemini 4 Hydrogen sólo en el TS (reparto de python congelado)";
const divergeHydrogen = (c: Caso): Caso => ({ ...c, divergenciaSalida: DIVERGE_HYDROGEN });

const TIPOS = ["debug", "diseno", "codigo-multi", "frontend", "final", "codigo-acotado", "lectura", "mecanico"];

/** modelos.json que tocan los umbrales y las reglas del reparto. */
const MODELOS: [string, unknown][] = [
  ["perfil ahorro", { perfil: "ahorro" }],
  ["perfil agresivo", { perfil: "agresivo" }],
  ["perfil rendimiento y reserva", { perfil: "rendimiento", reserva: 0.3 }],
  ["reserva por ventana y reserva_lider", { reserva: { "5h": 0.85, "7d": 0.4 }, reserva_lider: 0.2 }],
  ["topes_uso", { topes_uso: { google: 50, "google:gemini": 5, openai: 90 } }],
  ["excluir y efforts_permitidos", { excluir: ["opus", "Gemini-3.8-flash", "dsh:*"], efforts_permitidos: { sonnet: ["low", "medium"], haiku: ["max"] } }],
  ["efforts_permitidos vacío", { efforts_permitidos: { opus: [] } }],
  ["uso_por_modelo, tipos_finales y sin_cupo", { sin_cupo: "esperar", uso_por_modelo: { "claude-haiku": "poco_importante", sonnet: "solo_final" }, tipos_finales: ["final", "debug"] }],
  ["calidad, mínimos y calidad_effort", { calidad: { haiku: 95, "dsh:ollama/*": 80, opus: 10.5 }, minimo_por_tipo: { lectura: 90, debug: "opus" }, calidad_effort: { haiku: { low: 50, max: 99 } } }],
  ["calidad en unidades de AA", { calidad_unidades: "aa", calidad: { haiku: 50.5 }, minimo_por_tipo: { mecanico: 45.5 } }],
  ["locales, llena, peso_costo y agy_min_libre_5h", { locales: [{ id: "ollama:qwen3:8b", nombre: "Qwen local" }, { id: "ollama:raro" }], llena: 0.5, peso_costo: 30.5, agy_min_libre_5h: 0.95 }],
  ["agy_min_libre_tipos y preferido_por_tipo", { agy_min_libre_tipos: ["lectura"], agy_min_libre_5h: 0.95, preferido_por_tipo: { "lec*": "opus" } }],
  ["grupo vencido y gemini.sin_claude", { grupos_hasta: { "claude-gpt": "2026-10-25" }, gemini: { sin_claude: "fallar" } }],
  ["inválido: reserva", { reserva: 2 }],
  ["inválido: topes_uso con float", { topes_uso: { google: 50.0 } }],
  ["inválido: perfil", { perfil: "x", excluir: "opus" }],
  ["inválido: effort desconocido", { efforts_permitidos: { opus: ["ultra"] } }],
  ["no es un objeto", [1, 2]],
];

const casosModelos: Caso[] = MODELOS.flatMap(([nombre, modelos], i) => {
  const o: Opciones = { modelos, cupos: i % 2 ? CUPOS_RAROS : CUPOS };
  const d = nombre === "perfil ahorro" ? divergePolitica : (c: Caso) => c;
  return [
    d(rp(`modelos.json (${nombre}): --tipo lectura --json`, ["--tipo", "lectura", "--json"], 0, o)),
    d(rp(`modelos.json (${nombre}): --tipo debug --explicar`, ["--tipo", "debug", "--explicar"], 0, o)),
    rp(`modelos.json (${nombre}): --resumen`, ["--resumen"], 0, o),
    rp(`modelos.json (${nombre}): --tabla --json`, ["--tabla", "--json"], 0, o),
  ];
});

/** Un `agy` falso que contesta /quota (Gemini a medias, Claude por Google sin cupo). */
const agyFalso = (c: Contexto) => {
  const quota = {
    command: {
      data: {
        groups: [
          { name: "Gemini Flash", buckets: [{ window: "5h", remaining_fraction: 0.45, reset_time: "2026-10-26T15:00:00Z" }, { window: "weekly", remaining_fraction: 1, reset_time: "2026-10-30T00:00:00Z" }] },
          { name: "Claude and GPT", buckets: [{ window: "5h", remaining_fraction: 0, reset_time: "2026-10-26T13:00:00Z" }] },
          { name: "Gemini 4 Argon", buckets: [{ window: "weekly", remaining_fraction: 0.875, reset_time: "2026-10-31T00:00:00Z" }] },
        ],
      },
    },
  };
  escribir(path.join(c.raiz, "shim", "agy"), `#!/bin/sh\ncat <<'J'\n${JSON.stringify(quota)}\nJ\n`, 0o755);
};

/** Lo que deja el statusline de Claude y el uso.json de hilos (para leer el cupo sin REPARTO_CUPOS_FIJOS). */
const statusline = (c: Contexto) => {
  const sl = path.join(c.estado, "statusline");
  escribir(path.join(sl, "a.json"), { ts: 1793000000, rate_limits: { five_hour: { used_percentage: 37.5, resets_at: 1793020000 }, seven_day: { used_percentage: 61, resets_at: 1793300000 } } });
  escribir(path.join(sl, "b.json"), { ts: 1793005000, config_dir: path.join(c.home, "otra"), rate_limits: { five_hour: { used_percentage: 80, resets_at: 1793020000 } } });
  escribir(path.join(sl, "historial.jsonl"), '{"ts":1793001000,"h5":40,"h5_reset":1793021000,"sem":62.25,"sem_reset":1793300000}\n\n{"ts":1,"h5":99}\n');
  escribir(path.join(c.estado, "hilos", "uso.json"), { ts: 1793002000, five_hour: { pct: 12, resets_at: 1793019000 } });
};
/** Un cuentas.json con la cuenta "trabajo" de Claude como la preferida (la de siempre queda sin elegir). */
const conPreferida: Pick<Opciones, "preparar" | "env"> = {
  preparar: (c) => escribir(path.join(c.estado, "cuentas.json"), { version: 1, cuentas: [{ id: "trabajo", proveedor: "claude", nombre: "Trabajo" }], preferidas: { claude: "trabajo" } }),
  env: (c) => ({ TRAMA_CUENTAS: path.join(c.estado, "cuentas.json"), TRAMA_CUENTAS_HOME: c.home }),
};
const vivo = { REPARTO_CUPOS_FIJOS: "", REPARTO_AGY: "0" };
/** Sólo en el TS (2026-12-24): cada lectura nueva del cupo queda anotada para medir el gasto por tipo. */
const HISTORIAL_CUPOS = /^cupos-historial\.jsonl$/;

/** Claude casi lleno y Claude por Google casi vacío (agy gana), y al revés (Claude gana). */
const CUPOS_AGY_LIBRE = {
  ...CUPOS,
  suscripciones: [
    { id: "claude", nombre: "Claude", proveedor: "claude", cuenta: "claude", ventanas: [w("5h", 0.2, "2026-10-26T14:00:00Z"), w("7d", 0.8, "2026-10-30T00:00:00Z")] },
    {
      ...CUPOS.suscripciones[1]!,
      grupos: [
        { id: "gemini", nombre: "Gemini", ventanas: [w("5h", 0.1, "2026-10-26T15:00:00Z"), w("7d", 0.3, "2026-10-29T00:00:00Z")] },
        { id: "claude-gpt", nombre: "Claude y GPT por Google", ventanas: [w("5h", 0.05, "2026-10-26T15:00:00Z"), w("7d", 0.1, "2026-10-29T00:00:00Z")] },
        { id: "gemini-4-argon", nombre: "Gemini 4 Argon", ventanas: [w("7d", 0.9, "2026-10-28T00:00:00Z")] },
      ],
    },
  ],
};
const CUPOS_AGY_POCO = {
  ...CUPOS_AGY_LIBRE,
  suscripciones: [
    CUPOS_AGY_LIBRE.suscripciones[0]!,
    { ...CUPOS_AGY_LIBRE.suscripciones[1]!, grupos: [{ id: "claude-gpt", nombre: "Claude y GPT por Google", ventanas: [w("5h", 0.2, "2026-10-26T15:00:00Z"), w("7d", 0.93, "2026-10-29T00:00:00Z")] }] },
  ],
};
/** Claude con la 5 h casi usada y la semana por reiniciar, y Claude por Google disponible (CTX-23): el TS ya no le salta la ventana de 5 h. */
const CUPOS_CLAUDE_5H_ALTA = {
  ...CUPOS_AGY_LIBRE,
  suscripciones: [
    { id: "claude", nombre: "Claude", proveedor: "claude", cuenta: "claude", ventanas: [w("5h", 0.9, "2026-10-26T15:00:00Z"), w("7d", 0.3, "2026-10-26T18:00:00Z")] },
    CUPOS_AGY_LIBRE.suscripciones[1]!,
  ],
};
/** Sólo en el TS (CTX-23): con Claude por agy el python salta la ventana de 5 h del Claude oficial en la urgencia; el TS la cuenta (la urgencia es el mínimo de las ventanas). */
const DIVERGE_URGENCIA_5H = "la urgencia del Claude oficial cuenta su ventana de 5 h aunque haya Claude por agy (sólo en el TS; reparto de python congelado). Los candidatos de Gemini 4 Hydrogen también son sólo del TS";
const divergeUrgencia5h = (c: Caso): Caso => ({ ...c, divergenciaSalida: DIVERGE_URGENCIA_5H });
/** Estos casos necesitan los modelos de agy como candidatos (el arnés los apaga por defecto con REPARTO_AGY=0). */
const conAgy = (o: Opciones): Opciones => ({ ...o, env: { REPARTO_AGY: "1", ...((o.env as Record<string, string> | undefined) ?? {}) } });
const rs = (nombre: string, args: string[], rc: number, o: Opciones = {}): Caso => rp(nombre, args, rc, conAgy(o));
const rsPasos = (nombre: string, pasos: [string[], number][], o: Opciones = {}): Caso => rpPasos(nombre, pasos, conAgy(o));
const casosSustituir: Caso[] = [
  rs("--sustituir con agy más libre", ["--sustituir", "claude-sonnet-5-5", "--tipo", "codigo-acotado", "--effort", "high"], 0, { cupos: CUPOS_AGY_LIBRE }),
  rs("--sustituir --json con agy más libre", ["--sustituir", "claude-opus-5-5", "--json"], 0, { cupos: CUPOS_AGY_LIBRE }),
  rs("--sustituir sin tipo ni effort (el del tipo)", ["--sustituir", "claude-sonnet-5-5"], 0, { cupos: CUPOS_AGY_LIBRE }),
  rs("--sustituir con Claude más libre", ["--sustituir", "claude-sonnet-5-5", "--effort", "medium"], 1, { cupos: CUPOS }),
  rs("--sustituir con agy casi lleno (semanal 93 %)", ["--sustituir", "claude-sonnet-5-5", "--effort", "medium", "--json"], 1, { cupos: CUPOS_AGY_POCO }),
  rs("--sustituir frontend queda en Claude (Skill)", ["--sustituir", "claude-sonnet-5-5", "--tipo", "frontend"], 1, { cupos: CUPOS_AGY_LIBRE }),
  rs("--sustituir diseno --json", ["--sustituir", "claude-opus-5-5", "--tipo", "diseno", "--json"], 1, { cupos: CUPOS_AGY_LIBRE }),
  rs("--sustituir xhigh no tiene effort equivalente", ["--sustituir", "claude-opus-5-5", "--effort", "xhigh"], 1, { cupos: CUPOS_AGY_LIBRE }),
  rs("--sustituir haiku no está por agy", ["--sustituir", "claude-haiku-5-5"], 1, { cupos: CUPOS_AGY_LIBRE }),
  rs("--sustituir un modelo que agy de esa cuenta no ofrece", ["--sustituir", "claude-sonnet-5-5", "--effort", "high"], 1, { cupos: { ...CUPOS_AGY_B, suscripciones: CUPOS_AGY_B.suscripciones.map((x, i) => (i === 0 ? CUPOS_AGY_LIBRE.suscripciones[0]! : x)) } }),
  rs("--sustituir con el grupo de agy agotado", ["--sustituir", "claude-sonnet-5-5", "--effort", "high"], 1, { cupos: CUPOS_AGY_LIBRE, preparar: (c) => escribir(path.join(c.estado, "agotado.json"), { "claude-gpt": { hasta: "2026-10-30T00:00:00Z" } }) }),
  rs("--sustituir con el reparto fijo", ["--sustituir", "claude-sonnet-5-5", "--effort", "high"], 1, { cupos: CUPOS_AGY_LIBRE, modelos: { version: 1, reparto: "fijo" } }),
  rs("--sustituir con el modelo excluido", ["--sustituir", "claude-sonnet-5-5", "--effort", "high"], 1, { cupos: CUPOS_AGY_LIBRE, modelos: { version: 1, excluir: ["agy:*"] } }),
  rs("--sustituir sin id", ["--sustituir"], 2),
  rs("--otro-camino de un agy:claude-*", ["--otro-camino", "agy:claude-sonnet-5-5-high"], 0, { cupos: CUPOS_AGY_POCO }),
  rs("--otro-camino --json", ["--otro-camino", "agy:claude-opus-5-5-medium", "--json"], 0),
  rs("--otro-camino de un Gemini no tiene", ["--otro-camino", "gemini-3.8-flash-high", "--json"], 1),
  rs("--otro-camino con el modelo excluido", ["--otro-camino", "agy:claude-sonnet-5-5-low"], 1, { modelos: { version: 1, excluir: ["sonnet"] } }),
  rs("--otro-camino con el effort apagado en Claude", ["--otro-camino", "agy:claude-sonnet-5-5-high", "--json"], 1, { modelos: { version: 1, efforts_permitidos: { sonnet: ["low"] } } }),
  rs("--otro-camino con el effort permitido en Claude", ["--otro-camino", "agy:claude-sonnet-5-5-high", "--json"], 0, { modelos: { version: 1, efforts_permitidos: { sonnet: ["low", "high"] } } }),
  rs("--otro-camino con el Claude oficial agotado", ["--otro-camino", "agy:claude-sonnet-5-5-high"], 1, { preparar: (c) => escribir(path.join(c.estado, "agotado.json"), { "claude-oficial": { hasta: "2026-10-30T00:00:00Z" } }) }),
  rs("--otro-camino con la reserva del líder no lo frena", ["--otro-camino", "agy:claude-opus-5-5-high"], 0, { modelos: { version: 1, reserva_lider: 0.6 } }),
  rs("--otro-camino sin id", ["--otro-camino"], 2),
  rs("--sustituir con un argumento de más", ["--sustituir", "claude-sonnet-5-5", "--zzz"], 2),
  rsPasos("--sustituir --registrar anota la sustitución", [
    [["--sustituir", "claude-sonnet-5-5", "--effort", "high", "--registrar"], 0],
    [["--sustituir", "claude-opus-5-5", "--tipo", "debug", "--registrar", "--json"], 0],
    [["--sustituir", "claude-haiku-5-5", "--registrar"], 1],
  ], { cupos: CUPOS_AGY_LIBRE }),
  divergeHydrogen(rs("--resumen con el camino de hoy: agy gana", ["--resumen"], 0, { cupos: CUPOS_AGY_LIBRE })),
  divergeHydrogen(rs("--resumen con el camino de hoy: agy casi lleno", ["--resumen"], 0, { cupos: CUPOS_AGY_POCO })),
  divergeHydrogen(rs("--resumen con los gratis de OpenCode agotados", ["--resumen"], 0, { cupos: CUPOS_AGY_LIBRE, preparar: (c) => escribir(path.join(c.estado, "agotado.json"), { "opencode-free": { hasta: "2026-10-27T00:00:00Z" } }) })),
  divergeHydrogen(rs("--resumen con opus excluido: el camino de hoy no lo nombra", ["--resumen"], 0, { cupos: CUPOS_AGY_LIBRE, modelos: { version: 1, excluir: ["opus"] } })),
  divergeHydrogen(rs("--resumen sin OpenCode", ["--resumen"], 0, { cupos: CUPOS_AGY_LIBRE, env: { REPARTO_OPENCODE: "0" } })),
  ...["mecanico", "lectura", "codigo-acotado"].map((t) => divergeHydrogen(rs(`--tipo ${t} con chequeo ofrece primero los gratis de OpenCode`, ["--tipo", t, "--json"], 0, { cupos: CUPOS_AGY_LIBRE, env: { REPARTO_CON_CHEQUEO: "1" } }))),
  divergeHydrogen(rs("--tipo mecanico con chequeo y el límite gratis agotado", ["--tipo", "mecanico"], 0, { env: { REPARTO_CON_CHEQUEO: "1" }, preparar: (c) => escribir(path.join(c.estado, "agotado.json"), { "opencode-free": { hasta: "2026-10-27T00:00:00Z" } }) })),
  ...["codigo-acotado", "lectura"].map((t) => divergeUrgencia5h(rs(`--tipo ${t} con la 5 h de Claude casi usada y Claude por agy: la 5 h cuenta en la urgencia`, ["--tipo", t, "--json"], 0, { cupos: CUPOS_CLAUDE_5H_ALTA }))),
  rs("--tipo lectura con chequeo y --mismo-proveedor no cambia", ["--tipo", "lectura", "--mismo-proveedor", "claude"], 0, { env: { REPARTO_CON_CHEQUEO: "1" } }),
];

const casosReparto0: Caso[] = [
  // ayuda y errores de uso
  rp("sin argumentos", [], 2),
  rp("--help", ["--help"], 2),
  rp("opción desconocida", ["--zzz"], 2),
  rp("--tipo sin tipo", ["--tipo"], 2),
  rp("--horas sin valor", ["--tipo", "lectura", "--horas"], 2),
  rp("--mismo-proveedor inválido", ["--mismo-proveedor", "x", "--tipo", "lectura"], 2),

  // los modelos de agy dependen de la cuenta: sólo se elige entre los que la cuenta ofrece
  rp("agy de otra cuenta: --tabla", ["--tabla"], 0, { cupos: CUPOS_AGY_B }),
  rp("agy de otra cuenta: --tabla --json", ["--tabla", "--json"], 0, { cupos: CUPOS_AGY_B }),
  ...["lectura", "codigo-acotado", "debug"].map((t) => (t === "codigo-acotado" ? divergePreferido : (c: Caso) => c)(rp(`agy de otra cuenta: --tipo ${t} --explicar`, ["--tipo", t, "--explicar"], 0, { cupos: CUPOS_AGY_B, env: { REPARTO_NO_DISPONIBLE: "claude-*" } }))),
  rp("agy de otra cuenta: --resumen", ["--resumen"], 0, { cupos: CUPOS_AGY_B }),
  rp("agy de otra cuenta: --agotar de un modelo que la tabla no conoce", ["--agotar", "agy:claude-sonnet-4-6-thinking"], 0, { cupos: CUPOS_AGY_B }),
  rp("agy de otra cuenta: --resolver", ["--resolver", "agy:claude-sonnet-4-6-thinking", "--json"], 0),
  rpPasos("agy de otra cuenta: un modelo que agy rechazó se enfría y no se vuelve a elegir", [
    [["--enfriar", "agy:claude-opus-4-6-thinking"], 0],
    [["--tabla"], 0],
  ], { cupos: CUPOS_AGY_B }),
  rp("--agy-modelos", ["--agy-modelos"], 0, { env: { REPARTO_AGY_MODELOS_FIJO: AGY_B } }),
  rp("--agy-modelos --json con ids", ["--agy-modelos", "--json"], 0, { env: { REPARTO_AGY_MODELOS_FIJO: AGY_B } }),
  rp("--agy-modelos --json con sólo nombres", ["--agy-modelos", "--json"], 0, { env: { REPARTO_AGY_MODELOS_FIJO: AGY_B_NOMBRES } }),
  rp("--agy-modelos --refrescar", ["--agy-modelos", "--refrescar"], 0, { env: { REPARTO_AGY_MODELOS_FIJO: AGY_B } }),
  rp("--agy-modelos sin lista", ["--agy-modelos"], 1, { env: { REPARTO_AGY_MODELOS_FIJO: "Fetching available models...\n" } }),
  rp("--agy-modelos --cuenta que no es de Google", ["--agy-modelos", "--cuenta", "nada"], 2, { env: { REPARTO_AGY_MODELOS_FIJO: AGY_B } }),

  // --resumen
  rp("--resumen", ["--resumen"], 0),
  rp("--resumen --json", ["--resumen", "--json"], 0),
  rp("--resumen con agotados y enfriados", ["--resumen"], 0, { preparar: conMarcas }),
  rp("--resumen --json con cupos raros", ["--resumen", "--json"], 0, { cupos: CUPOS_RAROS }),
  rp("--resumen sin caché de AA (sólo el suplemento)", ["--resumen"], 0, { env: (c) => ({ REPARTO_AA: path.join(c.aux, "no-hay-aa.json") }) }),

  // elección por tipo
  ...TIPOS.map((t) => (TIPOS_DIVERGENTES.includes(t) ? divergePolitica : (c: Caso) => c)(rp(`--tipo ${t} --json`, ["--tipo", t, "--json"], 0))),
  ...TIPOS.map((t) => (TIPOS_DIVERGENTES.includes(t) ? divergePolitica : t === "codigo-acotado" ? divergePreferido : (c: Caso) => c)(rp(`--tipo ${t} (texto)`, ["--tipo", t], 0, { cupos: CUPOS_RAROS }))),
  rp("--tipo final --explicar", ["--tipo", "final", "--explicar"], 0),
  // pa dice qué no sirve ahora (plugin de agy sin cargar, un Claude con el límite a la vista): reparto lo saltea y da el siguiente.
  rp("REPARTO_NO_DISPONIBLE: agy y gemini fuera (--tipo codigo-acotado --json)", ["--tipo", "codigo-acotado", "--json"], 0, { env: { REPARTO_NO_DISPONIBLE: "agy:*, gemini-*" } }),
  divergePreferido(rp("REPARTO_NO_DISPONIBLE: claude oficial fuera (--tipo codigo-acotado --explicar)", ["--tipo", "codigo-acotado", "--explicar"], 0, { env: { REPARTO_NO_DISPONIBLE: "claude-*" } })),
  rp("REPARTO_NO_DISPONIBLE: dsh y locales fuera (--tipo lectura --json)", ["--tipo", "lectura", "--json"], 0, { env: { REPARTO_NO_DISPONIBLE: "dsh:*,ollama:*,opencode:*" } }),
  rp("--tipo codigo-multi --explicar con cupos raros", ["--tipo", "codigo-multi", "--explicar"], 0, { cupos: CUPOS_RAROS }),
  rp("--tipo desconocido", ["--tipo", "raro", "--json"], 0),
  divergePolitica(rp("--tipo con eñe y mayúsculas", ["--tipo", "Diseño"], 0)),
  rp("--tipo --mismo-proveedor google", ["--tipo", "lectura", "--mismo-proveedor", "google", "--json"], 0),
  rp("--tipo --mismo-proveedor claude --explicar", ["--tipo", "lectura", "--mismo-proveedor", "claude", "--explicar"], 0),
  rp("--tipo --cuenta trabajo", ["--tipo", "debug", "--cuenta", "trabajo", "--json"], 0, { cupos: CUPOS_RAROS }),
  // la cuenta preferida (`cuentas preferir`): la única que se reparte; la otra sólo va con --cuenta
  rp("preferida: --tipo con la cuenta de Claude elegida", ["--tipo", "debug", "--json"], 0, { cupos: CUPOS_RAROS, ...conPreferida }),
  rp("preferida: --tipo --explicar", ["--tipo", "lectura", "--explicar"], 0, { cupos: CUPOS_RAROS, ...conPreferida }),
  rp("preferida: --tipo --cuenta pisa la elegida", ["--tipo", "debug", "--cuenta", "claude", "--json"], 0, { cupos: CUPOS_RAROS, ...conPreferida }),
  rp("preferida: --tipo --mismo-proveedor claude", ["--tipo", "lectura", "--mismo-proveedor", "claude", "--json"], 0, { cupos: CUPOS_RAROS, ...conPreferida }),
  rp("preferida: --cuenta-para claude", ["--cuenta-para", "claude-haiku-5-5", "--json"], 0, { cupos: CUPOS_RAROS, ...conPreferida }),
  rp("preferida: --cuenta-para sin elegir sigue siendo la de siempre", ["--cuenta-para", "claude-haiku-5-5", "--json"], 0, { cupos: CUPOS_RAROS }),
  rp("--tipo con agotados, enfriados y plan", ["--tipo", "lectura", "--json"], 0, { preparar: conMarcas }),
  rp("--tipo --explicar con agotados, enfriados y plan", ["--tipo", "debug", "--explicar"], 0, { preparar: conMarcas }),
  rp("--tipo con el plan en otra zona horaria (cambio de hora)", ["--tipo", "codigo-multi", "--json"], 0, { preparar: conMarcas, env: { TZ: "Europe/Madrid" } }),
  rp("reparto fijo", ["--tipo", "lectura", "--json"], 0, { modelos: { reparto: "fijo", workers: { lectura: { modelo: "claude-opus-5-5", effort: "max" } } } }),
  rp("plan Go de OpenCode", ["--tipo", "codigo-acotado", "--json"], 0, {
    modelos: { opencode_plan: "go" },
    env: { REPARTO_GO_TABLA: GO_TABLA, REPARTO_OPENCODE_FIJO: JSON.stringify(["opencode/big-pickle", "opencode-go/kimi-k3.1-pro", "opencode-go/minimax-m3", "opencode-go/claude-haiku-5-5"]) },
  }),
  rp("plan Go de OpenCode: --tabla", ["--tabla"], 0, {
    modelos: { opencode_plan: "go-plus" },
    env: { REPARTO_GO_TABLA: GO_TABLA, REPARTO_OPENCODE_FIJO: JSON.stringify(["opencode-go/kimi-k3.1-pro", "opencode-go/minimax-m3"]) },
  }),
  rp("NVIDIA NIM con key: --tabla", ["--tabla"], 0, { env: { NVIDIA_API_KEY: "clave-de-mentira", TRAMA_CLAVES: "/no/existe" }, modelos: { nvidia_modelos: ["deepseek-ai/deepseek-v4.1-flash", "otro/modelo-x"] } }),
  rp("NVIDIA NIM sin key: --tabla", ["--tabla"], 0, { env: { NVIDIA_API_KEY: "", TRAMA_CLAVES: "/no/existe" } }),
  rpPasos("REPARTO_RESERVAR anota la asignación y la siguiente la cuenta como carga", [[["--tipo", "lectura"], 0], [["--tipo", "lectura", "--json"], 0]], { env: { REPARTO_RESERVAR: "1", REPARTO_CARGA_FIJA: "" } }),

  // cupos
  rp("--cupos", ["--cupos"], 0),
  rp("--cupos --json", ["--cupos", "--json"], 0),
  rp("--cupos --json con agotados", ["--cupos", "--json"], 0, { cupos: CUPOS_RAROS, preparar: conMarcas }),
  rp("--cupos del statusline y uso.json", ["--cupos", "--json"], 0, { preparar: statusline, env: vivo, estadoIgnorar: [HISTORIAL_CUPOS] }),
  rp("--tipo con cupos del statusline", ["--tipo", "codigo-acotado", "--explicar"], 0, { preparar: statusline, env: vivo, estadoIgnorar: [HISTORIAL_CUPOS] }),
  rp("--cupos con agy (quota)", ["--cupos"], 0, { preparar: (c) => (statusline(c), agyFalso(c)), env: { REPARTO_CUPOS_FIJOS: "" }, estadoIgnorar: [HISTORIAL_CUPOS, /^quota\.json$/] }),
  rp("--tipo con agy sin cupo de Claude por Google", ["--tipo", "debug", "--json"], 0, { preparar: (c) => (statusline(c), agyFalso(c)), env: { REPARTO_CUPOS_FIJOS: "" }, estadoIgnorar: [HISTORIAL_CUPOS, /^quota\.json$/] }),
  rp("cupos fijos que no existen", ["--tipo", "lectura"], 1, { env: (c) => ({ REPARTO_CUPOS_FIJOS: path.join(c.aux, "no-hay.json") }) }),

  // enfriamiento
  rpPasos(
    "enfriar, preguntar, elegir y olvidar",
    [
      [["--enfriar", "Opencode:opencode/big-pickle"], 0],
      [["--enfriado", "opencode:opencode/big-pickle"], 0],
      [["--tipo", "lectura", "--json"], 0],
      [["--enfriar", "dsh:deepseek/deepseek-v4-flash", "--horas", "2.5"], 0],
      [["--tabla", "--json"], 0],
      [["--olvidar-agotados"], 0],
      [["--enfriado", "opencode:opencode/big-pickle"], 1],
    ],
  ),
  rp("--enfriar con --horas 0", ["--enfriar", "x", "--horas", "0"], 2),
  rp("--enfriar con --horas no numérico", ["--enfriar", "x", "--horas", "mucho"], 2),
  rp("--enfriar sin id", ["--enfriar", " "], 2),
  rp("--enfriado de una marca vencida", ["--enfriado", "pasado"], 1, { preparar: conMarcas }),
  rp("--enfriado con fracción de segundo", ["--enfriado", "dsh:deepseek/deepseek-v4-flash"], 0, { preparar: conMarcas }),

  // agotados
  rpPasos("agotar y ver los cupos", [
    [["--agotar", "claude-opus-5-5"], 0],
    [["--agotar", "agy:claude-opus-5-5-high"], 0],
    [["--agotar", "gemini-4-argon-high", "--hasta", "2026-10-27T10:00:00Z"], 0],
    [["--agotar", "opencode:opencode-go/glm-5"], 0],
    [["--agotar", "dsh:ollama/qwen3:8b"], 0],
    [["--cupos", "--json"], 0],
    [["--tipo", "lectura", "--explicar"], 0],
  ]),
  rp("--agotar con --cuenta", ["--agotar", "claude-opus-5-5", "--cuenta", "trabajo"], 0, { cupos: CUPOS_RAROS }),
  rp("--agotar codex", ["--agotar", "codex:gpt-6-luna-high"], 0, { cupos: CUPOS_RAROS }),
  rp("--agotar algo que no tiene cupo", ["--agotar", "foo"], 1),
  rp("--agotar con --hasta mal", ["--agotar", "claude-opus-5-5", "--hasta", "mal"], 2),

  // plan
  rp("--plan", ["--plan"], 0),
  rp("--plan --json con plan guardado", ["--plan", "--json"], 0, { preparar: conMarcas }),
  rpPasos("--plan: ausente, presente, gastar-hoy y borrar", [
    [["--plan", "ausente", "2026-10-27,2026-10-28"], 0],
    [["--plan", "ausente", "hoy,mañana", "--json"], 0],
    [["--plan", "presente", "2026-10-27"], 0],
    [["--plan", "gastar-hoy"], 0],
    [["--tipo", "lectura", "--json"], 0],
    [["--plan", "ahorrar-hoy", "--json"], 0],
    [["--plan", "borrar"], 0],
  ]),
  rp("--plan ausente en el pasado", ["--plan", "ausente", "2025-01-01"], 2),
  rp("--plan ausente con rango largo", ["--plan", "ausente", "2026-10-27..2026-12-30"], 2),
  rp("--plan ausente con fecha mala", ["--plan", "ausente", "mañana..2026-10-30"], 2),
  rp("--plan desconocido", ["--plan", "zzz"], 2),

  // las demás consultas
  rp("--tabla", ["--tabla"], 0),
  rp("--tabla --json con cupos raros", ["--tabla", "--json"], 0, { cupos: CUPOS_RAROS }),
  // Sin el suplemento: con él, el TS elige como «entrada de AA» la de la API aunque el suplemento (escala vieja) traiga una cifra más alta
  // (API > suplemento, `tests/reparto-aa-completo.test.ts`) y el python congelado elige la más alta. Lo que no se compara acá: esa precedencia.
  // Y sin Fable 5.1 en la caché: el TS le presta su dato a Fable 5.2 (hereda del anterior, `tests/claude-actual.test.ts`) y el python no.
  rp("--aa-diag", ["--aa-diag"], 0, { preparar: aaSinFable, env: envAaSinFable }),
  rp("--aa-diag --json", ["--aa-diag", "--json"], 0, { preparar: aaSinFable, env: envAaSinFable }),
  rp("--aa-diag sin caché de AA", ["--aa-diag"], 0, { env: { REPARTO_AA: "0" } }),
  rp("--resolver claude", ["--resolver", "claude-opus-5-5"], 0),
  rp("--resolver agy --json", ["--resolver", "agy:gpt-oss-120b-medium", "--json"], 0),
  rp("--resolver codex --json", ["--resolver", "codex:gpt-6-luna-high", "--json"], 0),
  rp("--resolver dsh --json", ["--resolver", "dsh:ollama/qwen3:8b", "--json"], 0),
  rp("--resolver opencode --json", ["--resolver", "opencode:opencode/big-pickle", "--json"], 0),
  rp("--resolver desconocido", ["--resolver", "x"], 1),
  rp("--excluido no", ["--excluido", "claude-opus-5-5"], 1),
  rp("--excluido sí", ["--excluido", "claude-opus-5-5"], 0, { modelos: { excluir: ["opus"] } }),
  rp("--cuenta-para claude", ["--cuenta-para", "claude-haiku-5-5", "--json"], 0, { cupos: CUPOS_RAROS }),
  rp("--cuenta-para agy", ["--cuenta-para", "agy:claude-opus-5-5-high"], 0, { cupos: CUPOS_RAROS, preparar: conMarcas }),
  rp("--cuenta-para codex", ["--cuenta-para", "codex:gpt-6-luna-high", "--json"], 0),
  rp("--cuenta-para algo sin cuenta", ["--cuenta-para", "x"], 1),

  // OpenCode cortó: el límite gratis por stdin, y el sondeo a mano
  rpStdin("--opencode-limite con el límite gratis", "Error: Free usage limit reached. Connect a provider or subscribe to OpenCode Go.\n", 0),
  rpStdin("--opencode-limite con retrying in N", "Free usage exceeded, retrying in 90m\n", 0),
  rpStdin("--opencode-limite con provider.free-limit de la cuenta", "Internal error: {\"service\":\"session\",\"errorName\":\"provider.free-limit\"}\n", 0),
  rpStdin("--opencode-limite con un 429 no toca nada", "Too Many Requests: 429\n", 1),
  // el mismo corte contado por opencode en el worker ("usage limit"): agota el grupo 5 h y --resumen deja de ofrecerlo
  {
    herramienta: "reparto",
    nombre: "reparto: el corte de un worker de opencode (usage limit) agota el grupo y --resumen lo muestra SIN CUPO",
    pasos: [
      { args: ["--opencode-limite"], stdin: "OpenCode cortó por límite de uso (opencode:opencode/glm-5.3-flash-free). Esperá un rato, probá con otro modelo, o conectá tu cuenta.\n429: Usage limit reached\n", rc: 0 },
      { args: ["--resumen"], rc: 0 },
      { args: ["--tabla"], rc: 0 },
    ],
    preparar: preparar({}),
    env: entornoDe({}),
  },
  // un 429 de UN solo modelo (pa también dice "cortó por límite de uso") no agota el grupo: `-m a,b` sigue con el siguiente
  rpStdin("--opencode-limite con un 429 de un modelo no agota el grupo", "OpenCode cortó por límite de uso (opencode:opencode/beam-free).\n429: Rate limit exceeded\n", 1),
  rp("--sondear-opencode con el límite gratis", ["--sondear-opencode"], 0, { preparar: opencodeFalso("Error: Free usage limit reached.", true), env: conOpencodeFalso }),
  rp("--sondear-opencode que contesta no toca el grupo", ["--sondear-opencode"], 1, { preparar: opencodeFalso("OK", false), env: conOpencodeFalso }),
  rp("--sondear-opencode sin opencode", ["--sondear-opencode"], 2, { env: (c) => ({ HILOS_OPENCODE: path.join(c.aux, "no-hay-opencode") }) }),

  // sustituir un claude-* por el mismo modelo por agy (y el camino de hoy arriba del resumen)
  ...casosSustituir,

  // umbrales de modelos.json
  ...casosModelos,
];

/** Sólo en el TS (2026-11-19): Argon dejó de ser `solo_final` (cupo semanal aparte, con empuje cuando se pierde). Cambia `--explicar`: ya no sale la línea «Uso por modelo: gemini-4-argon → solo final» y el de un tipo final no nombra a Argon. */
const DIVERGE_ARGON = "Argon libre, sin solo_final (sólo en el TS; reparto de python congelado)";
/** Sólo en el TS (2026-11-19): `--resumen` le pone a Fable su propio «para qué sirve» (antes caía en «no gasta cupo de pago» y `--tabla` lo marca pago x2,5). */
const DIVERGE_FABLE_RESUMEN = "--resumen: Fable con su propio «para qué sirve», no «no gasta cupo de pago» (sólo en el TS)";
/** Sólo en el TS (2026-11-19): el bono del ritmo semanal va entero al más barato de su grupo y al resto en proporción al costo (Fable pierde puntos; en lectura Haiku le gana a Sonnet). */
const DIVERGE_RITMO_BARATO = "el bono del ritmo va al más barato del grupo (sólo en el TS; reparto de python congelado)";
/** Sólo en el TS (2026-11-22): con una marca de agotado, la ventana semanal conserva su reinicio medido (la marca no lo pisa con su hora), y ahí cambian el ritmo y el «vuelve en». */
const DIVERGE_MARCA_CONSERVA_REINICIO = "con una marca de agotado, el reinicio semanal medido no se pisa con la hora de la marca (sólo en el TS; reparto de python congelado)";
/** Los casos que cambian por esas reglas (comprobado caso por caso contra la salida de antes). */
const DIVERGEN_2026_11_19 = new Map<string, string>([
  ["--tipo con agotados, enfriados y plan", DIVERGE_MARCA_CONSERVA_REINICIO],
  ["--tipo con el plan en otra zona horaria (cambio de hora)", DIVERGE_MARCA_CONSERVA_REINICIO],
  ["--plan --json con plan guardado", DIVERGE_MARCA_CONSERVA_REINICIO],
  ["agy de otra cuenta: --tipo lectura --explicar", DIVERGE_ARGON],
  ["agy de otra cuenta: --tipo debug --explicar", DIVERGE_ARGON],
  ["agy de otra cuenta: --resumen", DIVERGE_FABLE_RESUMEN],
  ["--resumen", DIVERGE_FABLE_RESUMEN],
  ["--resumen --json", DIVERGE_FABLE_RESUMEN],
  ["--resumen con agotados y enfriados", DIVERGE_FABLE_RESUMEN],
  ["--resumen --json con cupos raros", DIVERGE_FABLE_RESUMEN],
  ["--resumen sin caché de AA (sólo el suplemento)", DIVERGE_FABLE_RESUMEN],
  ["--tipo final --explicar", DIVERGE_ARGON],
  ["--tipo codigo-multi --explicar con cupos raros", DIVERGE_ARGON],
  ["--tipo --mismo-proveedor claude --explicar", DIVERGE_ARGON],
  ["--tipo --cuenta trabajo", DIVERGE_RITMO_BARATO],
  ["preferida: --tipo con la cuenta de Claude elegida", DIVERGE_RITMO_BARATO],
  ["preferida: --tipo --explicar", `${DIVERGE_ARGON}; ${DIVERGE_RITMO_BARATO}`],
  ["preferida: --tipo --mismo-proveedor claude", DIVERGE_RITMO_BARATO],
  ["--tipo --explicar con agotados, enfriados y plan", DIVERGE_ARGON],
  ["--tipo con cupos del statusline", DIVERGE_ARGON],
  ["agotar y ver los cupos", DIVERGE_ARGON],
  ["--plan: ausente, presente, gastar-hoy y borrar", DIVERGE_RITMO_BARATO],
  ["modelos.json (perfil ahorro): --resumen", DIVERGE_FABLE_RESUMEN],
  ["modelos.json (perfil agresivo): --tipo debug --explicar", DIVERGE_ARGON],
  ["modelos.json (perfil agresivo): --resumen", DIVERGE_FABLE_RESUMEN],
  ["modelos.json (perfil rendimiento y reserva): --tipo debug --explicar", DIVERGE_ARGON],
  ["modelos.json (perfil rendimiento y reserva): --resumen", DIVERGE_FABLE_RESUMEN],
  ["modelos.json (reserva por ventana y reserva_lider): --tipo debug --explicar", DIVERGE_ARGON],
  ["modelos.json (reserva por ventana y reserva_lider): --resumen", DIVERGE_FABLE_RESUMEN],
  ["modelos.json (topes_uso): --tipo debug --explicar", DIVERGE_ARGON],
  ["modelos.json (topes_uso): --resumen", DIVERGE_FABLE_RESUMEN],
  ["modelos.json (excluir y efforts_permitidos): --tipo debug --explicar", DIVERGE_ARGON],
  ["modelos.json (excluir y efforts_permitidos): --resumen", DIVERGE_FABLE_RESUMEN],
  ["modelos.json (efforts_permitidos vacío): --tipo debug --explicar", DIVERGE_ARGON],
  ["modelos.json (efforts_permitidos vacío): --resumen", DIVERGE_FABLE_RESUMEN],
  ["modelos.json (uso_por_modelo, tipos_finales y sin_cupo): --tipo debug --explicar", DIVERGE_ARGON],
  ["modelos.json (uso_por_modelo, tipos_finales y sin_cupo): --resumen", DIVERGE_FABLE_RESUMEN],
  ["modelos.json (calidad, mínimos y calidad_effort): --tipo debug --explicar", DIVERGE_ARGON],
  ["modelos.json (calidad, mínimos y calidad_effort): --resumen", DIVERGE_FABLE_RESUMEN],
  ["modelos.json (calidad en unidades de AA): --tipo debug --explicar", DIVERGE_ARGON],
  ["modelos.json (calidad en unidades de AA): --resumen", DIVERGE_FABLE_RESUMEN],
  ["modelos.json (locales, llena, peso_costo y agy_min_libre_5h): --tipo debug --explicar", DIVERGE_ARGON],
  ["modelos.json (locales, llena, peso_costo y agy_min_libre_5h): --resumen", DIVERGE_FABLE_RESUMEN],
  ["modelos.json (agy_min_libre_tipos y preferido_por_tipo): --tipo debug --explicar", DIVERGE_ARGON],
  ["modelos.json (agy_min_libre_tipos y preferido_por_tipo): --resumen", DIVERGE_FABLE_RESUMEN],
  ["modelos.json (grupo vencido y gemini.sin_claude): --tipo debug --explicar", DIVERGE_ARGON],
  ["modelos.json (grupo vencido y gemini.sin_claude): --resumen", DIVERGE_FABLE_RESUMEN],
  ["modelos.json (inválido: reserva): --tipo debug --explicar", DIVERGE_ARGON],
  ["modelos.json (inválido: reserva): --resumen", DIVERGE_FABLE_RESUMEN],
  ["modelos.json (inválido: topes_uso con float): --tipo debug --explicar", DIVERGE_ARGON],
  ["modelos.json (inválido: topes_uso con float): --resumen", DIVERGE_FABLE_RESUMEN],
  ["modelos.json (inválido: perfil): --tipo debug --explicar", DIVERGE_ARGON],
  ["modelos.json (inválido: perfil): --resumen", DIVERGE_FABLE_RESUMEN],
  ["modelos.json (inválido: effort desconocido): --tipo debug --explicar", DIVERGE_ARGON],
  ["modelos.json (inválido: effort desconocido): --resumen", DIVERGE_FABLE_RESUMEN],
  ["modelos.json (no es un objeto): --tipo debug --explicar", DIVERGE_ARGON],
  ["modelos.json (no es un objeto): --resumen", DIVERGE_FABLE_RESUMEN],
]);

/** Sólo en el TS (2026-12-03): priorización por cuota (holgura 7d primero + presión progresiva 5h, sin aplastar semana recién reiniciada) y ChatGPT/Codex en ritmo y avisos. */
const DIVERGE_CUOTA_PRIORIDAD = "priorización por cuota (holgura real 7d/5h, presión 5h y ChatGPT/Codex en ritmo/avisos; sólo en el TS, python congelado)";
const DIVERGEN_2026_12_03 = new Set<string>([
  "--tipo debug --json",
  "--tipo final --json",
  "--tipo codigo-acotado --json",
  "--tipo lectura --json",
  "--tipo mecanico --json",
  "REPARTO_NO_DISPONIBLE: agy y gemini fuera (--tipo codigo-acotado --json)",
  "REPARTO_NO_DISPONIBLE: dsh y locales fuera (--tipo lectura --json)",
  "--tipo desconocido",
  "--tipo --mismo-proveedor google",
  "preferida: --tipo --cuenta pisa la elegida",
  "plan Go de OpenCode",
  "REPARTO_RESERVAR anota la asignación y la siguiente la cuenta como carga",
  "--tipo con agy sin cupo de Claude por Google",
  "--tipo lectura con chequeo y --mismo-proveedor no cambia",
  "modelos.json (perfil agresivo): --tipo lectura --json",
  "modelos.json (perfil rendimiento y reserva): --tipo lectura --json",
  "modelos.json (reserva por ventana y reserva_lider): --tipo lectura --json",
  "modelos.json (topes_uso): --tipo lectura --json",
  "modelos.json (excluir y efforts_permitidos): --tipo lectura --json",
  "modelos.json (efforts_permitidos vacío): --tipo lectura --json",
  "modelos.json (uso_por_modelo, tipos_finales y sin_cupo): --tipo lectura --json",
  "modelos.json (calidad, mínimos y calidad_effort): --tipo lectura --json",
  "modelos.json (calidad en unidades de AA): --tipo lectura --json",
  "modelos.json (locales, llena, peso_costo y agy_min_libre_5h): --tipo lectura --json",
  "modelos.json (agy_min_libre_tipos y preferido_por_tipo): --tipo lectura --json",
  "modelos.json (grupo vencido y gemini.sin_claude): --tipo lectura --json",
  "modelos.json (inválido: reserva): --tipo lectura --json",
  "modelos.json (inválido: topes_uso con float): --tipo lectura --json",
  "modelos.json (inválido: perfil): --tipo lectura --json",
  "modelos.json (inválido: effort desconocido): --tipo lectura --json",
  "modelos.json (no es un objeto): --tipo lectura --json",
]);

/** Sólo en el TS (2026-12-13): la ventana de 5 h no pesa y, llena con el reinicio a 2 h o menos, el elegido no cambia y sale en cola (`espera`); con los cupos raros (Claude 5 h al 100 %, vuelve en 2 h) ya no es «todo lleno». */
const DIVERGE_5H_SEMANAL = "5 h llena que vuelve pronto: mismo modelo en cola, y la 5 h fuera del puntaje (sólo en el TS; reparto de python congelado)";
const DIVERGEN_2026_12_13 = new Set<string>(["--tipo debug (texto)", "--tipo final (texto)", "--tipo lectura (texto)"]);

/** Sólo en el TS (2026-12-17): las marcas guardan `puesta`, `ventana` y `veces`, las asignaciones su `tipo`, y sólo la ventana que causó el corte vale llena (cupo-marca.ts, gasto-cupo.ts). */
const DIVERGE_CUPO_WORKERS = "marca de agotado con su hora y su ventana, y reserva de cupo por tipo (sólo en el TS; reparto de python congelado)";
const DIVERGEN_ESTADO_2026_12_17 = /^(--agotar |agotar y ver los cupos|agy de otra cuenta: --agotar|el corte de un worker de opencode|--opencode-limite con|--sondear-opencode con el límite|REPARTO_RESERVAR anota)/;
const DIVERGEN_SALIDA_2026_12_17 = /^(agotar y ver los cupos|--cupos --json con agotados|--sustituir con el grupo de agy agotado)/;
const conCupoWorkers = (c: Caso): Caso => {
  const nombre = c.nombre.replace(/^reparto: /, "");
  return {
    ...c,
    ...(DIVERGEN_ESTADO_2026_12_17.test(nombre) ? { divergenciaEstado: DIVERGE_CUPO_WORKERS } : {}),
    ...(DIVERGEN_SALIDA_2026_12_17.test(nombre) ? (c.pasos ? { divergenciaPasos: DIVERGE_CUPO_WORKERS } : { divergenciaSalida: DIVERGE_CUPO_WORKERS }) : {}),
  };
};

const DIVERGE_CUPO_MEJOR = "el cupo de Claude vale por la regla de la barra, no por la lectura más nueva: una terminal quieta no pisa el dato (sólo en el TS; reparto de python congelado)";
const DIVERGEN_2026_12_26 = new Set<string>(["--cupos del statusline y uso.json", "--cupos con agy (quota)"]);

/** Sólo en el TS (2026-11-11): `--tabla` suma a Fable 5.2 (`FAMILIAS`; no se elige solo, pero Ajustes lo muestra). El python congelado no lo conoce: los casos con `--tabla` no comparan stdout. */
const DIVERGE_FABLE = "--tabla suma claude-fable-5-2 (sólo en el TS; reparto de python congelado)";
const conTabla = (c: Caso): boolean => [c.args ?? [], ...(c.pasos ?? []).map((p) => p.args)].some((a) => a.includes("--tabla"));
export const casosReparto: Caso[] = casosReparto0.map(conCupoWorkers).map((c) => {
  if (c.divergenciaSalida) return c;
  if (conTabla(c)) return { ...c, divergenciaSalida: DIVERGE_FABLE };
  const nombre = c.nombre.replace(/^reparto: /, "");
  const d = DIVERGEN_2026_11_19.get(nombre) ?? (DIVERGEN_2026_12_03.has(nombre) ? DIVERGE_CUOTA_PRIORIDAD : DIVERGEN_2026_12_13.has(nombre) ? DIVERGE_5H_SEMANAL : DIVERGEN_2026_12_26.has(nombre) ? DIVERGE_CUPO_MEJOR : undefined);
  return d ? { ...c, divergenciaSalida: d } : c;
});
