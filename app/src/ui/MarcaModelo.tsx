// Logo, nombre corto, ícono y palabra del esfuerzo. En tamaño compacto, si la palabra no entra, queda en el tooltip y el aria-label.
import { Logo } from "../hilo/Logos";
import { t } from "../i18n";
import { marcaModelo, type Fabricante } from "./marca-modelo";
import "./marca-modelo-estilos.css";

const EMPRESA = { anthropic: "anthropic", openai: "openai", google: "google", agy: "agy", opencode: "opencode", grok: "grok", generico: "local" } as const satisfies Record<Fabricante, string>;

type Props = {
  /** El id del modelo (o su nombre): de ahí salen el fabricante y el nombre corto. */
  modelo: string | null | undefined;
  /** El esfuerzo; si el id ya lo trae (Codex, Gemini), manda el del id. Sin uno conocido la marca va sin ícono ni palabra. */
  effort?: string | null;
  /** El nombre a escribir si el id no alcanza (un modelo local con nombre propio); por defecto, el corto de `modeloCorto`. */
  nombre?: string;
  tam?: "compacto" | "normal";
  /** Qué se dibuja: todo, sólo el logo (la cápsula del modelo, que ya escribe su nombre) o sólo el esfuerzo (la cápsula del esfuerzo). */
  parte?: "todo" | "logo" | "esfuerzo";
  /** Con `false` no lleva su tooltip (lo pone quien la envuelve). Por defecto, sólo el compacto lo lleva. */
  tip?: boolean;
  className?: string;
};

// El arco queda fijo y la aguja señala cinco posiciones, de izquierda a derecha.
export function IconoEsfuerzo({ llenas }: { llenas: number }) {
  return (
    <svg className="mm-esfuerzo" aria-hidden="true" viewBox="0 0 14 14">
      {llenas > 0 && (
        <g fill="none" stroke="currentColor" strokeLinecap="round">
          <path d="M2.15 9.86a5.25 5.25 0 1 1 9.7 0" strokeWidth="1.4" />
          <path className="mm-aguja" d="M7 8V4.9" strokeWidth="1.8" style={{ rotate: `${(llenas - 3) * 54}deg` }} />
        </g>
      )}
    </svg>
  );
}

export function MarcaModelo({ modelo, effort, tam = "normal", parte = "todo", nombre, tip = tam === "compacto", className }: Props) {
  const m = marcaModelo(modelo, effort);
  if (!m) return null;
  const cual = nombre?.trim() || m.nombre;
  const dicho = m.esfuerzo ? t("marca.aria", { m: cual, e: m.esfuerzo }) : cual;
  // Una parte suelta (el logo o el esfuerzo) va dentro de algo que ya dice el resto con texto: es decorativa. La marca entera se lee completa.
  const entera = parte === "todo";
  return (
    <span
      className={className ? `marca-modelo ${className}` : "marca-modelo"}
      data-tam={tam}
      data-parte={parte}
      data-fab={m.fabricante}
      role={entera ? "img" : undefined}
      aria-label={entera ? dicho : undefined}
      aria-hidden={entera ? undefined : "true"}
      data-tip={entera && tip ? dicho : undefined}
    >
      {parte !== "esfuerzo" ? (
        <span className="mm-logo" aria-hidden="true">
          <Logo empresa={EMPRESA[m.fabricante]} />
        </span>
      ) : null}
      {parte === "todo" ? (
        <span className="mm-nombre" aria-hidden="true">
          {cual}
        </span>
      ) : null}
      {parte !== "logo" && m.esfuerzo ? (
        <>
          <IconoEsfuerzo llenas={m.llenas} />
          <span className="mm-palabra" aria-hidden="true">
            {m.esfuerzo}
          </span>
        </>
      ) : null}
    </span>
  );
}
