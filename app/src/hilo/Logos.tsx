// Los logos de las empresas de los modelos, para el menú del selector: SVG propios, de un solo color (`currentColor`: siguen al
// texto del tema, también en hover y en la fila elegida), sin red ni imágenes. El de Anthropic es su "A"; el de un modelo local
// es un hexágono con su cola, una marca genérica, no la de ninguna empresa.
import { useId } from "react";
import { Cpu } from "lucide-react";
import { t } from "../i18n";
import type { Empresa } from "./modelos";
import { logoDeModelo } from "../barra/marca-familia";

const A = { viewBox: "0 0 24 24", width: 14, height: 14, "aria-hidden": true, focusable: false, className: "logo-motor" } as const;
const TRAZO = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" } as const;

/** La «A» de Anthropic (caja 0 0 24 24): la usan su logo, la insignia de `agy` y la marca de Fable. */
export const TRAZO_ANTHROPIC =
  "M17.3041 3.541h-3.6718l6.696 16.918H24Zm-10.6082 0L0 20.459h3.7442l1.3693-3.5527h7.0052l1.3693 3.5527h3.7442L10.5363 3.541Zm-.3712 10.2232 2.2914-5.9456 2.2914 5.9456Z";

/** La «G» de Google en sus cuatro colores (caja 0 0 48 48); son los de la marca, no del tema. */
const G_GOOGLE: [string, string][] = [
  ["#ea4335", "M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"],
  ["#4285f4", "M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"],
  ["#fbbc05", "M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"],
  ["#34a853", "M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"],
];

/** Claude y GPT por el cupo de Google: la «G» grande y, abajo a la derecha, Anthropic chico (la máscara le abre lugar sobre cualquier fondo). */
function LogoAgy() {
  const id = useId();
  return (
    <svg {...A} viewBox="0 0 55 55" data-logo="agy">
      <mask id={id}>
        <path fill="#fff" d="M0 0h55v55H0z" />
        <circle cx="42" cy="42" r="15.5" fill="#000" />
      </mask>
      <g mask={`url(#${id})`}>
        {G_GOOGLE.map(([color, d]) => (
          <path key={color} fill={color} d={d} />
        ))}
      </g>
      <circle cx="42" cy="42" r="13" fill="var(--texto)" />
      <path fill="var(--fondo)" transform="translate(31.8 31.8) scale(.85)" d={TRAZO_ANTHROPIC} />
    </svg>
  );
}

const LOGOS: Record<Empresa | "agy", () => React.ReactElement> = {
  agy: LogoAgy,
  anthropic: () => (
    <svg {...A}>
      <path fill="currentColor" d={TRAZO_ANTHROPIC} />
    </svg>
  ),
  // Gemini: su estrella de cuatro puntas; el de Google es el mismo (los modelos son de Gemini).
  google: () => (
    <svg {...A}>
      <path {...TRAZO} d="M12 2.5c.7 5.2 4.3 8.8 9.5 9.5-5.2.7-8.8 4.3-9.5 9.5-.7-5.2-4.3-8.8-9.5-9.5 5.2-.7 8.8-4.3 9.5-9.5Z" />
    </svg>
  ),
  local: () => (
    <svg {...A}>
      <path {...TRAZO} d="M12 2.5 20.2 7.25v9.5L12 21.5 3.8 16.75v-9.5Z" />
      <circle {...TRAZO} cx="12" cy="11.6" r="3.1" />
      <path {...TRAZO} d="m14.3 13.9 2.2 2.6" />
    </svg>
  ),
  // Ollama: la cabeza de una llama simplificada, con sus dos orejas.
  ollama: () => (
    <svg {...A}>
      <path {...TRAZO} d="M7.5 9.5V3.8m9 5.7V3.8M6 21v-6.2c0-3.2 2.7-5.3 6-5.3s6 2.1 6 5.3V21" />
      <circle cx="9.7" cy="13.2" r="0.9" fill="currentColor" />
      <circle cx="14.3" cy="13.2" r="0.9" fill="currentColor" />
    </svg>
  ),
  // DeepSeek Harness: un arnés (un marco con un cursor de terminal adentro), una marca genérica y no la de ninguna empresa.
  dsh: () => (
    <svg {...A}>
      <rect {...TRAZO} x="3" y="4" width="18" height="16" rx="3.5" />
      <path {...TRAZO} d="m7.8 9.5 3 2.5-3 2.5M13 14.8h3.4" />
    </svg>
  ),
  // OpenAI (Codex): su flor de seis lazos entrelazados, el mismo lazo girado cada 60°.
  openai: () => (
    <svg {...A}>
      {[0, 60, 120, 180, 240, 300].map((g) => (
        <path key={g} {...TRAZO} strokeWidth={1.7} d="M8.7 13.9V6.2a3.55 3.55 0 0 1 6.6-1.8" transform={`rotate(${g} 12 12)`} />
      ))}
    </svg>
  ),
  // OpenCode: un cuadrado con un corchete de terminal (`>_` abierto), una marca genérica y no la de la empresa.
  opencode: () => (
    <svg {...A}>
      <path {...TRAZO} d="M4 4h16v16H4Z M9 9h6v6H9Z" />
    </svg>
  ),
};

/** El logo de la empresa del modelo (o `agy`: Claude y GPT por el cupo de Google). Con `modelo`, manda lo que diga su id (`logoDeModelo`). */
export function Logo({ empresa, modelo }: { empresa: Empresa | "agy"; modelo?: string }) {
  const L = LOGOS[logoDeModelo(modelo) ?? empresa];
  return <L />;
}

/** El chip de "corre en la GPU de esta máquina", junto al nombre de un modelo local. */
export const ChipLocal = () => (
  <span className="loc" data-tip={t("modelo.localTip")}>
    <Cpu size={13} strokeWidth={1.8} aria-hidden="true" />
  </span>
);

/**
 * El logo de una suscripción de la cabecera (`reparto --cupos`): el de su empresa si la conocemos (Claude, Google)
 * y, para una nueva, una marca genérica con su inicial, así aparece sola sin tocar nada.
 */
export function LogoSuscripcion({ id, nombre }: { id: string; nombre: string }) {
  if (id === "claude") return <Logo empresa="anthropic" />;
  if (id === "google") return <Logo empresa="google" />;
  if (id === "opencode") return <Logo empresa="opencode" />;
  if (id === "chatgpt") return <Logo empresa="openai" />;
  return (
    <svg {...A}>
      <circle {...TRAZO} cx="12" cy="12" r="9.5" />
      <text x="12" y="16.2" textAnchor="middle" fontSize="12" fontWeight="600" fill="currentColor" fontFamily="inherit">
        {nombre.trim().charAt(0).toUpperCase()}
      </text>
    </svg>
  );
}
