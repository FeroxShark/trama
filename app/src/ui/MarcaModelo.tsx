// La marca única de un modelo, igual en toda la app: logo del fabricante, nombre corto, cuatro barritas de esfuerzo y la palabra del esfuerzo.
// Dos tamaños: `compacto` (filas de la lista, líneas de actividad) y `normal` (cabecera, compositor). El esfuerzo nunca se lee sólo por las
// barritas: la palabra va al lado y, en el compacto cuando no entra, queda en el tooltip y en el `aria-label`. Las barritas tienen ancho fijo.
// La lógica (fabricante, nombre, barritas llenas) es de `marca-modelo.ts`; el CSS, de `marca-modelo-estilos.css`.
import { Logo } from "../hilo/Logos";
import { t } from "../i18n";
import { BARRITAS, marcaModelo, type Fabricante } from "./marca-modelo";
import "./marca-modelo-estilos.css";

const EMPRESA = { anthropic: "anthropic", openai: "openai", google: "google", agy: "agy", opencode: "opencode", generico: "local" } as const satisfies Record<Fabricante, string>;

type Props = {
  /** El id del modelo (o su nombre): de ahí salen el fabricante y el nombre corto. */
  modelo: string | null | undefined;
  /** El esfuerzo; si el id ya lo trae (Codex, Gemini), manda el del id. Sin uno conocido la marca va sin barritas ni palabra. */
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

/** Las cuatro barritas, que suben de a una; llenas las primeras `llenas`. Siempre ocupan lo mismo. */
export function Barritas({ llenas }: { llenas: number }) {
  return (
    <span className="mm-barras" aria-hidden="true">
      {Array.from({ length: BARRITAS }, (_, k) => (
        <i key={k} data-on={k < llenas ? "" : undefined} />
      ))}
    </span>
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
          <Barritas llenas={m.llenas} />
          <span className="mm-palabra" aria-hidden="true">
            {m.esfuerzo}
          </span>
        </>
      ) : null}
    </span>
  );
}
