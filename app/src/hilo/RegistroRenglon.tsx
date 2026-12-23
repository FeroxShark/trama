// Lo que entró al integrar un worker, como renglón en el chat que lo lanzó: cuántas cosas, en qué proyecto y de qué tipo. Sale de
// `registro:chat`, no del transcript: no se le manda al modelo, no se guarda con la conversación y no se copia con ella.
import { memo, useContext, useEffect, useId, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import { ChevronRight, CirclePlus, Cpu, GitCommitHorizontal, History, Palette, Shield, Type, Wrench, type LucideIcon } from "lucide-react";
import type { RenglonChat, TipoCambio } from "../../electron/registro-contrato.ts";
import { nombreCarpeta } from "../barra/arbol";
import { useTitulos } from "../barra/titulos";
import { fuente } from "../datos/fuente";
import { locale, t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { MODO } from "../modo";
import { firmaRenglones, leerRenglones, resumen, textoDe } from "./registro-renglon-logica";
import { anotar, type Seguidor, seguir } from "./seguir";
import { SostenerLectura } from "./VerTodo";
import "./registro-renglon.css";

const ICONOS: Record<TipoCambio, LucideIcon> = { nuevo: CirclePlus, arreglo: Wrench, aspecto: Palette, seguridad: Shield, sistema: Cpu, textos: Type };
const iconoDeTipo = (tipo: TipoCambio | null) => (tipo ? ICONOS[tipo] : GitCommitHorizontal);
const palabra = (tipo: TipoCambio | null) => t(`registroChat.tipo.${tipo ?? "otro"}`);
const fecha = (ms: number) => new Date(ms).toLocaleDateString(locale(), { day: "numeric", month: "long" });

/** Cambia lo que hay en el chat sin correr lo que se está leyendo: pegado al fondo sigue pegado; si no, el primer renglón a la vista se queda donde está. */
function sinMover(z: HTMLElement | null, seg: Seguidor, cambio: () => void) {
  if (!z || seg.pegado) {
    flushSync(cambio);
    if (z) seguir(z, seg);
    return;
  }
  const arriba = z.getBoundingClientRect().top;
  const ancla = [...(z.firstElementChild?.children ?? [])].find((n) => n.getClientRects().length > 0 && n.getBoundingClientRect().bottom > arriba);
  const antes = ancla?.getBoundingClientRect().top ?? 0;
  flushSync(cambio);
  if (ancla?.isConnected) z.scrollTop += ancla.getBoundingClientRect().top - antes;
  anotar(z, seg);
}

/**
 * Los renglones del chat `sid`, lo más viejo primero. Se vuelven a pedir al abrirlo, cuando el Registro avisa, al volver a la
 * ventana y cada vez que cambia `novedad` (un mensaje nuevo o el fin de un turno: ahí es donde se integra).
 */
export function useRegistroChat(sid: string, novedad: string, zona: RefObject<HTMLElement | null>, seg: Seguidor): RenglonChat[] {
  const [estado, setEstado] = useState<{ sid: string; lista: RenglonChat[] }>({ sid: "", lista: [] });
  const visto = useRef("");
  const [aviso, setAviso] = useState(0);
  useEffect(() => {
    const otra = () => setAviso((n) => n + 1);
    const soltar = fuente.alRegistro(otra);
    window.addEventListener("focus", otra);
    return () => {
      soltar();
      window.removeEventListener("focus", otra);
    };
  }, []);
  useEffect(() => {
    if (!sid) return;
    let vigente = true;
    fuente.registroDelChat(sid).then(
      (x) => {
        if (!vigente) return;
        const lista = leerRenglones(x);
        const firma = `${sid} ${firmaRenglones(lista)}`;
        if (firma === visto.current) return;
        visto.current = firma;
        sinMover(zona.current, seg, () => setEstado({ sid, lista }));
      },
      () => {},
    );
    return () => {
      vigente = false;
    };
  }, [sid, novedad, aviso, zona, seg]);
  return estado.sid === sid ? estado.lista : VACIO;
}
const VACIO: RenglonChat[] = [];

function Tipo({ tipo }: { tipo: TipoCambio | null }) {
  const Icono = iconoDeTipo(tipo);
  return (
    <span className="reg-tipo" data-tipo={tipo ?? "otro"}>
      <Icono size={14} strokeWidth={1.8} aria-hidden="true" />
      {palabra(tipo)}
    </span>
  );
}

function Texto({ r, proyecto }: { r: RenglonChat; proyecto: string | null }) {
  const { texto, mas } = textoDe(r);
  return (
    <span className="reg-frase" data-revertido={r.revertido ? "" : undefined}>
      {r.revertido ? <span className="reg-revertido">{t("registroChat.revertido")}</span> : null}
      <span>{texto ?? t("registroChat.sinFrase")}</span>
      {mas ? <span className="reg-suave"> {t("registroChat.yMas", { n: mas })}</span> : null}
      {proyecto ? <span className="reg-suave"> {t("registroChat.en", { p: proyecto })}</span> : null}
    </span>
  );
}

/** Lo integrado entre dos mensajes: uno solo va entero en una línea; varios, juntos en una que se abre. */
export const RegistroRenglon = memo(function RegistroRenglon({ grupo, abiertoDeEntrada = false }: { grupo: RenglonChat[]; abiertoDeEntrada?: boolean }) {
  useIdioma();
  const titulos = useTitulos();
  const sostener = useContext(SostenerLectura);
  const [abierto, setAbierto] = useState(abiertoDeEntrada);
  const lista = useId();
  const nombre = (p: string) => nombreCarpeta(p, MODO.usuario, t("barra.home"), titulos[p]);

  if (grupo.length === 1) {
    const r = grupo[0];
    return (
      <div className="reg-chat reg-uno" role="note" aria-label={t("registroChat.aria")}>
        <History size={16} strokeWidth={1.8} aria-hidden="true" />
        <span className="reg-uno-cuerpo">
          <Tipo tipo={r.tipo} />
          <Texto r={r} proyecto={nombre(r.proyecto)} />
        </span>
      </div>
    );
  }

  const { proyectos, tipos, revertidos } = resumen(grupo);
  const desde = fecha(grupo[0].ts);
  const hasta = fecha(grupo[grupo.length - 1].ts);
  return (
    <div className="reg-chat reg-varios" role="group" aria-label={t("registroChat.aria")} data-abierto={abierto ? "" : undefined}>
      <button
        type="button"
        className="reg-cab"
        aria-expanded={abierto}
        aria-controls={abierto ? lista : undefined}
        onClick={(e) => sostener(() => setAbierto((v) => !v), e.currentTarget)}
      >
        <History size={16} strokeWidth={1.8} aria-hidden="true" />
        <span className="reg-titulo">
          {t("registroChat.cambio")} <b>{t("registroChat.cosas", { n: grupo.length })}</b> {proyectos.length === 1 ? t("registroChat.en", { p: nombre(proyectos[0]) }) : t("registroChat.enVarios", { n: proyectos.length })}
          {revertidos ? <span className="reg-revertido">{t(revertidos === 1 ? "registroChat.unRevertido" : "registroChat.revertidos", { n: revertidos })}</span> : null}
        </span>
        {abierto ? null : (
          <span className="reg-marcas">
            {tipos.map((tipo) => {
              const Icono = iconoDeTipo(tipo);
              return (
                <span key={tipo ?? "otro"} className="reg-tipo" data-tipo={tipo ?? "otro"} role="img" aria-label={palabra(tipo)} title={palabra(tipo)}>
                  <Icono size={16} strokeWidth={1.8} aria-hidden="true" />
                </span>
              );
            })}
          </span>
        )}
        <ChevronRight className="reg-flecha" size={16} strokeWidth={1.8} aria-hidden="true" />
      </button>
      {abierto ? (
        <div id={lista} className="reg-cuerpo">
          <ul>
            {grupo.map((r, i) => (
              <li key={`${r.corrida}.${i}`}>
                <Tipo tipo={r.tipo} />
                <Texto r={r} proyecto={proyectos.length > 1 ? nombre(r.proyecto) : null} />
              </li>
            ))}
          </ul>
          <div className="reg-pie">{desde === hasta ? hasta : t("registroChat.entre", { desde, hasta })}</div>
        </div>
      ) : null}
    </div>
  );
});
