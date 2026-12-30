// El audio o el video que un mensaje nombra como una imagen (`![descripción](ruta)`): se escucha ahí mismo, en la PC y en el
// celular, con controles propios. Los bytes no pasan por ningún canal: el reproductor los pide por partes a `/medio` (remoto.ts)
// o, en la ventana que carga del disco, al protocolo propio (main.ts). Nunca arranca solo. Los permisos los decide el main.
import { memo, useContext, useEffect, useRef, useState, type CSSProperties } from "react";
import { Download, FileAudio, FileVideo, Lock, Maximize, Minimize, Pause, Play, RotateCcw, SquareArrowOutUpRight } from "lucide-react";
import { nombreDe } from "../../electron/imagen-ruta";
import { claseDeMedio, direccionDeMedio } from "../../electron/medio-ruta";
import { fuente } from "../datos/fuente";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { esVentana } from "../puente";
import { useCerca } from "./imagenes-pedir";
import { MaquinaDelChat, SidDelChat } from "./maquina-chat";
import { tomarSonido } from "./medio-sonando";
import "./reproductor.css";

type Falla = "falta" | "protegida" | "formato" | "maquina" | "red";

/** La forma y la duración ya vistas: al volver a dibujar un video su lugar mide lo mismo y el chat no salta. */
const vistos = new Map<string, { forma?: number; dura?: number }>();
const anotar = (ruta: string, x: { forma?: number; dura?: number }) => {
  vistos.set(ruta, { ...vistos.get(ruta), ...x });
  if (vistos.size > 200) vistos.delete(vistos.keys().next().value!);
};

/** `0:12`, `1:02:03`; `–:––` mientras no se sabe. */
function reloj(s: number | null): string {
  if (s === null || !Number.isFinite(s) || s < 0) return "–:––";
  const n = Math.floor(s);
  const dos = (x: number) => String(x).padStart(2, "0");
  const h = Math.floor(n / 3600);
  return h ? `${h}:${dos(Math.floor(n / 60) % 60)}:${dos(n % 60)}` : `${Math.floor(n / 60)}:${dos(n % 60)}`;
}

/** `bajo`: el de una ruta nombrada en un renglón, que suele venir de a varios. */
export const Medio = memo(function Medio({ ruta, alt, bajo = false }: { ruta: string; alt?: string; bajo?: boolean }) {
  useIdioma();
  const sid = useContext(SidDelChat);
  const maquina = useContext(MaquinaDelChat);
  const video = claseDeMedio(ruta) === "video";
  const nombre = alt?.trim() || nombreDe(ruta);
  const caja = useRef<HTMLSpanElement>(null);
  const el = useRef<HTMLVideoElement>(null);
  const [falla, setFalla] = useState<Falla | null>(null);
  const [suena, setSuena] = useState(false);
  const [empezo, setEmpezo] = useState(false);
  const [va, setVa] = useState(0);
  const [dura, setDura] = useState<number | null>(() => vistos.get(ruta)?.dura ?? null);
  const [forma, setForma] = useState<number>(() => vistos.get(ruta)?.forma ?? 16 / 9);
  const [grande, setGrande] = useState(false);
  const [intento, setIntento] = useState(0);
  const direccion = direccionDeMedio(ruta, sid, location.protocol === "file:");
  const estado: Falla | null = maquina ? "maquina" : falla;
  // Recién cuando está por verse se le pide algo al disco (la tapa y la duración).
  const [lugar, setLugar] = useState<Element | null>(null);
  const cerca = useCerca(lugar);
  const [pedido, setPedido] = useState(false);
  if (cerca && lugar && !pedido) setPedido(true);
  const marco = (e: HTMLSpanElement | null) => {
    caja.current = e;
    if (e) setLugar(e);
  };

  // Al irse del chat se corta, y se deja de bajar.
  useEffect(() => {
    const e = el.current;
    return () => {
      if (!e) return;
      e.pause();
      setTimeout(() => {
        if (e.isConnected) return;
        e.removeAttribute("src");
        e.load();
      });
    };
  }, [estado, intento]);

  useEffect(() => {
    const mirar = () => setGrande(document.fullscreenElement === caja.current && !!caja.current);
    document.addEventListener("fullscreenchange", mirar);
    return () => document.removeEventListener("fullscreenchange", mirar);
  }, []);

  if (estado) {
    const Ico = estado === "protegida" ? Lock : video ? FileVideo : FileAudio;
    // Sólo se ofrece otro camino si el archivo está y se puede leer.
    const otro = estado === "formato";
    return (
      <span className="medio" data-estado="falla" data-motivo={estado} data-tip={ruta}>
        <span className="medio-falla" role="status">
          <Ico size={16} strokeWidth={2} aria-hidden="true" />
          <span>{t(`medio.${estado}`, { nombre })}</span>
        </span>
        {otro && !esVentana() ? (
          <a className="medio-otro" href={direccion} download={nombreDe(ruta)} aria-label={t("medio.bajarNombre", { nombre })}>
            <Download size={16} strokeWidth={2} aria-hidden="true" />
            {t("visor.descargar")}
          </a>
        ) : null}
        {otro && esVentana() ? (
          <button type="button" className="medio-otro" aria-label={t("archivo.abrirSistema", { nombre })} onClick={() => void fuente.archivoAbrir(ruta)}>
            <SquareArrowOutUpRight size={16} strokeWidth={2} aria-hidden="true" />
            {t("archivo.sistema")}
          </button>
        ) : null}
        {estado === "red" ? (
          <button type="button" className="medio-otro" onClick={() => (setFalla(null), setIntento((n) => n + 1))}>
            <RotateCcw size={16} strokeWidth={2} aria-hidden="true" />
            {t("medio.reintentar")}
          </button>
        ) : null}
      </span>
    );
  }

  const alternar = () => {
    const e = el.current;
    if (!e) return;
    if (e.paused) void e.play().catch(() => {});
    else e.pause();
  };
  const pantalla = () => {
    // El iPhone no sabe agrandar una caja, sólo el video.
    const delVideo = () => (el.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null)?.webkitEnterFullscreen?.();
    if (document.fullscreenElement) void document.exitFullscreen();
    else if (caja.current?.requestFullscreen) void caja.current.requestFullscreen().catch(delVideo);
    else delVideo();
  };
  const fallar = () => {
    const codigo = el.current?.error?.code;
    // El navegador no dice por qué: se le pregunta al main. Sin respuesta, o cortada a mitad de camino, fue la conexión.
    void fuente.medioMotivo(ruta, sid ?? undefined).then((m) => setFalla(m ?? (codigo === 2 ? "red" : "formato")));
  };
  const medidas = () => {
    const e = el.current!;
    if (video) {
      // Se oye pero no hay imagen: el formato de video no lo entiende este aparato.
      if (!e.videoWidth) return setFalla("formato");
      const f = e.videoWidth / e.videoHeight;
      anotar(ruta, { forma: f });
      setForma(f);
    }
    durar();
  };
  const durar = () => {
    const d = el.current!.duration;
    if (!Number.isFinite(d)) return;
    anotar(ruta, { dura: d });
    setDura(d);
  };

  const comunes = {
    ref: el,
    preload: "metadata" as const,
    onLoadedMetadata: medidas,
    onDurationChange: durar,
    onTimeUpdate: () => setVa(el.current!.currentTime),
    onPlay: () => {
      tomarSonido(el.current!);
      setSuena(true);
      setEmpezo(true);
    },
    onPause: () => setSuena(false),
    onError: fallar,
  };
  const Boton = suena ? Pause : Play;
  const tocar = (
    <button type="button" className="medio-play" aria-label={t(suena ? "medio.pausar" : "medio.reproducir", { nombre })} onClick={alternar}>
      <Boton size={18} strokeWidth={2.2} aria-hidden="true" />
    </button>
  );
  const ahora = reloj(va);
  const total = reloj(dura);
  const barra = (
    <span className="medio-barra" style={{ "--va": dura ? Math.min(1, va / dura) : 0 } as CSSProperties}>
      <span className="medio-pista" aria-hidden="true">
        <span />
      </span>
      <input
        type="range"
        min={0}
        max={dura || 1}
        step="any"
        value={Math.min(va, dura || 0)}
        disabled={!dura}
        aria-label={t("medio.adelantar", { nombre })}
        aria-valuetext={t("medio.tiempo", { actual: ahora, total })}
        onChange={(ev) => {
          const x = Number(ev.currentTarget.value);
          el.current!.currentTime = x;
          setVa(x);
        }}
      />
    </span>
  );
  const tiempo = (
    <span className="medio-tiempo">
      {ahora} / {total}
    </span>
  );

  if (!video)
    return (
      <span ref={marco} className="medio medio-audio" data-estado={suena ? "suena" : "quieto"} data-tip={ruta}>
        <audio key={intento} src={pedido ? direccion : undefined} {...comunes} />
        {tocar}
        <span className="medio-nombre">{nombre}</span>
        {barra}
        {tiempo}
      </span>
    );
  return (
    <span ref={marco} className="medio medio-video" data-estado={suena ? "suena" : "quieto"} data-bajo={bajo ? "" : undefined} style={{ "--forma": forma } as CSSProperties}>
      <span className="medio-cuadro">
        <video key={intento} src={pedido ? `${direccion}#t=0.001` : undefined} playsInline aria-label={nombre} onClick={alternar} {...comunes} />
        {!empezo ? (
          <button type="button" className="medio-tapa" aria-label={t("medio.reproducir", { nombre })} onClick={alternar}>
            <Play size={24} strokeWidth={2.2} aria-hidden="true" />
          </button>
        ) : null}
      </span>
      <span className="medio-nombre">{nombre}</span>
      <span className="medio-mandos">
        {tocar}
        {barra}
        {tiempo}
        <button type="button" className="medio-pantalla" aria-label={grande ? t("medio.achicar") : t("medio.pantalla", { nombre })} onClick={pantalla}>
          {grande ? <Minimize size={18} strokeWidth={2} aria-hidden="true" /> : <Maximize size={18} strokeWidth={2} aria-hidden="true" />}
        </button>
      </span>
    </span>
  );
});
