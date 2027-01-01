// La tarjeta de un worker que trabaja: arriba quién es y en qué anda, y el resto una pantalla en vivo con lo que escribe o lee, el
// comando que corre o su salida, o la foto que mira. Qué mostrar lo decide `cajita-logica.ts`; el lugar y el tamaño, `flujo-mapa.ts`.
import { memo, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useSyncExternalStore, type CSSProperties, type RefObject } from "react";
import { Brain, Check, Clock, FileText, Image as IconoImagen, Network, Pencil, Search, SquareTerminal, X, type LucideIcon } from "lucide-react";
import { t as tr } from "../../i18n";
import { decir, dichoDe, unaLinea } from "../actividad-logica";
import { MaquinaDelChat, SidDelChat } from "../maquina-chat";
import { ImagenLocal } from "../Imagenes";
import { LogoHijo } from "../LogoTrabaja";
import { resaltar } from "../resaltar";
import { escenaDeWorker } from "../trabajando";
import type { EstadoTrabajo, RenglonTrabajo, Trabajando } from "../trabajando-tipos";
import { useWorkerVivo } from "../useWorkerVivo";
import { extension } from "../worker-datos";
import { Tooltip } from "../../ui/apoyo";
import { cajitaDe, MINIMO_IMAGEN_MS, ventanaDeRenglones, type Cajita } from "./cajita-logica";
import type { NodoFlujo } from "./flujo-logica";
import type { Vivos } from "./flujo-vivos";
import "./flujo-pantalla.css";

/** El único que pide: un pedido para todos los que corren. Redibuja sólo esto; las tarjetas se enteran por `vivos`. */
export function Latido({ ids, vivos, donde }: { ids: readonly string[]; vivos: Vivos; donde: RefObject<Element | null> }) {
  const { vistas } = useWorkerVivo(ids, null, ids.length > 0, donde);
  useLayoutEffect(() => vivos.publicar(vistas), [vistas, vivos]);
  return null;
}

const ICONOS: Partial<Record<EstadoTrabajo, LucideIcon>> = {
  leyendo: FileText,
  escribiendo: Pencil,
  corriendo: SquareTerminal,
  mirando: IconoImagen,
  buscando: Search,
  delegando: Network,
  esperando: Clock,
};

const mayus = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Lo que se ve en la pantalla: se queda con lo anterior mientras piensa, y una foto al menos `MINIMO_IMAGEN_MS`. */
function useCajita(escena: Trabajando | null): Cajita {
  const previa = useRef<Cajita | null>(null);
  const [, latir] = useReducer((x: number) => x + 1, 0);
  const ahora = Date.now();
  const cajita = (previa.current = cajitaDe(previa.current, escena, ahora));
  const falta = cajita.tipo === "imagen" && cajita.calma ? cajita.desde + MINIMO_IMAGEN_MS - ahora : 0;
  useEffect(() => {
    if (falta <= 0) return;
    const reloj = window.setTimeout(latir, falta + 20);
    return () => window.clearTimeout(reloj);
  }, [falta]);
  return cajita;
}

const Codigo = memo(function Codigo({ texto, lang }: { texto: string; lang: string }) {
  return <>{resaltar(texto, lang).map((x, i) => (x.c ? <span key={i} data-c={x.c}>{x.t}</span> : x.t))}</>;
});

/** La sangría que comparten todos los renglones a la vista se saca: en una tarjeta angosta vale más el código. */
function sinSangria(renglones: readonly RenglonTrabajo[]): string[] {
  const textos = renglones.map((r) => r.texto.replace(/\t/g, "  "));
  const comun = Math.min(...textos.filter((s) => s.trim()).map((s) => s.length - s.trimStart().length), Infinity);
  return Number.isFinite(comun) ? textos.map((s) => s.slice(comun)) : textos;
}

const MARCA_BIEN = /^\s*(?:✓|✔|√)\s*/;
const MARCA_MAL = /^\s*(?:✗|✘|✖|×)\s*/;

function Renglon({ marca, texto, k, lang, punta }: { marca: "mas" | "menos" | "bien" | "mal" | "pedido" | null; texto: string; k: string; lang: string | null; punta?: boolean }) {
  return (
    <span className="flujo-rg" data-k={k} data-punta={punta ? "" : undefined}>
      <span className="flujo-rg-m">
        {marca === "mas" ? "+" : marca === "menos" ? "−" : marca === "pedido" ? "$" : marca === "bien" ? <Check size={12} strokeWidth={2.4} /> : marca === "mal" ? <X size={12} strokeWidth={2.4} /> : null}
      </span>
      <span className="flujo-rg-t">{lang === null || k === "menos" ? texto : <Codigo texto={texto} lang={lang} />}</span>
    </span>
  );
}

function Contenido({ cajita, filas, ahora, Icono }: { cajita: Cajita; filas: number; ahora: string; Icono: LucideIcon }) {
  if (cajita.tipo === "imagen" && cajita.imagen)
    return (
      <span className="flujo-foto">
        <ImagenLocal key={cajita.imagen} ruta={cajita.imagen} alt={cajita.titulo ?? ""} />
      </span>
    );
  if (cajita.tipo === "codigo") {
    const v = ventanaDeRenglones(cajita, filas);
    const lang = extension(cajita.titulo ?? "");
    const textos = sinSangria(v.renglones);
    return (
      <>
        {v.renglones.map((r, i) => (
          <Renglon key={`${v.desde + i}:${r.k}`} marca={r.k === "mas" ? "mas" : r.k === "menos" ? "menos" : null} k={r.k} texto={textos[i]!} lang={lang} punta={v.punta === i} />
        ))}
      </>
    );
  }
  if (cajita.tipo === "consola") {
    const pedido = cajita.titulo;
    const v = ventanaDeRenglones(cajita, pedido ? filas - 1 : filas);
    return (
      <>
        {pedido ? <Renglon marca="pedido" k="pedido" texto={pedido} lang={null} /> : null}
        {v.renglones.map((r, i) => {
          const marca = MARCA_MAL.test(r.texto) ? "mal" : MARCA_BIEN.test(r.texto) ? "bien" : r.k === "mal" && v.desde + i === cajita.renglones.length - 1 ? "mal" : r.k === "bien" ? "bien" : null;
          return <Renglon key={v.desde + i} marca={marca} k={marca === "mal" ? "mal" : r.k} texto={r.texto.replace(MARCA_BIEN, "").replace(MARCA_MAL, "")} lang={null} />;
        })}
      </>
    );
  }
  if (cajita.tipo === "comando")
    return (
      <span className="flujo-orden" style={{ "--filas": filas } as CSSProperties}>
        {ventanaDeRenglones(cajita, filas).renglones.map((r, i) => (
          <Renglon key={i} marca={i === 0 ? "pedido" : null} k={i === 0 ? "pedido" : "orden"} texto={r.texto.replace(/\t/g, "  ")} lang={null} />
        ))}
      </span>
    );
  // Todavía no trajo nada: en qué anda, con su ícono.
  return (
    <span className="flujo-pensando">
      <Icono size={20} strokeWidth={1.7} />
      <span>{ahora}</span>
    </span>
  );
}

type Props = {
  n: NodoFlujo;
  vivos: Vivos;
  modelo: string | null;
  /** Ancho de la tarjeta en px del mapa: ancha, dice la frase entera y la letra crece. */
  ancho: number;
  /** Alto de la pantalla (px con la letra en 16) y cuánto vale uno. */
  alto: number;
  u: number;
  celular: boolean;
  seVa: string | undefined;
  idHace: string;
};

export const TarjetaViva = memo(function TarjetaViva({ n, vivos, modelo, ancho, alto, u, celular, seVa, idHace }: Props) {
  const id = n.hilo!.id;
  const [escuchar, leer] = useMemo(() => [(fn: () => void) => vivos.escuchar(id, fn), () => vivos.de(id)] as const, [vivos, id]);
  const vista = useSyncExternalStore(escuchar, leer, leer);
  const escena = useMemo<Trabajando | null>(() => (vista ? { ...escenaDeWorker(vista.paso), desde: 0, workers: [], resumen: null } : null), [vista]);
  const cajita = useCajita(escena);

  const frase = !vista ? n.subtitulo : vista.paso ? mayus(decir(escena?.dicho ?? dichoDe(vista.paso.nombre, vista.paso.entrada))) : tr("trabaja.pensando");
  const larga = ancho >= 400 * u;
  // En una tarjeta angosta va el archivo o el comando y, sin él, la primera palabra («Escribiendo»): así no queda cortado.
  // Del comando, sin el `cd …` del principio (el de `que` queda cuando viene en un renglón aparte).
  const que = escena?.estado === "corriendo" && escena.comando?.length ? unaLinea(escena.comando.join(" ")) : escena?.que;
  const corta = escena && escena.estado !== "pensando" ? (que ?? frase.split(" ")[0]!) : frase;
  const hace = larga ? frase : corta;
  const Icono = (escena && ICONOS[escena.estado]) || Brain;
  const grande = !celular && ancho >= 440 * u;
  // El renglón y el aire de la pantalla miden lo mismo que en `flujo-pantalla.css`.
  const filas = Math.max(1, Math.floor((alto - 16) / (grande ? 22 : 20)));

  return (
    <>
      <span className="flujo-logo" aria-hidden="true">
        <LogoHijo modelo={modelo} escena={escena} deEntrada />
      </span>
      <strong className="flujo-tit">{n.titulo}</strong>
      <Tooltip texto={seVa} alPaso>
        <span className="flujo-tiempo">{n.tiempo}</span>
      </Tooltip>
      <span className="flujo-hace" id={idHace}>
        <Icono size={14} strokeWidth={1.9} aria-hidden="true" />
        <span>{n.sinLider ? `${tr("barra.sinJefe")} · ${hace}` : hace}</span>
      </span>
      <span className="flujo-meta">{n.modelo}</span>
      <SidDelChat.Provider value={id}>
        <MaquinaDelChat.Provider value={n.hilo!.maquina ?? null}>
          <span className="flujo-pantalla" data-tipo={cajita.tipo} data-calma={cajita.calma ? "" : undefined} data-grande={grande ? "" : undefined} aria-hidden="true">
            <span key={`${cajita.tipo}:${cajita.clave}`} className="flujo-pantalla-c">
              <Contenido cajita={cajita} filas={filas} ahora={frase} Icono={Icono} />
            </span>
          </span>
        </MaquinaDelChat.Provider>
      </SidDelChat.Provider>
    </>
  );
});
