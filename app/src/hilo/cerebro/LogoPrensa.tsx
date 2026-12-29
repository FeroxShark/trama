// El logo de la empresa que se vuelve prensa mientras compacta la charla: se parte en dos, aprieta los mensajes, sale la tarjeta
// con el resumen y vuelve a ser el logo. Ocupa el 100 % de la caja donde lo pongan. Cada tira se arma recién cuando se usa, con
// los colores del tema, y la comparten todas las copias. Es decorativo: la palabra la dice quien lo use.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { latir } from "../../barra/latido";
import { Logo } from "../Logos";
import type { Empresa } from "../modelos";
import { useCompactado } from "../vivo";
import type { Tam } from "./figura";
import { LogoConsola } from "./LogoConsola";
import { DATOS, enCola, imagen, MARCAS, mirar, sinMovimiento, suscribirQuieto, LogoCerebro } from "./LogoCerebro";
import { CUADROS, dibujarPrensa, type Pintura, type Tira } from "./prensa-figura";
import { finPrensa, pasoPrensa, prensaInicial, type Compactado, type DesdePrensa, type FasePrensa, type Prensa } from "./prensa-logica";
import "./prensa.css";

/** Un cuadro cada 80 ms. */
const PASO = 80;
const CICLO = CUADROS.vida * PASO;
/** Cuánto queda el tilde o la cruz antes de volver al logo. */
const QUEDA = 1600;

// ---------- las imágenes compartidas ----------
const armadas = new Map<string, string>();
const pedidas = new Map<string, Promise<string>>();

/** Los colores del tema que van dibujados adentro de la imagen (una imagen SVG no ve las variables de la página). */
function pintura(n: Element): Pintura {
  const e = getComputedStyle(n);
  const v = (nombre: string) => e.getPropertyValue(nombre).trim();
  return { texto: v("--texto"), fondo: v("--fondo"), usuario: v("--borde-6"), ok: v("--ok"), mal: v("--critico") };
}

function armar(clave: string, empresa: Empresa | "agy", tam: Tam, p: Pintura, cual: Tira): Promise<string> {
  let x = pedidas.get(clave);
  if (!x) {
    x = enCola(async () => {
      const url = (await imagen(dibujarPrensa(MARCAS[empresa], tam, DATOS, p, cual)))!;
      armadas.set(clave, url);
      return url;
    });
    x.catch(() => pedidas.delete(clave));
    pedidas.set(clave, x);
  }
  return x;
}

const tiraDe = (fase: FasePrensa, desde: DesdePrensa): Tira | null => {
  if (fase === "logo") return null;
  if (fase === "entra") return desde === "cerebro" ? "entc" : desde === "consola" ? "entt" : "ent";
  if (fase === "suelta") return "ent"; // al revés: de la prensa al logo, sin decir nada
  if (fase === "compacta") return "vida";
  return fase === "ok" ? "fin" : fase;
};

export type PrensaViva = Prensa & { alFin: (f: FasePrensa) => void };

/**
 * En qué momento está la prensa de una charla. `compactando` y `resultado` son lo que se sabe de afuera; quien lo usa la deja
 * montada mientras `fase` no sea `logo`, así se ve el final, y le pasa `alFin` a `LogoPrensa`.
 */
export function usePrensa(compactando: boolean, resultado: Compactado | null, clave: string = ""): PrensaViva {
  const [estado, setEstado] = useState(() => ({ clave, p: prensaInicial(compactando, resultado) }));
  // Otro chat en el mismo lugar no hereda la prensa del anterior.
  const sig = estado.clave === clave ? pasoPrensa(estado.p, compactando, resultado) : prensaInicial(compactando, resultado);
  if (sig !== estado.p || estado.clave !== clave) setEstado({ clave, p: sig });
  const alFin = useCallback((f: FasePrensa) => setEstado((e) => ({ ...e, p: finPrensa(e.p, f) })), []);
  return { ...sig, alFin };
}

export function LogoPrensa({ empresa, tam, prensa }: { empresa: Empresa | "agy"; tam: Tam; prensa: PrensaViva }) {
  const { fase, desde, alFin } = prensa;
  const cierra = prensa.cierre !== null;
  const caja = useRef<HTMLSpanElement>(null);
  const tira = useRef<HTMLElement>(null);
  const quieto = useSyncExternalStore(suscribirQuieto, sinMovimiento, () => false);
  /** null: todavía no se sabe. */
  const [aLaVista, setALaVista] = useState<boolean | null>(null);
  /** La imagen puesta: mientras se arma la que sigue queda la anterior (nunca un parpadeo al logo). */
  const [puesta, setPuesta] = useState<{ url: string; cual: Tira; fase: FasePrensa } | null>(null);
  const [fallo, setFallo] = useState(false);
  const cual = tiraDe(fase, desde);
  const lista = !!puesta && puesta.fase === fase && puesta.cual === cual;

  useEffect(() => mirar(caja.current!, setALaVista), []);

  useLayoutEffect(() => {
    if (!cual) return setPuesta(null);
    // Fuera de la vista (una fila más abajo en la lista) sólo se deja puesto el ciclo, quieto: al llegar a ella ya es la prensa.
    if (aLaVista !== true && fase !== "compacta") return;
    const p = pintura(caja.current!);
    const clave = `${MARCAS[empresa]} ${tam} ${cual} ${Object.values(p).join(" ")}`;
    const ya = armadas.get(clave);
    if (ya) return setPuesta({ url: ya, cual, fase });
    let vivo = true;
    armar(clave, empresa, tam, p, cual).then(
      (url) => vivo && setPuesta({ url, cual, fase }),
      () => vivo && setFallo(true), // sin imagen queda el logo de siempre
    );
    return () => {
      vivo = false;
    };
  }, [cual, fase, aLaVista, empresa, tam]);

  // Sin verse (fuera de la vista, ventana oculta, sin imagen o menos movimiento) los momentos pasan igual, sin animar.
  const sinVer = quieto || fallo || aLaVista === false || document.hidden;
  const finOk = fase === "ok" || fase === "mal";

  // Las de una sola vez: entrar, terminar, fallar y volver.
  useLayoutEffect(() => {
    if (fase === "logo" || fase === "compacta") return;
    let vivo = true;
    let espera = 0;
    const terminar = () => vivo && alFin(fase);
    const sostener = () => (finOk ? (espera = window.setTimeout(terminar, QUEDA)) : queueMicrotask(terminar));
    let animacion: Animation | undefined;
    const nodo = tira.current;
    if (sinVer) sostener();
    else if (lista && nodo && cual && aLaVista) {
      const n = CUADROS[cual];
      const puntas = [{ transform: "translateX(0)" }, { transform: `translateX(${(-100 * (n - 1)) / n}%)` }];
      animacion = nodo.animate(fase === "suelta" ? puntas.reverse() : puntas, { duration: n * PASO, easing: `steps(${n}, jump-none)`, fill: "both" });
      animacion.onfinish = sostener;
    }
    return () => {
      vivo = false;
      clearTimeout(espera);
      animacion?.cancel();
    };
  }, [fase, lista, sinVer, aLaVista]);

  // El ciclo lo mueve el reloj común, contado desde que arrancó acá (`data-origen`): empieza en su primer cuadro.
  const vive = fase === "compacta" && lista && aLaVista === true && !quieto;
  const origen = useRef(0);
  useLayoutEffect(() => {
    if (!vive || !tira.current) return;
    origen.current = Number(document.timeline?.currentTime ?? performance.now());
    tira.current.dataset.origen = String(origen.current);
    tira.current.classList.add("cp-vida-mueve");
    latir();
    const nodo = tira.current;
    return () => {
      nodo.classList.remove("cp-vida-mueve");
      queueMicrotask(latir);
    };
  }, [vive]);
  // Terminó: se espera a que el ciclo vuelva a su primer cuadro, así cierra sin salto (hasta 3,2 s).
  useEffect(() => {
    if (fase !== "compacta" || !cierra) return;
    const ahora = Number(document.timeline?.currentTime ?? performance.now());
    const falta = vive && !document.hidden ? (CICLO - ((ahora - origen.current) % CICLO)) % CICLO : 0;
    const espera = window.setTimeout(() => alFin("compacta"), falta);
    return () => clearTimeout(espera);
  }, [fase, cierra, vive]);

  const hay = puesta && !fallo && fase !== "logo";
  return (
    <span ref={caja} className="cp" data-e={fase} data-tam={tam} aria-hidden="true">
      {hay ? <i ref={tira} className="cp-tira" data-tira={puesta.cual} style={{ width: `${CUADROS[puesta.cual] * 100}%`, backgroundImage: `url("${puesta.url}")`, "--cp-n": CUADROS[puesta.cual] } as CSSProperties} /> : fase === "entra" && desde === "cerebro" ? (
        // Mientras se arma la primera tira sigue la forma que había: nunca un parpadeo al logo.
        <LogoCerebro empresa={empresa} tam={tam} estado="piensa" />
      ) : fase === "entra" && desde === "consola" ? (
        <LogoConsola empresa={empresa} tam={tam} estado="corre" />
      ) : (
        <Logo empresa={empresa} />
      )}
    </span>
  );
}

/** La prensa que sale de la forma que tenía el logo (`forma`): se recuerda la de antes de empezar. */
export function useDesde(prensa: PrensaViva, forma: DesdePrensa): PrensaViva {
  const desde = useRef(forma);
  if (prensa.fase === "logo") desde.current = forma;
  return { ...prensa, desde: desde.current };
}

/**
 * La prensa en el lugar de otra cosa de una fila (`sino`: el punto, la corona, el anillo): aparece al empezar a compactar, muestra
 * cómo terminó si se sabe (`sid`: un líder, que lo dice su stream), y vuelve a lo de antes. `envolver` le pone lo de al lado.
 */
export function PrensaEnLugar({ compactando, sid = null, empresa, className, sino, envolver }: { compactando: boolean; sid?: string | null; empresa: Empresa | "agy"; className?: string; sino: ReactNode; envolver?: (logo: ReactNode) => ReactNode }) {
  const resultado = useCompactado(sid, compactando);
  const prensa = usePrensa(compactando, resultado, sid ?? "");
  if (prensa.fase === "logo") return sino;
  const logo = (
    <span className={className ? `cp-hueco ${className}` : "cp-hueco"} data-compactando={compactando ? "" : undefined}>
      <LogoPrensa empresa={empresa} tam="mini" prensa={prensa} />
    </span>
  );
  return envolver ? envolver(logo) : logo;
}
