// El logo del modelo de un chat, en la lista: pensando se hace cerebro y corriendo un comando se hace consola (tam="mini",
// sin dibujito en la esquina); en los demás gestos hace el movimiento con su dibujito y la frase corta (`gesto-logica.ts`).
// Lo mueve el compositor (latido-compositor.ts): sin timers propios y sólo mientras la fila está a la vista.
import { isValidElement, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Eye, Pencil, Search, Users, type LucideIcon } from "lucide-react";
import { useCompactando } from "../hilo/compactando";
import { callaCompactando } from "./calientes-logica";
import { useCompactado } from "../hilo/vivo";
import { Logo } from "../hilo/Logos";
import { LogoCerebro, type EstadoCerebro } from "../hilo/cerebro/LogoCerebro";
import { LogoConsola, type EstadoConsola } from "../hilo/cerebro/LogoConsola";
import { LogoPrensa, useDesde, usePrensa } from "../hilo/cerebro/LogoPrensa";
import type { Empresa } from "../hilo/modelos";
import { indicador, suscribir } from "../hilo/vivo";
import { decir } from "../hilo/actividad-logica";
import { t, type Clave } from "../i18n";
import { fabricanteDe } from "../ui/marca-modelo";
import type { Caliente } from "./calientes-logica";
import { Dibujito } from "./Dibujito";
import { avanzarGesto, faltaGesto, gestoDe, recibirGesto, retencionInicial, type Frase, type Gesto, type GestoChat } from "./gesto-logica";
import { MINIMO_MS } from "../hilo/logo-trabaja-logica";
import { latir } from "./latido";
import { resumenWorkers } from "./lista-logica";
import { logoDeModelo } from "./marca-familia";
import "./logo-chat.css";

const EMPRESA = { anthropic: "anthropic", openai: "openai", google: "google", agy: "agy", opencode: "opencode", grok: "grok", generico: "local" } as const;
export const ICONO_GESTO: Record<Exclude<Gesto, "quieto" | "piensa" | "corre">, LucideIcon> = { lee: Eye, escribe: Pencil, busca: Search, reparte: Users };

/** La empresa que se pasa a Logo, LogoCerebro y LogoConsola: manda `logoDeModelo`, con respaldo de fabricante y prefijo. */
export function empresaDe(modelo: string | null | undefined): Empresa | "agy" {
  const logo = logoDeModelo(modelo);
  if (logo) return logo;
  const m = modelo?.trim().toLowerCase() ?? "";
  if (m.startsWith("ollama:")) return "ollama";
  if (m.startsWith("dsh:")) return "dsh";
  return EMPRESA[fabricanteDe(modelo)];
}

export type ObjetivoChat = "piensa" | "corre" | "otro" | "quieto";
export type FormaChat =
  | { tipo: "logo" }
  | { tipo: "cerebro"; estado: Exclude<EstadoCerebro, "logo"> }
  | { tipo: "consola"; estado: Exclude<EstadoConsola, "logo" | "bien" | "falla">; desde: "logo" | "cerebro" };

const objetivoChat = (g: Gesto): ObjetivoChat => (g === "piensa" ? "piensa" : g === "corre" ? "corre" : g === "quieto" ? "quieto" : "otro");

/** Al montar (abrir la lista o volver a ella), si ya pensaba o corría aparece así, sin repetir la entrada. */
export function formaInicialChat(g: Gesto): FormaChat {
  if (g === "piensa") return { tipo: "cerebro", estado: "piensa" };
  if (g === "corre") return { tipo: "consola", estado: "corre", desde: "logo" };
  return { tipo: "logo" };
}

export function pasoFormaChat(f: FormaChat, obj: ObjetivoChat): FormaChat {
  if (f.tipo === "logo") {
    if (obj === "piensa") return { tipo: "cerebro", estado: "entra" };
    if (obj === "corre") return { tipo: "consola", estado: "entra", desde: "logo" };
    return f;
  }
  if (f.tipo === "cerebro") {
    if (f.estado === "sale" || f.estado === "vuelve") return f;
    if (obj === "piensa") return f;
    if (obj === "corre") return { tipo: "consola", estado: "entra", desde: "cerebro" };
    return { tipo: "cerebro", estado: obj === "quieto" ? "vuelve" : "sale" };
  }
  if (f.estado === "vuelve") return f;
  if (obj === "corre") return f;
  return { tipo: "consola", estado: "vuelve", desde: f.desde };
}

export function finFormaChat(f: FormaChat, obj: ObjetivoChat): FormaChat {
  if (f.tipo === "cerebro") {
    if (f.estado === "entra") return pasoFormaChat({ tipo: "cerebro", estado: "piensa" }, obj);
    return pasoFormaChat({ tipo: "logo" }, obj);
  }
  if (f.tipo === "consola") {
    if (f.estado === "entra") return pasoFormaChat({ tipo: "consola", estado: "corre", desde: f.desde }, obj);
    return pasoFormaChat({ tipo: "logo" }, obj);
  }
  return f;
}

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
  const obj = objetivoChat(gesto);
  const objRef = useRef(obj);
  objRef.current = obj;
  const [estadoForma, setEstadoForma] = useState<{ sid: string; forma: FormaChat }>(() => ({
    sid,
    forma: formaInicialChat(gesto),
  }));
  let forma = estadoForma.forma;
  // Compactando, el logo es la prensa; termina de mostrar cómo salió aunque el turno ya haya cerrado.
  const compactando = useCompactando(sid) !== null && !callaCompactando(estado as Parameters<typeof callaCompactando>[0]);
  const resultado = useCompactado(sid, compactando || estado === "corre");
  const prensa = useDesde(usePrensa(compactando, resultado, sid), forma.tipo);
  const prensando = prensa.fase !== "logo";
  if (prensando && (estadoForma.sid !== sid || forma.tipo !== "logo")) {
    forma = { tipo: "logo" };
    setEstadoForma({ sid, forma });
  } else if (prensando) {
    // nada: la forma espera en el logo
  } else if (estadoForma.sid !== sid) {
    forma = formaInicialChat(gesto);
    setEstadoForma({ sid, forma });
  } else {
    const sig = pasoFormaChat(forma, obj);
    if (sig !== forma) {
      forma = sig;
      setEstadoForma({ sid, forma });
    }
  }
  const alFin = useCallback(() => {
    setEstadoForma((s) => {
      const sig = finFormaChat(s.forma, objRef.current);
      return sig === s.forma ? s : { ...s, forma: sig };
    });
  }, []);

  const enLogo = forma.tipo === "logo" && !prensando;
  // Fuera de la vista no se anima (cerebro y consola tienen su propio observador compartido).
  const [aLaVista, setALaVista] = useState(true);
  useEffect(() => {
    const n = ref.current;
    if (!enLogo || gesto === "quieto" || !n || typeof IntersectionObserver !== "function") return;
    const o = new IntersectionObserver(([e]) => setALaVista(e!.isIntersecting));
    o.observe(n);
    return () => o.disconnect();
  }, [enLogo, gesto]);
  const anima = enLogo && gesto !== "quieto" && aLaVista;
  useEffect(() => {
    if (anima) latir();
  }, [anima, gesto]);

  const empresa = empresaDe(modelo);
  const conDom = typeof document !== "undefined" && !!document.body?.classList;
  const esDibujito = isValidElement(marca) && marca.type === Dibujito;
  // Sin dibujito en la esquina cuando ya es cerebro o consola (ni mientras sale antes del gesto siguiente).
  const mostrarMarca = !!marca && !prensando && (enLogo || !esDibujito);
  const cual = `${estado}:${gesto}`;
  const nuevo = useCambio(cual);
  return (
    <span ref={ref} className="lch" data-lch={sid} data-gesto={gesto} aria-hidden="true">
      <span className={anima ? `lch-logo gm-${gesto}` : "lch-logo"}>
        {conDom && prensando ? (
          <LogoPrensa empresa={empresa} tam="mini" prensa={prensa} />
        ) : conDom && forma.tipo === "cerebro" ? (
          <LogoCerebro empresa={empresa} estado={forma.estado} tam="mini" onFin={alFin} />
        ) : conDom && forma.tipo === "consola" ? (
          <LogoConsola empresa={empresa} estado={forma.estado} tam="mini" desde={forma.desde} onFin={alFin} />
        ) : (
          <Logo empresa={empresa} />
        )}
      </span>
      {mostrarMarca ? (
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
