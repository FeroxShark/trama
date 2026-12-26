// El enganche de la memoria buscable en la barra (docs/diseno/memoria-buscable.md, pedazo 12): la lupa, qué hace Ctrl+K y qué abre el
// acierto elegido en el modal (BuscarMemoria.tsx): el hilo, el ítem del tablero o el archivo. Con la memoria apagada el modal abre igual y
// dice cómo activarla. La barra pone el estado (abierto o no) y de dónde sale cada hilo.
import { lazy, Suspense, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Settings, TextSearch, TriangleAlert } from "lucide-react";
import { es } from "../atajos";
import { fuente, leerConfigMemoria } from "../datos/fuente";
import type { ItemId } from "../datos/tablero";
import type { AciertoMemoria } from "../puente";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { nombreMaquina, useMaquinas } from "../maquinas";
import { pedirItem } from "../paneles/tablero-abrir";
import { archivoDeRuta, type ArchivoDeHerramienta } from "../../electron/archivo-ruta";
import { BuscarMemoria, rutaCorta } from "./BuscarMemoria";
import { traer } from "../perezoso";

// El visor sólo hace falta cuando no hay otra forma de abrir lo elegido.
const VerArchivo = lazy(() => traer("VerArchivo", () => import("../hilo/VerArchivo")).then((m) => ({ default: m.VerArchivo })));

type Tecla = Parameters<typeof es>[1] & { defaultPrevented: boolean; isComposing?: boolean };

/** ¿Esta tecla abre la memoria? No, si el campo donde se escribe ya la usó (`preventDefault`) o hay otro diálogo adelante. */
export const abreMemoria = (e: Tecla, hayDialogo: boolean): boolean => es("buscar", e) && !e.defaultPrevented && !e.isComposing && !hayDialogo;

export type Destino =
  | { que: "hilo"; id: string }
  | { que: "item"; id: ItemId }
  | { que: "archivo" };

/** A dónde lleva un acierto. Lo de otra máquina lleva su prefijo (`<máquina>:<id>`), como en la barra y en el tablero. */
export function destinoDe(r: AciertoMemoria): Destino {
  const conMaquina = (id: string) => (r.maquina ? `${r.maquina}:${id}` : id);
  if (r.fuente === "hilo") return { que: "hilo", id: conMaquina((r.ruta.split(/[\\/]/).pop() ?? "").replace(/\.hilo$/, "")) };
  if (r.fuente === "tablero") {
    const id = r.clave.replace(/^tablero:/, "");
    return { que: "item", id: r.maquina || !/^\d+$/.test(id) ? conMaquina(id) : Number(id) };
  }
  return { que: "archivo" };
}

export type Acciones = {
  hayHilo: (id: string) => boolean;
  abrirHilo: (id: string) => void;
  abrirItem: (id: ItemId) => void;
  /** Con la app del sistema; `false` si no pudo (el celular, o un tipo que no se abre afuera). */
  abrirArchivo: (ruta: string) => Promise<boolean>;
  /** En el visor de la app. */
  ver: (ruta: string, linea: number) => void;
  /** Un archivo que está en otra máquina: acá no se puede abrir. */
  sinAcceso: (ruta: string, maquina: string) => void;
};

export async function abrirAcierto(r: AciertoMemoria, a: Acciones): Promise<void> {
  const d = destinoDe(r);
  if (d.que === "item") return a.abrirItem(d.id);
  if (d.que === "hilo" && a.hayHilo(d.id)) return a.abrirHilo(d.id);
  // La misma ruta puede existir acá con otro contenido: lo remoto nunca se abre del disco de ésta.
  if (r.maquina) return a.sinAcceso(r.ruta, r.maquina);
  if (d.que === "archivo" && (await a.abrirArchivo(r.ruta))) return;
  a.ver(r.ruta, r.linea_inicio);
}

/** La lupa de la barra. Con líneas de texto: no se confunde con la del buscador de hilos, que está al lado. */
export function BotonMemoria({ abierto, alClic }: { abierto: boolean; alClic: () => void }) {
  useIdioma();
  return (
    <button type="button" className="memoria-abrir" aria-haspopup="dialog" aria-expanded={abierto} aria-label={t("memoria.atajo")} data-tip={t("memoria.atajoTip")} onClick={alClic}>
      <TextSearch size={16} strokeWidth={2} aria-hidden="true" />
    </button>
  );
}

export function AvisoApagada({ alAjustes }: { alAjustes: () => void }) {
  useIdioma();
  return (
    <div className="bm-apagada">
      <p>{t("memoria.ajustes.activarAyuda")}</p>
      <button type="button" onClick={alAjustes}>
        <Settings size={14} strokeWidth={2} aria-hidden="true" />
        {t("panel.ajustes")} → {t("memoria.ajustes.activar")}
      </button>
    </div>
  );
}

/** El diálogo del modal si la memoria está apagada (`activada: false`): ahí se cuelga el aviso. `null` prendida, cerrado o sin respuesta. */
function useDialogoApagado(abierto: boolean): HTMLElement | null {
  const [caja, setCaja] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (!abierto) return;
    let vigente = true;
    void leerConfigMemoria().then((r) => {
      if (vigente && r.ok && !r.datos.activada) setCaja(document.querySelector<HTMLElement>(".bm-fondo > .bm"));
    });
    return () => {
      vigente = false;
      setCaja(null);
    };
  }, [abierto]);
  return abierto ? caja : null;
}

/** Cuánto queda a la vista el aviso de que algo de otra máquina no se abre acá. */
const AVISO_MS = 8000;

type Props = {
  abierto: boolean;
  alCerrar: () => void;
  hayHilo: (id: string) => boolean;
  alAbrirHilo: (id: string) => void;
  alAjustes: () => void;
};

export function MemoriaDeLaBarra({ abierto, alCerrar, hayHilo, alAbrirHilo, alAjustes }: Props) {
  useIdioma();
  const maquinas = useMaquinas();
  const apagada = useDialogoApagado(abierto);
  const [visor, setVisor] = useState<{ a: ArchivoDeHerramienta; linea: number } | null>(null);
  const [remoto, setRemoto] = useState<{ ruta: string; maquina: string } | null>(null);
  useEffect(() => {
    if (!remoto) return;
    const reloj = setTimeout(() => setRemoto(null), AVISO_MS);
    return () => clearTimeout(reloj);
  }, [remoto]);

  const elegir = (r: AciertoMemoria) =>
    void abrirAcierto(r, {
      hayHilo,
      abrirHilo: alAbrirHilo,
      abrirItem: (id) => pedirItem({ id }),
      abrirArchivo: (ruta) => fuente.archivoAbrir(ruta),
      ver: (ruta, linea) => {
        const a = archivoDeRuta(ruta, "leer");
        if (a) setVisor({ a, linea });
      },
      sinAcceso: (ruta, maquina) => setRemoto({ ruta, maquina }),
    });

  return (
    <>
      <BuscarMemoria abierto={abierto} alCerrar={alCerrar} alElegir={elegir} />
      {apagada
        ? createPortal(
            <AvisoApagada
              alAjustes={() => {
                alCerrar();
                alAjustes();
              }}
            />,
            apagada,
          )
        : null}
      {visor ? (
        <Suspense fallback={null}>
          <VerArchivo a={visor.a} linea={visor.linea} alCerrar={() => setVisor(null)} />
        </Suspense>
      ) : null}
      {remoto
        ? createPortal(
            <p className="bm-remoto" role="status">
              <TriangleAlert size={16} strokeWidth={2} aria-hidden="true" />
              {t("archivo.noDisponible", { nombre: `${rutaCorta(remoto.ruta, 0)} (${nombreMaquina(maquinas, remoto.maquina)})` })}
            </p>,
            document.body,
          )
        : null}
    </>
  );
}
