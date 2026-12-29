// Las piezas de las hojas del dibujo del equipo: la hoja en sí (en el celular sube desde abajo; en la PC va al medio, o al costado con
// `lado`, que es la de elegir modelo: HojaModelo.tsx), el logo y el nombre de un modelo, y de quién es la elección.
import { useEffect, useId, useRef, type ReactNode } from "react";
import { Sparkle, User, X } from "lucide-react";
import { useAtrasHoja } from "../../angosto";
import { Logo } from "../../hilo/Logos";
import { defDe, EMPRESAS, TABLA, type Empresa } from "../../hilo/modelos";
import { t } from "../../i18n";
import { LogoProveedor } from "../../ui/logos";
import { MODO } from "../../modo";
import { nombreDe, type Eleccion, type Local, type Proveedor } from "../modelos-borrador";
import { partirEsfuerzo, soloNombre } from "./equipo-logica";

const EMPRESA_DE: Partial<Record<Proveedor, Empresa>> = { anthropic: "anthropic", google: "google", ollama: "ollama" };

/** La empresa de un proveedor, para el color del gráfico y para conectarla. */
export const empresaDe = (p: Proveedor): Empresa | "grok" => EMPRESA_DE[p] ?? "grok";

export function LogoDe({ id, proveedor }: { id: string; proveedor?: Proveedor }) {
  const empresa = proveedor ? EMPRESA_DE[proveedor] : (defDe(id)?.empresa ?? (id.startsWith("gemini-") || id.startsWith("agy:") ? "google" : id.startsWith("grok:") ? "grok" : id.startsWith("ollama:") ? "ollama" : "anthropic"));
  if (!empresa || empresa === "grok") return <LogoProveedor id="grok" />;
  return <Logo empresa={empresa} modelo={id} />;
}

export const empresaTexto = (p: Proveedor): string => (p === "anthropic" ? EMPRESAS.anthropic : p === "google" ? EMPRESAS.google : p === "grok" ? "xAI" : p === "ollama" ? t("orq.enEstaPc") : "");

/** Nombre del modelo sin esfuerzo, como se dice en las tarjetas. */
export const nombreCorto = (id: string, locales: Local[]): string => soloNombre(nombreDe(id, locales));

export function etiquetaEsfuerzo(e: Eleccion): string {
  const effort = e.effort ?? partirEsfuerzo(e.modelo).effort;
  if (!effort) return "";
  return effort;
}

export function Hoja({ titulo, debajo, cerrar, pie, lado = false, children }: { titulo: string; debajo?: ReactNode; cerrar: () => void; pie?: ReactNode; /** En la PC va pegada a la derecha, a todo el alto. */ lado?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const salir = useAtrasHoja(true, cerrar, "orq-hoja");
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    return () => d?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="orq-hoja"
      data-lado={lado ? "" : undefined}
      data-quieto={MODO.quieto ? "" : undefined}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        salir();
      }}
      onClick={(e) => e.target === e.currentTarget && salir()}
      // Esc cierra la hoja y nada más: que no llegue a los atajos de la app (que saldrían de Ajustes).
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        salir();
      }}
    >
      <div className="orq-hoja-caja">
        <header className="orq-hoja-cab">
          <div>
            <h2 id={id}>{titulo}</h2>
            {debajo}
          </div>
          <button type="button" className="orq-texto-b orq-hoja-x" aria-label={t("orq.cerrar")} onClick={salir}>
            <X size={18} aria-hidden />
          </button>
        </header>
        <div className="orq-hoja-cuerpo">{children}</div>
        {pie ? <footer className="orq-hoja-pie">{pie}</footer> : null}
      </div>
    </dialog>
  );
}

/** ¿La suscripción (o el programa) de ese modelo está conectada en esta máquina? */
export function conectada(p: Proveedor, agy: boolean, grok: boolean): boolean {
  if (p === "google" && !agy) return false;
  if (p === "grok") return grok;
  if (p !== "anthropic" && p !== "google") return true;
  const filas = TABLA.filter((m) => m.empresa === p);
  return !filas.length || filas.some((m) => !m.sinConectar);
}

export function Origen({ origen }: { origen: "vos" | "trama" | "demas" }) {
  return (
    <span className="orq-origen" data-origen={origen}>
      {origen === "vos" ? <User size={13} aria-hidden /> : <Sparkle size={13} aria-hidden />}
      {t(origen === "vos" ? "orq.vos" : origen === "trama" ? "orq.trama" : "orq.demas")}
    </span>
  );
}
