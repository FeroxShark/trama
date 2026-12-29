// Logos locales para el selector de modelos. Claude y Gemini van en el color de su marca; OpenAI sigue el color del texto.
import { useId } from "react";
import { Cpu } from "lucide-react";
import { t } from "../i18n";
import type { Empresa } from "./modelos";
import { logoDeModelo } from "../barra/marca-familia";

const A = { viewBox: "0 0 24 24", width: 14, height: 14, "aria-hidden": true, focusable: false, className: "logo-motor" } as const;
const TRAZO = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" } as const;

// Claude y Gemini vienen de Simple Icons 16.41.0 (CC0). OpenAI usa el Blossom del paquete oficial.
export const TRAZO_CLAUDE =
  "m4.7144 15.9555 4.7174-2.6471.079-.2307-.079-.1275h-.2307l-.7893-.0486-2.6956-.0729-2.3375-.0971-2.2646-.1214-.5707-.1215-.5343-.7042.0546-.3522.4797-.3218.686.0608 1.5179.1032 2.2767.1578 1.6514.0972 2.4468.255h.3886l.0546-.1579-.1336-.0971-.1032-.0972L6.973 9.8356l-2.55-1.6879-1.3356-.9714-.7225-.4918-.3643-.4614-.1578-1.0078.6557-.7225.8803.0607.2246.0607.8925.686 1.9064 1.4754 2.4893 1.8336.3643.3035.1457-.1032.0182-.0728-.164-.2733-1.3539-2.4467-1.445-2.4893-.6435-1.032-.17-.6194c-.0607-.255-.1032-.4674-.1032-.7285L6.287.1335 6.6997 0l.9957.1336.419.3642.6192 1.4147 1.0018 2.2282 1.5543 3.0296.4553.8985.2429.8318.091.255h.1579v-.1457l.1275-1.706.2368-2.0947.2307-2.6957.0789-.7589.3764-.9107.7468-.4918.5828.2793.4797.686-.0668.4433-.2853 1.8517-.5586 2.9021-.3643 1.9429h.2125l.2429-.2429.9835-1.3053 1.6514-2.0643.7286-.8196.85-.9046.5464-.4311h1.0321l.759 1.1293-.34 1.1657-1.0625 1.3478-.8804 1.1414-1.2628 1.7-.7893 1.36.0729.1093.1882-.0183 2.8535-.607 1.5421-.2794 1.8396-.3157.8318.3886.091.3946-.3278.8075-1.967.4857-2.3072.4614-3.4364.8136-.0425.0304.0486.0607 1.5482.1457.6618.0364h1.621l3.0175.2247.7892.522.4736.6376-.079.4857-1.2142.6193-1.6393-.3886-3.825-.9107-1.3113-.3279h-.1822v.1093l1.0929 1.0686 2.0035 1.8092 2.5075 2.3314.1275.5768-.3218.4554-.34-.0486-2.2039-1.6575-.85-.7468-1.9246-1.621h-.1275v.17l.4432.6496 2.3436 3.5214.1214 1.0807-.17.3521-.6071.2125-.6679-.1214-1.3721-1.9246L14.38 17.959l-1.1414-1.9428-.1397.079-.674 7.2552-.3156.3703-.7286.2793-.6071-.4614-.3218-.7468.3218-1.4753.3886-1.9246.3157-1.53.2853-1.9004.17-.6314-.0121-.0425-.1397.0182-1.4328 1.9672-2.1796 2.9446-1.7243 1.8456-.4128.164-.7164-.3704.0667-.6618.4008-.5889 2.386-3.0357 1.4389-1.882.929-1.0868-.0062-.1579h-.0546l-6.3385 4.1164-1.1293.1457-.4857-.4554.0608-.7467.2307-.2429 1.9064-1.3114Z";
export const TRAZO_GEMINI =
  "M11.04 19.32Q12 21.51 12 24q0-2.49.93-4.68.96-2.19 2.58-3.81t3.81-2.55Q21.51 12 24 12q-2.49 0-4.68-.93a12.3 12.3 0 0 1-3.81-2.58 12.3 12.3 0 0 1-2.58-3.81Q12 2.49 12 0q0 2.49-.96 4.68-.93 2.19-2.55 3.81a12.3 12.3 0 0 1-3.81 2.58Q2.49 12 0 12q2.49 0 4.68.96 2.19.93 3.81 2.55t2.55 3.81";
export const TRAZO_OPENAI =
  "M508.749 317.399C516.777 287.314 508.991 253.884 485.389 230.282C461.788 206.681 428.36 198.895 398.273 206.923C376.231 184.928 343.39 174.956 311.148 183.596C278.906 192.234 255.45 217.292 247.36 247.361C217.291 255.451 192.233 278.91 183.595 311.149C174.957 343.391 184.927 376.232 206.924 398.274C198.896 428.359 206.683 461.789 230.284 485.391C253.885 508.992 287.313 516.779 317.401 508.75C339.442 530.745 372.286 540.717 404.525 532.079C436.767 523.441 460.223 498.384 468.313 468.315C498.383 460.224 523.44 436.766 532.078 404.526C540.716 372.285 530.747 339.443 508.749 317.402V317.399ZM470.899 244.776C486.892 260.77 493.488 282.601 490.687 303.412L415.577 260.046C412.411 258.218 408.509 258.218 405.345 260.046L317.401 310.82V277.526C317.401 275.191 318.652 273.005 320.676 271.837L387.644 233.174C414.178 218.353 448.346 222.223 470.901 244.776H470.899ZM357.837 311.144L398.275 334.491V381.185L357.837 404.532L317.398 381.185V334.491L357.837 311.144ZM264.776 269.693C265.207 239.305 285.644 211.649 316.453 203.393C338.3 197.54 360.505 202.744 377.127 215.573L302.014 258.937C298.848 260.764 296.898 264.144 296.898 267.798V369.346L268.065 352.699C266.043 351.531 264.776 349.353 264.776 347.017V269.691V269.693ZM203.391 316.454C209.244 294.608 224.854 277.978 244.276 269.999V356.73C244.276 360.384 246.226 363.763 249.392 365.591L337.337 416.365L308.503 433.013C306.481 434.181 303.961 434.188 301.939 433.02L234.971 394.357C208.868 378.789 195.138 347.261 203.391 316.454ZM244.775 470.9C228.781 454.906 222.186 433.075 224.986 412.264L300.096 455.63C303.263 457.457 307.164 457.457 310.328 455.63L398.273 404.856V438.149C398.273 440.485 397.022 442.671 394.997 443.839L328.029 482.502C301.495 497.322 267.327 493.452 244.772 470.9H244.775ZM450.897 445.982C450.466 476.371 430.029 504.027 399.22 512.283C377.373 518.136 355.168 512.932 338.547 500.102L413.659 456.738C416.826 454.911 418.775 451.532 418.775 447.877V346.329L447.609 362.977C449.631 364.145 450.897 366.323 450.897 368.659V445.985V445.982ZM512.282 399.221C506.429 421.068 490.819 437.697 471.397 445.676V358.946C471.397 355.292 469.448 351.912 466.281 350.085L378.336 299.311L407.17 282.663C409.192 281.495 411.712 281.487 413.734 282.655L480.702 321.318C506.805 336.887 520.536 368.415 512.282 399.221Z";

/** La «G» de Google en sus cuatro colores (caja 0 0 48 48); son los de la marca, no del tema. */
export const G_GOOGLE: [string, string][] = [
  ["#ea4335", "M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"],
  ["#4285f4", "M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"],
  ["#fbbc05", "M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"],
  ["#34a853", "M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"],
];

/** El naranja de Claude y el degradé de Gemini: son los de cada marca, no del tema (como la «G» de Google). */
export const NARANJA_CLAUDE = "#d97757";
export const DEGRADE_GEMINI: [string, string][] = [["0", "#4893fc"], [".5", "#9177c7"], ["1", "#ca6673"]];

function LogoGemini() {
  const id = useId();
  return (
    <svg {...A}>
      <defs>
        <linearGradient id={id} x1="0" y1="24" x2="24" y2="0" gradientUnits="userSpaceOnUse">
          {DEGRADE_GEMINI.map(([o, c]) => <stop key={o} offset={o} stopColor={c} />)}
        </linearGradient>
      </defs>
      <path fill={`url(#${id})`} d={TRAZO_GEMINI} />
    </svg>
  );
}

/** Claude y GPT por el cupo de Google: la «G» grande y, abajo a la derecha, Claude chico (la máscara le abre lugar sobre cualquier fondo). */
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
      <path fill="var(--fondo)" transform="translate(31.8 31.8) scale(.85)" d={TRAZO_CLAUDE} />
    </svg>
  );
}

const LOGOS: Record<Empresa | "agy", () => React.ReactElement> = {
  agy: LogoAgy,
  anthropic: () => (
    <svg {...A}>
      <path fill={NARANJA_CLAUDE} d={TRAZO_CLAUDE} />
    </svg>
  ),
  google: LogoGemini,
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
  openai: () => (
    <svg {...A} viewBox="165 165 386 386">
      <path fill="currentColor" d={TRAZO_OPENAI} />
    </svg>
  ),
  // Grok: la «G» en un círculo, la misma marca genérica que en Plan y cupos (src/ui/logos.tsx), no la de la empresa.
  grok: () => (
    <svg {...A}>
      <circle {...TRAZO} cx="12" cy="12" r="9.5" />
      <text x="12" y="16.2" textAnchor="middle" fontSize="12" fontWeight="600" fill="currentColor" fontFamily="inherit">
        G
      </text>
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
