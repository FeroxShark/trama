// La píldora de abajo de la lista del celular: contesta «¿falta algo?» siempre en el mismo lugar, cerca del pulgar. Con algo que espera,
// tocarla abre ese chat, donde la pregunta sube sola; sin conexión (o con la otra PC apagada) crece hasta decir qué pasa y qué se puede hacer.
// Qué dice en cada caso lo decide `pildora-celular-logica.ts`.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, ChevronUp, Hand, MonitorOff, Unplug } from "lucide-react";
import { reintentarConexion, useConexionPc } from "../conexion-pc";
import { fuente } from "../datos/fuente";
import { locale, t, textoMain } from "../i18n";
import { useIdioma } from "../i18n/react";
import { usePc } from "../pc";
import { Girando } from "../ui/Girando";
import { HojaLista } from "./HojaLista";
import { EtiquetaMaquina } from "./Maquina";
import { maquinaDeChat, pildoraDe, textoPedido, textoPildora, type ChatCelular, type GruposCelular } from "./pildora-celular-logica";
import "./pildora-celular.css";

const hora = (ms: number) => new Date(ms).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
/** Cuánto se ve «Probando…» si no volvió. */
const PROBANDO_MS = 4000;

/** Lo que pregunta un líder. Se lee cuando cambia quién pregunta; mientras no llega, la píldora dice el nombre del chat. */
function usePedido(c: ChatCelular | null): string | null {
  const sid = c?.lider && c.destino.lider ? c.lider.id : null;
  const clave = sid ? `${sid}:${c!.desde}` : null;
  const [visto, setVisto] = useState<{ clave: string; texto: string | null } | null>(null);
  useEffect(() => {
    if (!sid || !clave) return;
    let vivo = true;
    fuente.liderPendientes(sid).then(
      (ps) => vivo && setVisto({ clave, texto: textoPedido(ps[0]) }),
      () => {},
    );
    return () => {
      vivo = false;
    };
  }, [sid, clave]);
  return clave && visto?.clave === clave ? visto.texto : null;
}

type Props = {
  /** Todos los chats, sin filtros ni búsqueda. */
  todos: GruposCelular;
  /** Los datos ya llegaron: antes no se sabe si falta algo. */
  lista: boolean;
  abierta: boolean;
  alCrecer: (si: boolean) => void;
  alAbrir: (c: ChatCelular) => void;
};

export function PildoraCelular({ todos, lista, abierta, alCrecer, alAbrir }: Props) {
  useIdioma();
  const conexion = useConexionPc();
  const pc = usePc();
  const p = useMemo(() => (lista || conexion.estado !== "bien" ? pildoraDe(todos, { conexion: conexion.estado, pc: pc?.estado }) : null), [todos, lista, conexion.estado, pc?.estado]);
  const primero = p?.caso === "espera" ? p.chats[0] : null;
  const pedido = usePedido(primero);
  const [probando, setProbando] = useState(false);
  useEffect(() => {
    if (!probando) return;
    const reloj = setTimeout(() => setProbando(false), PROBANDO_MS);
    return () => clearTimeout(reloj);
  }, [probando]);
  const crece = p?.caso === "pc" || (p?.caso === "sin" && !p.vieja);
  // Volvió la conexión con la hoja arriba: ya no hay nada que decir, se baja sola.
  useEffect(() => {
    if (abierta && !crece) alCrecer(false);
  }, [abierta, crece]);
  // Lo que se toca es lo que se veía al apoyar el dedo, aunque en el medio llegue otro.
  const apoyado = useRef<ChatCelular | null>(null);
  // Al bajar, la hoja sigue diciendo lo último.
  const dicho = useRef<{ titulo: string; cuerpo: ReactNode }>({ titulo: "", cuerpo: null });

  const texto = p ? textoPildora(p, { pregunta: (c) => c.pregunta ?? pedido, ultimo: conexion.ultimo, pc: pc?.nombre, hora }) : null;
  if (crece && texto) {
    const caida = p?.caso === "sin";
    dicho.current = {
      titulo: texto.titulo,
      cuerpo: (
        <>
          <p className="pc-que">{caida ? t("lc.sinQue") : t(p?.caso === "pc" && p.estado === "prendiendo" ? "lc.pcPrendiendo" : "lc.pcApagada")}</p>
          {caida && conexion.ultimo ? <p className="pc-ult">{texto.detalle}</p> : null}
          {!caida && pc?.error ? (
            <p className="pc-mal" role="alert">
              {t("pc.fallo", { e: textoMain(pc.error) })}
            </p>
          ) : null}
          {caida ? (
            <button
              type="button"
              className="lc-b"
              data-prim=""
              aria-disabled={probando || undefined}
              onClick={() => {
                if (probando) return;
                setProbando(true);
                reintentarConexion();
              }}
            >
              {t(probando ? "lc.reintentando" : "lc.reintentar")}
            </button>
          ) : pc?.estado === "apagada" ? (
            <button type="button" className="lc-b" data-prim="" onClick={() => fuente.prenderPc()}>
              {t("lc.prender")}
            </button>
          ) : null}
        </>
      ),
    };
  }
  const icono = !p ? null : p.caso === "espera" ? (
    <span className="lc-marca" data-m="espera">
      <Hand strokeWidth={2.4} aria-hidden="true" />
    </span>
  ) : p.caso === "sin" ? (
    <Unplug size={20} strokeWidth={2} aria-hidden="true" />
  ) : p.caso === "pc" ? (
    p.estado === "prendiendo" ? <Girando size={20} strokeWidth={2.4} /> : <MonitorOff size={20} strokeWidth={2} aria-hidden="true" />
  ) : (
    <Check size={20} strokeWidth={2.2} aria-hidden="true" />
  );
  const cuerpo = texto ? (
    <>
      <span className="pc-ico">{icono}</span>
      <span className="pc-t">
        <b>
          {texto.titulo}
          {primero ? <EtiquetaMaquina maquina={maquinaDeChat(primero)} size={15} soloOtra /> : null}
        </b>
        <small>{texto.detalle}</small>
      </span>
    </>
  ) : null;
  const toca = crece || primero !== null;
  return (
    <>
      <div className="pc-zona" data-caso={p?.caso} data-crecida={(abierta && crece) || undefined} role="status">
        {!p ? null : toca ? (
          <button
            type="button"
            className="pc"
            aria-haspopup={crece ? "dialog" : undefined}
            aria-expanded={crece ? abierta : undefined}
            onPointerDown={() => (apoyado.current = primero)}
            onClick={(e) => {
              const c = e.detail ? apoyado.current : primero;
              if (crece) alCrecer(true);
              else if (c) alAbrir(c);
            }}
          >
            {cuerpo}
            <ChevronUp className="pc-ir" size={20} strokeWidth={2} aria-hidden="true" />
          </button>
        ) : (
          <div className="pc">{cuerpo}</div>
        )}
      </div>
      <HojaLista abierta={abierta && crece} titulo={dicho.current.titulo} alCerrar={() => alCrecer(false)} alAbrir={() => alCrecer(true)}>
        <div className="pc-carta">{dicho.current.cuerpo}</div>
      </HojaLista>
    </>
  );
}
