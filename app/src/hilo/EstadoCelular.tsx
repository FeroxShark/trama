// «Cómo va» en el celular: la píldora de arriba de la caja y la hoja con lo que te toca, lo que corre (con Parar) y lo hecho. Los datos son los
// de siempre: los arma EstadoChat.tsx y acá sólo cambia el orden y la forma (HojaCelular.tsx).
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Check, CirclePause } from "lucide-react";
import { useRemoto } from "../barra/Fila";
import { Reloj } from "../barra/piezas";
import type { Hilo, Lider } from "../datos/contrato";
import { fuente } from "../datos/fuente";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { MODO } from "../modo";
import { estaEnMarcha } from "../paneles/mision-logica";
import { mensaje } from "../puente";
import { pintorHace } from "../tiempo";
import { Girando } from "../ui/Girando";
import { abrirEstado, cerrarEstado, type Abierta } from "./estado-chat-abierto";
import type { EstadoChat, FilaWorker } from "./estado-chat-logica";
import { EstadoTexto, FilaHecho, FilaTuya, ICONO, nombreDe, Numero, Parte } from "./EstadoChat";
import { HojaCelular, Pildora } from "./HojaCelular";

type Props = {
  l: Lider;
  corridas: readonly Hilo[];
  abierta: Abierta | null;
  estado: EstadoChat | null;
  cargando: boolean;
  falla: boolean;
  ocupado: boolean;
  alAbrirHilo?: (id: string) => void;
  /** «Me voy a dormir» o lo que pasó mientras no estabas, si es lo que se abrió. */
  otra: ReactNode;
};

export function EstadoCelular(p: Props) {
  useIdioma();
  const { l, corridas, abierta, estado } = p;
  const corren = corridas.filter(estaEnMarcha).length;
  const que = abierta?.dormir ? "dormir" : abierta?.noche ? "noche" : "estado";
  const nombre = t(que === "dormir" ? "dormir.titulo" : que === "noche" ? "dormir.mientras" : "estadoChat.titulo");
  const desde = que === "estado" ? (abierta?.ausente ?? null) : null;
  const fue = useMemo(() => (desde === null ? null : pintorHace(desde, () => `${t("estadoChat.teFuiste")} `)), [desde]);
  return (
    <>
      <HojaCelular
        abierta={!!abierta && (!!p.otra || !!estado)}
        clave={que}
        nombre={nombre}
        conCaja={que === "estado"}
        alCerrar={() => cerrarEstado(l.id)}
        cabecera={
          <p className="hoja-cab-t">
            {nombre}
            {fue ? <Reloj className="hoja-cab-n" pintor={fue} /> : null}
          </p>
        }
      >
        {p.otra ?? (estado ? <Cuerpo {...p} estado={estado} /> : null)}
      </HojaCelular>
      <Pildora
        icono={corren ? <Girando className="hoja-pil-i" size={20} strokeWidth={2.4} /> : <Check className="hoja-pil-i" size={20} strokeWidth={2} aria-hidden="true" />}
        titulo={t("estadoChat.titulo")}
        detalle={corren ? t(corren === 1 ? "hoja.trabaja1" : "hoja.trabajaN", { n: corren }) : t(p.ocupado ? "estadoChat.soloLider" : "estadoChat.sinCorrer")}
        abierta={!!abierta}
        alAbrir={() => abrirEstado(l.id)}
      />
    </>
  );
}

function Cuerpo({ l, corridas, estado, cargando, falla, alAbrirHilo }: Props & { estado: EstadoChat }) {
  const [numeros, setNumeros] = useState(MODO.captura === "lider-estado" && !!MODO.variante?.endsWith("numeros"));
  const { hecho, tanda, tuyo, nuevas, quedan } = estado;
  const hayNumeros = hecho.some((x) => x.numero) || tanda.filas.length > 0 || tuyo.some((x) => x.item !== null);
  const porId = new Map(corridas.map((h) => [h.id, h]));
  const marchan = corridas.filter(estaEnMarcha);
  return (
    <div className="hoja-estado" aria-busy={cargando || undefined}>
      <Parte tuyo titulo={t("estadoChat.tuyo")} nota={null} vacio={t(cargando ? "estadoChat.leyendo" : "estadoChat.sinTuyo")} lista={tuyo} tope={3}>
        {(x) => <FilaTuya key={x.clave} x={x} numeros={numeros} />}
      </Parte>
      <div className="hoja-corre">
        <Parte titulo={t("estadoChat.corre")} nota={null} vacio={t(l.ocupado ? "estadoChat.soloLider" : "estadoChat.sinCorrer")} lista={tanda.filas} tope={3}>
          {(f) => <FilaCorre key={f.id} f={f} h={porId.get(f.id) ?? null} numeros={numeros} alAbrir={alAbrirHilo} />}
        </Parte>
        {marchan.length > 1 ? <Parar hilos={marchan} nombre={t("hoja.pararTodo")} texto={t("hoja.pararTodo")} suelto /> : null}
      </div>
      <Parte
        titulo={t("estadoChat.hecho")}
        nota={nuevas ? t(nuevas === 1 ? "estadoChat.nueva1" : "estadoChat.nuevaN", { n: nuevas }) : null}
        vacio={cargando ? t("estadoChat.leyendo") : falla ? t("estadoChat.sinLeer") : t("estadoChat.sinHecho")}
        lista={hecho}
        tope={4}
      >
        {(x) => <FilaHecho key={x.clave} x={x} numeros={numeros} />}
      </Parte>
      {quedan || hayNumeros ? (
        <footer className="hoja-estado-pie">
          {quedan ? <span>{t(quedan === 1 ? "estadoChat.queda1" : "estadoChat.quedaN", { n: quedan })}</span> : null}
          {hayNumeros ? (
            <button type="button" className="hoja-lnk" aria-pressed={numeros} onClick={() => setNumeros((v) => !v)}>
              {t(numeros ? "estadoChat.ocultarNumeros" : "estadoChat.verNumeros")}
            </button>
          ) : null}
        </footer>
      ) : null}
    </div>
  );
}

function FilaCorre({ f, h, numeros, alAbrir }: { f: FilaWorker; h: Hilo | null; numeros: boolean; alAbrir?: (id: string) => void }) {
  const remoto = useRemoto(h);
  const Icono = ICONO[f.estado];
  return (
    <li>
      <div className="hoja-wk" data-s={f.estado}>
        {f.estado === "corre" ? <Girando className="ech-i" size={20} strokeWidth={2.4} /> : <Icono className="ech-i" size={20} strokeWidth={2} aria-hidden="true" />}
        <button type="button" className="hoja-wk-t" disabled={!alAbrir} onClick={() => alAbrir?.(f.id)}>
          <span className="ech-n">{nombreDe(f)}</span>
          <EstadoTexto f={f} />
        </button>
        {h && estaEnMarcha(h) && (!remoto || remoto.manda) ? <Parar hilos={[h]} nombre={t("hoja.pararDe", { nombre: nombreDe(f) })} texto={t("accion.parar")} /> : null}
      </div>
      {numeros ? <Numero n={f.numero} /> : null}
    </li>
  );
}

/** Parar pide un segundo toque en el mismo lugar: un toque de paso no corta el trabajo de nadie. */
function Parar({ hilos, nombre, texto, suelto = false }: { hilos: readonly Hilo[]; nombre: string; texto: string; suelto?: boolean }) {
  const [fase, setFase] = useState<"nada" | "seguro" | "parando">("nada");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (fase !== "seguro") return;
    const reloj = setTimeout(() => setFase("nada"), 4000);
    return () => clearTimeout(reloj);
  }, [fase]);
  const tocar = () => {
    if (fase === "nada") return setFase("seguro");
    setFase("parando");
    setError(null);
    void Promise.allSettled(hilos.map((h) => fuente.parar(h))).then((rs) => {
      const mal = rs.find((r) => r.status === "rejected");
      if (!mal) return;
      setFase("nada");
      setError(mensaje(mal.reason));
    });
  };
  const dice = fase === "seguro" ? t("hoja.pararSeguro") : fase === "parando" ? t("accion.parando") : texto;
  return (
    <>
      <button type="button" className={suelto ? "hoja-lnk hoja-parar" : "hoja-b hoja-parar"} data-fase={fase} aria-label={fase === "nada" ? nombre : `${nombre}. ${dice}`} disabled={fase === "parando"} onClick={tocar}>
        {suelto ? null : <CirclePause size={16} strokeWidth={2} aria-hidden="true" />}
        {dice}
      </button>
      {error ? (
        <p className="caja-error hoja-parar-error" role="alert">
          {error}
        </p>
      ) : null}
    </>
  );
}
