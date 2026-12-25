// Qué modelos de OpenCode usan lo que les mandás para entrenar o mejorar el modelo. LA LISTA VIVE SÓLO ACÁ: la usan reparto, `pa`, los
// selectores y Ajustes («No usar modelos que entrenan con tus datos», clave `evitar_modelos_que_entrenan` de modelos.json).
// Fuente: las secciones «Privacy» de la documentación oficial (abajo), leídas el 25/12/2026. La lista cambia seguido: al actualizarla, cambiá
// también la fecha. Un modelo gratis que no figura en ninguna de las dos listas «no se sabe»: nunca se da por seguro.
// Puro, sin imports: lo comparten el main, la ventana, reparto y `pa`. Lo prueba tests/opencode-entrenan.test.ts.

export const CLAVE_ENTRENAN = "evitar_modelos_que_entrenan";
export const FECHA_ENTRENAN = "2026-12-25";
export const FUENTES_ENTRENAN = { zen: "https://opencode.ai/docs/zen/", go: "https://opencode.ai/docs/go/" } as const;

/** Zen: «collected data may be used to improve the model» (y los de NVIDIA, que registran el uso para mejorar sus productos). */
const ENTRENAN_ZEN = ["big-pickle", "tidepool-alpha-free", "iceman-free", "flint-v1.1-free", "nemotron-3.5-lightning-free", "nemotron-3.5-super-vl-free"];
/** Go: gratis «in exchange for permission to use your prompts and completions». */
const ENTRENAN_GO = ["iceman-contributor-free", "beam-contributor"];
/** Gratis de los que la página dice expresamente que no entrenan. */
const GRATIS_QUE_NO = ["deepseek-v4.1-flash-free", "hy4-flash-free", "muse-ember-1.1-free"];

export type Entrena = "entrena" | "no" | "nosabe";

/**
 * Lo que se sabe de un id (`opencode:opencode/x`, `opencode/x`, `opencode-go/x`, `dsh:opencode/x`…). `null`: no es un modelo de OpenCode.
 * De pago y fuera de las listas: «no» (la página dice que ninguno entrena salvo los que nombra). Gratis fuera de ellas: «nosabe».
 */
export function entrenaDe(id: string): Entrena | null {
  const m = id.trim().toLowerCase().replace(/^(?:opencode|dsh):/, "");
  const i = m.indexOf("/");
  const prov = m.slice(0, i);
  const modelo = m.slice(i + 1);
  // NVIDIA NIM con tu key: gratis, por el programa opencode, y sin nada dicho en la documentación de OpenCode.
  if (prov === "nvidia" && /^opencode:/i.test(id.trim())) return "nosabe";
  if (prov !== "opencode" && prov !== "opencode-go") return null;
  if ((prov === "opencode" ? ENTRENAN_ZEN : ENTRENAN_GO).includes(modelo)) return "entrena";
  if (modelo === "big-pickle" || modelo.endsWith("-free")) return GRATIS_QUE_NO.includes(modelo) ? "no" : "nosabe";
  return "no";
}

/** ¿Hay que sacarlo? Sólo con la clave prendida de forma explícita. */
export const filtrado = (id: string, prendido: unknown): boolean => prendido === true && entrenaDe(id) === "entrena";

// Dónde una regla de la persona nombra un modelo para USARLO. `excluir`, `calidad` y los topes nombran modelos sin usarlos.
const CLAVES_DE_REGLAS = ["lider", "workers", "preferido_por_tipo", "orquestacion", "cierre"];

/** Los modelos que entrenan que las reglas de modelos.json piden. */
export function usadosEnReglas(json: unknown): string[] {
  const vistos = new Set<string>();
  const mirar = (v: unknown): void => {
    if (typeof v === "string") {
      for (const x of v.split(",")) if (entrenaDe(x) === "entrena") vistos.add(x.trim());
    } else if (v && typeof v === "object") for (const x of Object.values(v)) mirar(x);
  };
  const o = (json && typeof json === "object" ? json : {}) as Record<string, unknown>;
  for (const k of CLAVES_DE_REGLAS) mirar(o[k]);
  return [...vistos];
}
