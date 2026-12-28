// El Recorrido conectado a los chats de verdad: arma los pasos con la lista que ya tiene la barra, lee el detalle sólo del paso que se
// ve y del que sigue, marca lo visto y manda por los caminos del chat. La pantalla en sí es Recorrido.tsx.
import { useEffect, useMemo, useRef, useState } from "react";
import type { Lider } from "../datos/contrato";
import { useProyectos } from "../datos/proyectos";
import { archivosDe, imagenesDe, textoConArchivos, type Archivo } from "../hilo/adjuntos";
import { useModelosVivos } from "../hilo/opciones";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { useMaquinas } from "../maquinas";
import { otraMaquina } from "../maquinas-puras";
import { MarcaModelo } from "../ui/MarcaModelo";
import type { Imagen } from "../../electron/imagenes";
import { anotarDetalle, anotarDicho, anotarFallo, desmarcarVisto, estadoRecorrido, marcarVisto, olvidarDetalle, useRecorridoEstado } from "./control";
import { detalleDe, mandarAlChat, modeloNuevo, pasosDe, responder, type Detalle } from "./datos";
import type { Destino } from "./destino";
import type { Paso } from "./pasos";
import { nombreDe } from "./Pedido";
import { Recorrido } from "./Recorrido";

/** Un chat nuevo con este pedido: lo arranca la barra, que además lo pone en su carpeta. */
export type PedidoNuevo = { texto: string; modelo: string; effort: string; proyecto: { slug: string; ruta: string } | null; imagenes: Imagen[] };

type Props = {
  lideres: readonly Lider[];
  alAbrir: (sid: string) => void;
  alNuevo: (p: PedidoNuevo) => Promise<void>;
  alSalir: () => void;
};

/** Cuánto se espera el detalle del primer paso antes de mostrarlo sin él. */
const ESPERA_MS = 2500;

export function PantallaRecorrido({ lideres, alAbrir, alNuevo, alSalir }: Props) {
  useIdioma();
  useModelosVivos();
  const e = useRecorridoEstado();
  const maquinas = useMaquinas();
  const todos = useProyectos();
  const proyectos = useMemo(() => todos.filter((p) => p.existe && p.estado !== "retirado"), [todos]);
  const vivos = useRef(lideres);
  vivos.current = lideres;
  const { pasos, siguen } = pasosDe(lideres, e.detalles, e.vistos, e.enSesion, Date.now());

  // Cada detalle se lee una vez por turno del chat (`ts`), y de a uno por vez.
  const pedidos = useRef(new Map<string, { ts: number; promesa: Promise<Detalle | null> }>());
  const detalle = (id: string, ts: number): Promise<Detalle | null> => {
    const ya = pedidos.current.get(id);
    if (ya && ya.ts === ts) return ya.promesa;
    const l = vivos.current.find((x) => x.id === id);
    if (!l) return Promise.resolve(null);
    const promesa = detalleDe(l).then(
      (d) => (anotarDetalle(id, d), d),
      () => (pedidos.current.delete(id), null),
    );
    pedidos.current.set(id, { ts, promesa });
    return promesa;
  };

  // La primera parada sale ya con su frase y sus fotos: nada salta después.
  const [lista, setLista] = useState(false);
  useEffect(() => {
    let vivo = true;
    const listo = () => vivo && setLista(true);
    const tope = setTimeout(listo, ESPERA_MS);
    const primero = pasos[0];
    void (primero ? detalle(primero.id, primero.ts) : Promise.resolve(null)).then(listo);
    return () => {
      vivo = false;
      clearTimeout(tope);
    };
  }, []);

  const ver = (vistosAhora: readonly Paso[]) => {
    const [actual, sigue] = vistosAhora;
    if (actual) {
      void detalle(actual.id, actual.ts);
      if (document.visibilityState === "visible") marcarVisto(actual.id, actual.ts);
    }
    if (sigue) void detalle(sigue.id, sigue.ts);
  };

  const alResponder = async (paso: Paso, texto: string) => {
    const l = vivos.current.find((x) => x.id === paso.id);
    try {
      const d = await detalle(paso.id, paso.ts);
      if (!l || !d) throw new Error(t("recorrido.yaNoEspera"));
      await responder(l, d, paso, texto);
      anotarFallo(null);
      marcarVisto(paso.id, paso.ts);
      // Lo que preguntaba ya no vale.
      pedidos.current.delete(paso.id);
    } catch (err) {
      desmarcarVisto(paso.id);
      anotarFallo(nombreDe(paso.titulo));
      pedidos.current.delete(paso.id);
      olvidarDetalle(paso.id);
      void detalle(paso.id, paso.ts);
      throw err;
    }
  };

  const alPedir = async (destino: Destino, texto: string, adjuntos: readonly (Imagen | Archivo)[]) => {
    const conTexto = textoConArchivos(texto, archivosDe(adjuntos.map((a, id) => ({ ...a, id }))), (ruta) => t("adjunto.linea", { ruta }));
    const imagenes = imagenesDe(adjuntos.map((a, id) => ({ ...a, id })));
    if (destino.tipo === "chat") {
      const l = vivos.current.find((x) => x.id === destino.sid);
      if (!l || l.caido) throw new Error(t("recorrido.yaNoEspera"));
      await mandarAlChat(l, conTexto, imagenes);
    } else {
      const p = proyectos.find((x) => x.ruta === destino.proyecto);
      await alNuevo({ texto: conTexto, ...modeloNuevo(), proyecto: p ? { slug: p.slug, ruta: p.ruta } : null, imagenes });
    }
    anotarFallo(null);
  };

  if (!lista) return <div className="rc rc-espera" role="status" aria-label={t("recorrido.nombre")} />;
  return (
    <Recorrido
      pasos={pasos}
      siguen={siguen}
      chats={lideres}
      proyectos={proyectos}
      inicial={{ ...(pasos.length && pasos.every((p) => p.id in estadoRecorrido().dichos) ? { paso: "fin" as const } : {}), contestados: estadoRecorrido().dichos }}
      srcDe={(f) => {
        for (const d of e.detalles.values()) {
          const src = d.fotos.get(f.ruta);
          if (src) return src;
        }
        return null;
      }}
      alVer={ver}
      alDicho={anotarDicho}
      soloAbrir={(id) => e.detalles.get(id)?.soloAbrir ?? null}
      alResponder={alResponder}
      alPedir={alPedir}
      alAbrir={alAbrir}
      alSaltear={alSalir}
      maquinaDe={(m) => otraMaquina(maquinas, m ?? undefined)?.nombre ?? null}
      herramientas={(destino) => {
        const l = destino.tipo === "chat" ? lideres.find((x) => x.id === destino.sid) : null;
        const m = l?.modelo ? { modelo: l.modelo, effort: l.effort } : modeloNuevo();
        return <MarcaModelo modelo={m.modelo} effort={m.effort} tam="compacto" tip={false} />;
      }}
    />
  );
}
