// La lista de proveedores para la pieza de Uso y su panel «Tus suscripciones»: cómo se llama cada uno, qué logo lleva, qué grupos de cupo son
// un límite de adentro y qué se sabe de quién entrena con los chats. SUMAR UN PROVEEDOR ES AGREGAR UNA ENTRADA ACÁ: la tira, el panel, el aviso
// de datos y sus pasos salen de esta lista, sin casos por proveedor en otro lado (lo prueba tests/panel-suscripciones.test.ts).
// Uno que no está en la lista igual se ve (con su nombre y un ícono genérico): sólo le falta lo que acá se dice de él.
//
// Los datos para entrenar salen del informe del 24/12/2026, con páginas oficiales leídas ese día. Trama NO puede leer ni cambiar ese ajuste en
// ningún proveedor: `entrena` dice cómo VIENE según su página, nunca cómo está. Sólo se afirma lo que `fuente` dice.
import type { ClaveSola } from "../i18n/index.ts";

/** De qué empresa es el dibujo del logo (src/hilo/Logos.tsx); sin él, la inicial del nombre en un círculo. */
export type LogoDe = "anthropic" | "google" | "openai" | "opencode";

export type DatosProveedor = {
  /** `prendido`: su página dice que viene encendido. `nosabe`: no dice cómo viene. `modelos`: depende del modelo; no hay un ajuste para marcar. */
  entrena: "prendido" | "nosabe" | "modelos";
  /** La página oficial de donde sale lo que se afirma. */
  fuente: string;
  /** Qué hacer, en orden. `cmd`: lo que se escribe, al final del paso. */
  pasos: readonly { texto: ClaveSola; cmd?: string }[];
  /** Dónde se apaga: la página del ajuste o, si es adentro de un programa, el comando para copiar. */
  enlace?: string;
  comando?: string;
  /** Algo más que conviene saber antes de tocarlo, también con cita en `fuente` o en los términos. */
  nota?: ClaveSola;
};

export type EntradaProveedor = {
  /** El nombre corto, el de la tira. */
  marca: string;
  logo?: LogoDe;
  /** Los grupos de cupo que son un límite de adentro de la suscripción; uno terminado en `:` vale por todos los que empiezan así. */
  adentro?: readonly string[];
  /** Se usa gratis y no publica un tope: sin porcentaje dice «libre». Cualquier otro sin porcentaje es «sin lectura». */
  sinTope?: boolean;
  /** Su programa no dice cuánto se usó: sin lectura no es una falla. */
  noInforma?: boolean;
  datos?: DatosProveedor;
};

export const PROVEEDORES_USO: Record<string, EntradaProveedor> = {
  claude: {
    marca: "Claude",
    logo: "anthropic",
    datos: {
      entrena: "nosabe",
      fuente: "https://code.claude.com/docs/en/data-usage",
      enlace: "https://claude.ai/settings/data-privacy-controls",
      pasos: [{ texto: "susc.d.abrir" }, { texto: "susc.d.claude" }, { texto: "susc.d.marcar" }],
    },
  },
  google: {
    marca: "Google",
    logo: "google",
    adentro: ["claude-gpt", "gemini-4-argon"],
    datos: {
      entrena: "prendido",
      fuente: "https://antigravity.google/terms",
      comando: "agy",
      pasos: [{ texto: "susc.d.terminal", cmd: "agy" }, { texto: "susc.d.adentro", cmd: "/config" }, { texto: "susc.d.google" }],
      nota: "susc.d.googleNota",
    },
  },
  chatgpt: {
    marca: "ChatGPT",
    logo: "openai",
    datos: {
      entrena: "prendido",
      fuente: "https://help.openai.com/en/articles/7730893-data-controls-in-chatgpt",
      enlace: "https://chatgpt.com/#settings/DataControls",
      pasos: [{ texto: "susc.d.abrir" }, { texto: "susc.d.chatgpt" }, { texto: "susc.d.marcar" }],
    },
  },
  opencode: {
    marca: "OpenCode",
    logo: "opencode",
    adentro: ["opencode:"],
    sinTope: true,
    datos: { entrena: "modelos", fuente: "https://opencode.ai/docs/zen/", pasos: [], nota: "susc.d.opencode" },
  },
  grok: {
    marca: "Grok",
    noInforma: true,
    datos: {
      entrena: "nosabe",
      fuente: "https://docs.grok.com/developers/faq/security",
      comando: "grok",
      pasos: [{ texto: "susc.d.terminal", cmd: "grok" }, { texto: "susc.d.adentro", cmd: "/privacy" }, { texto: "susc.d.grok" }],
    },
  },
  nvidia: { marca: "NVIDIA", sinTope: true },
};

const NADA: EntradaProveedor = { marca: "" };

export const entradaDe = (id: string): EntradaProveedor => (Object.hasOwn(PROVEEDORES_USO, id) ? PROVEEDORES_USO[id]! : NADA);

/** El nombre corto de un proveedor; uno que no está en la lista, el que traiga su suscripción. */
export const marcaDe = (id: string, siNo = id): string => entradaDe(id).marca || siNo;

export const esLimiteDeAdentro = (proveedor: string, grupo: string): boolean => (entradaDe(proveedor).adentro ?? []).some((x) => (x.endsWith(":") ? grupo.startsWith(x) : grupo === x));
