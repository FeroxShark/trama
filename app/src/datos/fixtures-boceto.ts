// `HILOS_VARIANTE=boceto` (capturas `calientes` y `mision`): los mismos datos que el boceto A de la ventana de la computadora
// (~/diseno/maquetas/trama-ventana-pc-2026-12), para mirar la app real al lado del dibujo: chats, workers, proyectos quietos y un chat
// con texto largo, lista, código, tabla y una pregunta abierta. Todo inventado.
import type { Hilo, Lider, Mensaje, Pregunta, RespuestaHilos, RespuestaLideres } from "./contrato";

const AHORA = Math.floor(Date.now() / 1000);
const MIN = 60;
const HORA = 3600;
const DIA = 86400;
// Que «8 min» no cambie a los pocos segundos de abrir.
const COLCHON = 40;

export const CHAT_BOCETO = "s-boc-toml";

const lider = (id: string, proyecto: string, nombre: string, hace: number, p: Partial<Lider> = {}): Lider => ({
  id,
  nombre,
  proyecto,
  inferido: proyecto,
  titulo: nombre,
  actividad: AHORA - hace,
  creado: AHORA - hace - HORA,
  cache_ttl_s: HORA,
  cache_vence: AHORA - hace,
  origen: "app",
  pid: null,
  vivo: false,
  ocupado: false,
  modelo: "claude-opus-5-5",
  effort: "medium",
  ...p,
});
const caliente = (queda: number, p: Partial<Lider> = {}): Partial<Lider> => ({ cache_vence: AHORA + queda * MIN + COLCHON, vivo: true, pid: 4501, ...p });
const frios = (proyecto: string, n: number, hace: number) => Array.from({ length: n }, (_, i) => lider(`s-boc-${proyecto}-${i}`, proyecto, `Chat anterior ${i + 1}`, hace + i * HORA));

export const PROYECTOS_BOCETO = ["atlas", "brote", "cantero", "cauce", "dominio", "linterna", "mosaico", "serenata", "telar"];

export const LIDERES_BOCETO: RespuestaLideres = {
  version: 1,
  lideres: [
    lider(CHAT_BOCETO, "atlas", "Migrar la config a TOML", MIN, caliente(8, { pide: true, espera: { motivo: "pide", desde: AHORA - 5 * MIN } })),
    lider("s-boc-buscador", "atlas", "Buscador nuevo del catálogo", 2 * MIN, caliente(58, { ocupado: true })),
    lider("s-boc-notas", "atlas", "Notas de la versión", 17 * MIN, caliente(43, { modelo: "claude-sonnet-5-5" })),
    lider("s-boc-banco", "cauce", "Conciliación bancaria", 3 * MIN, caliente(21, { ocupado: true, modelo: "claude-sonnet-5-5" })),
    lider("s-boc-riego", "brote", "Exportar calendario de riego", 40, { vivo: true, pid: 4502, ocupado: true, cache_ttl_s: null, cache_vence: null, modelo: "claude-sonnet-5-5" }),
    lider("s-boc-integrar", "brote", "Sensor de humedad", 3 * HORA),
    ...frios("atlas", 10, 5 * HORA),
    ...frios("cauce", 1, 6 * HORA),
    ...frios("general", 1, DIA),
    ...frios("cantero", 1, 20 * HORA),
    ...frios("mosaico", 2, 6 * DIA),
    ...frios("dominio", 1, 8 * DIA),
    ...frios("serenata", 1, 4 * DIA),
    ...frios("linterna", 1, 30 * DIA),
    ...frios("telar", 1, 12 * DIA),
  ],
};

const worker = (n: number, chat: string, proyecto: string, tarea: string, p: Partial<Hilo> = {}): Hilo => ({
  id: `20261223-1002${String(n).padStart(2, "0")}-${94000 + n}`,
  proyecto,
  tarea,
  inicio: AHORA - MIN,
  estado: "trabajando",
  modelo: "claude-sonnet-5-5",
  effort: "medium",
  origen: "jefe",
  jefe: chat,
  jefe_id: chat,
  sigue_de: null,
  en_cola: false,
  duracion_s: null,
  puesto: null,
  rama: null,
  commits: 0,
  decision: null,
  decision_nada: null,
  resultado: null,
  archivado: false,
  leer: false,
  cache_ttl_s: null,
  cache_vence: null,
  cache_frio: null,
  cache_modelo: null,
  ...p,
});

export const HILOS_BOCETO: RespuestaHilos = {
  version: 1,
  hilos: [
    worker(1, "s-boc-buscador", "atlas", "Medir plan de consultas", { inicio: AHORA - MIN, puesto: "1" }),
    worker(2, "s-boc-buscador", "atlas", "Auditar índices de tabla", { inicio: AHORA - 4 * MIN, puesto: "2" }),
    worker(3, "s-boc-buscador", "atlas", "Pruebas de la cola", { en_cola: true, cola_motivo: "Los 3 puestos ocupados" }),
    worker(4, "s-boc-banco", "cauce", "Buscar movimiento duplicado", { estado: "murio", inicio: AHORA - 5 * MIN, duracion_s: 3 * MIN, murio_en: AHORA - 2 * MIN }),
    worker(5, "s-boc-banco", "cauce", "Rediseñar la conciliación", { estado: "decision", inicio: AHORA - 9 * MIN, duracion_s: 6 * MIN, decision: "Cómo se muestran los duplicados" }),
    worker(6, "s-boc-integrar", "brote", "Calibrar el sensor", { estado: "listo", inicio: AHORA - 3 * HORA, duracion_s: 4 * MIN, rama: "pa/brote/sensor", commits: 2, resultado: "Hecho." }),
  ],
};

const logo = (fondo: string, tinta: string, forma: string) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><rect width='32' height='32' fill='${fondo}'/><g fill='none' stroke='${tinta}' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'>${forma}</g></svg>`)}`;
export const ICONOS_BOCETO: Record<string, string> = {
  atlas: logo("#2b2358", "#c3b4ff", "<circle cx='16' cy='16' r='8'/><path d='M16 5v6M16 21v6M5 16h6M21 16h6'/>"),
  cauce: logo("#0f3a45", "#8fdbe8", "<path d='M6 11q5-4 10 0t10 0M6 16q5-4 10 0t10 0M6 21q5-4 10 0t10 0'/>"),
  brote: logo("#173a1f", "#9be0a5", "<path d='M16 26V15M16 15c-6 0-9-3-9-8 6 0 9 3 9 8zm0 3c5 0 8-3 8-7-5 0-8 3-8 7z'/>"),
  cantero: logo("#1c3a22", "#b8e6b0", "<path d='M6 23l10-15 10 15z'/>"),
  mosaico: logo("#3a2b14", "#f0d29a", "<path d='M8 8h16v16H8zM16 8v16M8 16h16'/>"),
  dominio: logo("#14303f", "#9fd0ee", "<circle cx='16' cy='16' r='9'/><path d='M7 16h18M16 7c-5 6-5 12 0 18M16 7c5 6 5 12 0 18'/>"),
  serenata: logo("#3d1f33", "#f0b3d6", "<path d='M13 22V9l10-2v13'/><circle cx='10' cy='22' r='3'/><circle cx='20' cy='20' r='3'/>"),
  linterna: logo("#3a3214", "#f0dc8a", "<path d='M11 14l3-7h4l3 7zM16 14v10M11 25h10'/>"),
  telar: logo("#2f2a44", "#c9bfee", "<path d='M8 8h16v16H8zM8 14h16M14 14v10'/>"),
};

export const PREGUNTA_BOCETO: Pregunta[] = [
  {
    header: "YAML",
    question: "¿Hasta cuándo se sigue leyendo el YAML?",
    multiSelect: false,
    options: [
      { label: "Una versión más con las dos", description: "Nadie se entera, pero queda código para borrar después." },
      { label: "Cortar ya", description: "Más simple. Quien tenga YAML ve un error claro y cómo convertirlo." },
    ],
  },
];

const CODIGO = `export function leerConfig(carpeta: string): Config {
  const nueva = join(carpeta, "config.toml");
  if (existsSync(nueva)) return validar(parseToml(leer(nueva)));
  const vieja = join(carpeta, "config.yaml");
  if (!existsSync(vieja)) return porDefecto();
  const datos = validar(parseYaml(leer(vieja)));
  escribirAtomico(nueva, aToml(datos));
  return datos;
}`;

export function charlaBoceto(): Mensaje[] {
  const m = "claude-opus-5-5";
  const ts = (min: number) => new Date((AHORA - min * MIN) * 1000).toISOString();
  return [
    { i: 0, rol: "user", texto: "Migrá la config de YAML a TOML sin romperle nada a quien ya tiene la app instalada. Listo cuando arranque con las dos y los tests pasen.", herramientas: [], ts: ts(19), modelo: null },
    { i: 1, rol: "assistant", texto: "", herramientas: ["Bash: npm test", "Read: src/config/leer.ts", "Read: src/config/validar.ts", "Read: src/config/tipos.ts", "Read: src/app.ts", "Read: package.json", "Grep: config.yaml"], ts: ts(17), modelo: m },
    { i: 2, rol: "assistant", texto: `La configuración se lee en tres lugares y sólo uno revisa lo que entra. Antes de cambiar el formato junté la lectura en una sola función, así el soporte de los dos formatos vive en un punto y no en tres. Quien ya tiene la app instalada no tiene que hacer nada.\n\n- Si ya existe \`config.toml\`, se usa ese y no se toca nada más.\n- Si sólo está el YAML, se convierte al arrancar y queda una copia con \`.viejo\`.\n- Si el archivo viene roto, la app arranca con los valores de fábrica y lo avisa.\n\n\`\`\`ts\n${CODIGO}\n\`\`\``, herramientas: [], ts: ts(15), modelo: m },
    { i: 3, rol: "assistant", texto: "", herramientas: ["Edit: src/config/leer.ts", "Edit: src/app.ts", "Write: tests/config.test.ts", "Bash: npm test"], ts: ts(11), modelo: m },
    { i: 4, rol: "assistant", texto: "| Caso | Antes | Ahora |\n|---|---|---|\n| Instalación nueva | escribe YAML | escribe TOML |\n| Ya instalada | lee YAML | convierte una vez y guarda copia |\n| Archivo roto | no arrancaba | arranca y avisa |\n\nLa config nueva ya se lee de TOML y las pruebas pasan. Lo que no quise decidir solo es hasta cuándo se sigue leyendo el YAML.", herramientas: [], ts: ts(1), modelo: m },
  ];
}
