// La hoja que se abre al tocar el chat o una tarea: «Que elija Trama» primero (con el modelo que usaría hoy), los modelos con
// su logo y empresa, y abajo el esfuerzo. En el celular sube desde abajo; en la PC va al medio. `Hoja` la usan también «cuándo»,
// «cuántos» y «Agregar otra tarea».
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Check, Sparkle, User } from "lucide-react";
import { useAtrasHoja } from "../../angosto";
import { effortsDeMenu } from "../../hilo/opciones";
import { conectarEmpresa } from "../../hilo/conectar";
import { Logo } from "../../hilo/Logos";
import { defDe, EMPRESAS, TABLA, type Empresa } from "../../hilo/modelos";
import { t, type ClaveSola } from "../../i18n";
import { LogoProveedor } from "../../ui/logos";
import { MODO } from "../../modo";
import { esClaude } from "../../../electron/modelos-tipos";
import { eleccionDe, nombreDe, type Eleccion, type Local, type Modelo, type Proveedor } from "../modelos-borrador";
import { agrupar, idDeFamilia, partirEsfuerzo, soloNombre, type Familia } from "./equipo-logica";

const EMPRESA_DE: Partial<Record<Proveedor, Empresa>> = { anthropic: "anthropic", google: "google", ollama: "ollama" };

export function LogoDe({ id, proveedor }: { id: string; proveedor?: Proveedor }) {
  const empresa = proveedor ? EMPRESA_DE[proveedor] : (defDe(id)?.empresa ?? (id.startsWith("gemini-") || id.startsWith("agy:") ? "google" : id.startsWith("grok:") ? "grok" : id.startsWith("ollama:") ? "ollama" : "anthropic"));
  if (!empresa || empresa === "grok") return <LogoProveedor id="grok" />;
  return <Logo empresa={empresa} modelo={id} />;
}

const empresaTexto = (p: Proveedor): string => (p === "anthropic" ? EMPRESAS.anthropic : p === "google" ? EMPRESAS.google : p === "grok" ? "xAI" : p === "ollama" ? t("orq.enEstaPc") : "");

/** Nombre del modelo sin esfuerzo, como se dice en las tarjetas. */
export const nombreCorto = (id: string, locales: Local[]): string => soloNombre(nombreDe(id, locales));

export function etiquetaEsfuerzo(e: Eleccion): string {
  const effort = e.effort ?? partirEsfuerzo(e.modelo).effort;
  if (!effort) return "";
  return effort;
}

export function Hoja({ titulo, debajo, cerrar, pie, children }: { titulo: string; debajo?: ReactNode; cerrar: () => void; pie?: ReactNode; children: ReactNode }) {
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
          <button type="button" className="orq-texto-b" onClick={salir}>
            {t("orq.cerrar")}
          </button>
        </header>
        <div className="orq-hoja-cuerpo">{children}</div>
        {pie ? <footer className="orq-hoja-pie">{pie}</footer> : null}
      </div>
    </dialog>
  );
}

/** ¿La suscripción (o el programa) de ese modelo está conectada en esta máquina? */
function conectada(p: Proveedor, agy: boolean, grok: boolean): boolean {
  if (p === "google" && !agy) return false;
  if (p === "grok") return grok;
  if (p !== "anthropic" && p !== "google") return true;
  const filas = TABLA.filter((m) => m.empresa === p);
  return !filas.length || filas.some((m) => !m.sinConectar);
}

export function ElegirModelo({
  titulo,
  origen,
  modelos,
  locales,
  elegido,
  hoy,
  agy,
  grok,
  alTrama,
  alElegir,
  cerrar,
}: {
  titulo: string;
  origen: ReactNode;
  modelos: Modelo[];
  locales: Local[];
  /** Lo que eligió la persona; `undefined`: lo elige Trama. */
  elegido: Eleccion | undefined;
  /** El modelo que Trama usaría hoy. */
  hoy: Eleccion;
  agy: boolean;
  grok: boolean;
  alTrama: () => void;
  alElegir: (e: Eleccion) => void;
  cerrar: () => void;
}) {
  const [todos, setTodos] = useState(false);
  const [anteriores, setAnteriores] = useState(false);
  const familias = agrupar(modelos);
  const baseElegida = elegido ? partirEsfuerzo(elegido.modelo).base : null;
  const actual = familias.find((f) => f.base === baseElegida);
  const vieja = (f: Familia) => defDe(f.base)?.anterior === true && f.base !== baseElegida;
  const visibles = familias.filter((f) => todos || f.base === baseElegida || conectada(f.modelo.proveedor, agy, grok));
  const nuevas = visibles.filter((f) => !vieja(f));
  const viejas = visibles.filter(vieja);

  const esfuerzos: { id: string; nombre: string; eleccion: Eleccion }[] = !elegido
    ? []
    : esClaude(elegido.modelo)
      ? [...effortsDeMenu(elegido.modelo)].reverse().map((o) => ({ id: o.id, nombre: o.nombre, eleccion: { modelo: elegido.modelo, effort: o.id } }))
      : actual
        ? Object.entries(actual.ids)
            .sort(([a], [z]) => ORDEN.indexOf(a) - ORDEN.indexOf(z))
            .map(([id, modelo]) => ({ id, nombre: effortsDeMenu(actual.base).find((o) => o.id === id)?.nombre ?? id, eleccion: { modelo } }))
        : [];
  const effortActual = elegido ? (elegido.effort ?? partirEsfuerzo(elegido.modelo).effort) : null;

  const fila = (f: Familia) => {
    const hay = conectada(f.modelo.proveedor, agy, grok);
    const marcada = f.base === baseElegida;
    const nombre = soloNombre(f.modelo.proveedor === "ollama" ? nombreDe(f.base, locales) : f.modelo.nombre);
    return (
      <li key={f.base}>
        <button
          type="button"
          className="orq-fila"
          aria-pressed={marcada}
          data-sin-conectar={hay ? undefined : ""}
          onClick={() => {
            if (!hay) {
              const e = EMPRESA_DE[f.modelo.proveedor] ?? "grok";
              cerrar();
              return conectarEmpresa(e);
            }
            const id = idDeFamilia(f, effortActual);
            alElegir(eleccionDe(id, elegido));
          }}
        >
          <span className="orq-logo" aria-hidden>
            <LogoDe id={f.base} proveedor={f.modelo.proveedor} />
          </span>
          <span className="orq-fila-txt">
            <span className="orq-fila-nom">{nombre}</span>
            <span className="orq-fila-que">{[empresaTexto(f.modelo.proveedor), hay ? "" : t("orq.sinConectar")].filter(Boolean).join(" · ")}</span>
          </span>
          {marcada ? <Check className="orq-tilde" size={18} aria-hidden /> : null}
        </button>
      </li>
    );
  };

  return (
    <Hoja
      titulo={titulo}
      debajo={origen}
      cerrar={cerrar}
      pie={
        esfuerzos.length > 1 ? (
          <div className="orq-esfuerzo">
            <span id="orq-esfuerzo-t">{t("orq.esfuerzo")}</span>
            <div className="orq-chips" role="group" aria-labelledby="orq-esfuerzo-t">
              {esfuerzos.map((x) => (
                <button key={x.id} type="button" className="orq-chip" aria-pressed={x.id === effortActual} onClick={() => alElegir(x.eleccion)}>
                  {x.id === effortActual ? <Check size={13} aria-hidden /> : null}
                  {x.nombre}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <p className="orq-nota">{elegido ? t("orq.sinEsfuerzo") : t("orq.eligeTramaNota")}</p>
        )
      }
    >
      <div className="orq-filtro" role="group" aria-label={t("orq.filtro")}>
        {([false, true] as const).map((v) => (
          <button key={String(v)} type="button" className="orq-chip" aria-pressed={todos === v} onClick={() => setTodos(v)}>
            {todos === v ? <Check size={13} aria-hidden /> : null}
            {t((v ? "orq.todos" : "orq.disponibles") as ClaveSola)}
          </button>
        ))}
      </div>
      <ul className="orq-lista">
        <li>
          <button type="button" className="orq-fila" aria-pressed={!elegido} onClick={alTrama} autoFocus={!elegido}>
            <span className="orq-logo orq-logo-trama" aria-hidden>
              <Sparkle size={18} />
            </span>
            <span className="orq-fila-txt">
              <span className="orq-fila-nom">{t("orq.queElija")}</span>
              <span className="orq-fila-que">{t("orq.hoyUsaria", { modelo: nombreCorto(hoy.modelo, locales) })}</span>
            </span>
            {!elegido ? <Check className="orq-tilde" size={18} aria-hidden /> : null}
          </button>
        </li>
        {nuevas.map(fila)}
        {viejas.length ? (
          <li>
            <button type="button" className="orq-texto-b" aria-expanded={anteriores} onClick={() => setAnteriores(!anteriores)}>
              {t(anteriores ? "orq.ocultarAnteriores" : "orq.verAnteriores")}
            </button>
          </li>
        ) : null}
        {anteriores ? viejas.map(fila) : null}
      </ul>
    </Hoja>
  );
}

const ORDEN = ["low", "medium", "high", "xhigh", "max"];

export function Origen({ origen }: { origen: "vos" | "trama" | "demas" }) {
  return (
    <span className="orq-origen" data-origen={origen}>
      {origen === "vos" ? <User size={13} aria-hidden /> : <Sparkle size={13} aria-hidden />}
      {t(origen === "vos" ? "orq.vos" : origen === "trama" ? "orq.trama" : "orq.demas")}
    </span>
  );
}
