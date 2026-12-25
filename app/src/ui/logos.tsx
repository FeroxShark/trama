// Los logos de los proveedores de modelos para el estándar visual: SVG locales de un
// solo color (`currentColor`), sin red. Claude, Google (Gemini) y OpenCode son los mismos de `src/hilo/Logos.tsx`; ChatGPT es la flor de OpenAI, también de ahí. `Logo` de ahí sigue siendo el del selector de modelos (por empresa); éste es por proveedor.
import { Logo } from "../hilo/Logos";

export type Proveedor = "claude" | "google" | "chatgpt" | "opencode" | "nvidia" | "grok";

const A = { viewBox: "0 0 24 24", width: 14, height: 14, "aria-hidden": true, focusable: false } as const;

/** El logo de un proveedor (Claude, Google, ChatGPT u OpenCode), a 14 px; el tamaño lo manda el contenedor (`.ui-logo svg`). */
export function LogoProveedor({ id }: { id: Proveedor }) {
  if (id === "claude") return <Logo empresa="anthropic" />;
  if (id === "google") return <Logo empresa="google" />;
  if (id === "opencode") return <Logo empresa="opencode" />;
  if (id === "nvidia" || id === "grok")
    return (
      <svg {...A} className="logo-motor">
        <circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" strokeWidth={1.8} />
        <text x="12" y="16.2" textAnchor="middle" fontSize="12" fontWeight="600" fill="currentColor" fontFamily="inherit">{id === "grok" ? "G" : "N"}</text>
      </svg>
    );
  return <Logo empresa="openai" />;
}

/** El logo en su recuadro de 20 px (el de la cabecera de una tarjeta de cupo). */
export const LogoCaja = ({ id }: { id: Proveedor }) => (
  <span className="ui-logo" data-proveedor={id}>
    <LogoProveedor id={id} />
  </span>
);
