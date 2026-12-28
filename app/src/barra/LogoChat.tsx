// El logo del modelo de un chat, en la lista: hace en miniatura el gesto de lo que está haciendo, con un dibujito al lado y la frase corta
// (`gesto-logica.ts`). Lo mueve el compositor (latido-compositor.ts, clases `gm-*`): sin timers propios y sólo mientras la fila está a la vista.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Brain, Eye, Pencil, Play, Search, Users, type LucideIcon } from "lucide-react";
import { useCompactando } from "../hilo/compactando";
import { Logo } from "../hilo/Logos";
import { indicador, suscribir } from "../hilo/vivo";
import { decir } from "../hilo/actividad-logica";
import { t, type Clave } from "../i18n";
import { fabricanteDe } from "../ui/marca-modelo";
import type { Caliente } from "./calientes-logica";
import { avanzarGesto, faltaGesto, gestoDe, recibirGesto, retencionInicial, type Frase, type Gesto, type GestoChat } from "./gesto-logica";
import { MINIMO_MS } from "../hilo/logo-trabaja-logica";
import { latir } from "./latido";
import { resumenWorkers } from "./lista-logica";
import "./logo-chat.css";

const EMPRESA = { anthropic: "anthropic", openai: "openai", google: "google", agy: "agy", opencode: "opencode", grok: "grok", generico: "local" } as const;
export const ICONO_GESTO: Record<Exclude<Gesto, "quieto">, LucideIcon> = { piensa: Brain, lee: Eye, escribe: Pencil, corre: Play, busca: Search, reparte: Users };

const tx = (clave: string, vars?: Record<string, number>) => (t as (k: Clave, v?: Record<string, number>) => string)(clave as Clave, vars);
export const textoFrase = (f: Frase): string => ("clave" in f ? tx(f.clave, f.n === undefined ? undefined : { n: f.n }) : decir(f));

const SIN = () => {};
const nada = () => null;
const sinMovimiento = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** El gesto y la frase de un chat de la lista. Sólo escucha al chat si corre: de ahí llega lo que hace (y, al entrar, su foto `lider:foto`). */
export function useGesto(c: Pick<Caliente, "lider" | "estado" | "workers">): GestoChat {
  const l = c.lider;
  const corre = c.estado === "corre";
  const hace = useSyncExternalStore(
    useCallback((fn: () => void) => (corre && l.ocupado ? suscribir(l.id, fn) : SIN), [corre, l.ocupado, l.id]),
    corre && l.ocupado ? () => indicador(l.id).hace : nada,
    nada,
  );
  const compactando = useCompactando(l.id) !== null;
  const ayudantes = corre ? resumenWorkers(c.workers, Math.floor(Date.now() / 1000)).corriendo + (l.subagentes ?? 0) : 0;
  const crudo = useMemo(() => gestoDe({ estado: c.estado, hace, compactando, ayudantes }), [c.estado, hace, compactando, ayudantes]);
  const [ret, setRet] = useState(() => retencionInicial(crudo, performance.now()));
  useEffect(() => setRet((r) => recibirGesto(r, crudo, performance.now(), sinMovimiento())), [crudo]);
  useEffect(() => {
    if (!corre || sinMovimiento()) return;
    const ms = faltaGesto(ret, performance.now());
    if (ms === null) return;
    const cumplido = ret.entro + MINIMO_MS;
    const espera = window.setTimeout(() => setRet((r) => avanzarGesto(r, Math.max(performance.now(), cumplido))), ms);
    return () => window.clearTimeout(espera);
  }, [ret, corre]);
  return corre ? ret.visible : crudo;
}

/** Lo que la fila agrega a su globo y a lo que lee el lector: la frase, o nada. */
export const dichoDeGesto = (g: GestoChat): string | null => (g.frase ? textoFrase(g.frase) : null);

/** `true` si `valor` cambió desde que se montó: lo nuevo entra animado y volver a la lista no repite nada. */
function useCambio(valor: string): boolean {
  const primero = useRef(valor);
  const cambio = useRef(false);
  if (valor !== primero.current) cambio.current = true;
  return cambio.current;
}

export function LogoChat({ sid, modelo, estado, gesto, marca }: { sid: string; modelo: string | null | undefined; estado: string; gesto: Gesto; /** El dibujito de la esquina (sin él, el logo solo). */ marca?: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  // Fuera de la vista no se anima.
  const [aLaVista, setALaVista] = useState(true);
  useEffect(() => {
    const n = ref.current;
    if (gesto === "quieto" || !n || typeof IntersectionObserver !== "function") return;
    const o = new IntersectionObserver(([e]) => setALaVista(e!.isIntersecting));
    o.observe(n);
    return () => o.disconnect();
  }, [gesto]);
  const anima = gesto !== "quieto" && aLaVista;
  useEffect(() => {
    if (anima) latir();
  }, [anima, gesto]);
  const cual = `${estado}:${gesto}`;
  const nuevo = useCambio(cual);
  return (
    <span ref={ref} className="lch" data-lch={sid} data-gesto={gesto} aria-hidden="true">
      <span className={anima ? `lch-logo gm-${gesto}` : "lch-logo"}>
        <Logo empresa={EMPRESA[fabricanteDe(modelo)]} />
      </span>
      {marca ? (
        <span key={cual} className="lch-marca gl-glifo" data-estado={estado} data-nuevo={nuevo ? "" : undefined}>
          {marca}
        </span>
      ) : null}
    </span>
  );
}

/** La frase de lo que hace, en un renglón. */
export function FraseChat({ frase }: { frase: Frase }) {
  const texto = textoFrase(frase);
  // Una frase fija entra siempre entera (cede lo de su derecha); con lo que trae el chat (el archivo, lo que busca) va con «…».
  const fija = "clave" in frase || ("c" in frase && !frase.v);
  const nuevo = useCambio(texto);
  return (
    <span key={texto} className="lch-frase" data-fija={fija ? "" : undefined} data-nuevo={nuevo ? "" : undefined}>
      {texto}
    </span>
  );
}
