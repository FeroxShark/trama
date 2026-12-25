// Ajustes > Apariencia: color, fondo y letra mirando un chat de muestra hecho con las piezas del chat de verdad.
// Todo se guarda al momento (salir sin «Listo» no pierde nada); deshacer y «mantené: antes» salen de apariencia-historia.ts.
import { useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { ArrowLeft, ChevronDown, ChevronRight, Eye, Image as IcFoto, Palette, Paperclip, Pipette, RotateCcw, Send, Type, Undo2, X } from "lucide-react";
import { useAngosto } from "../angosto";
import { elegirApariencia } from "../apariencia";
import { fuente } from "../datos/fuente";
import { alCambiarFondo, elegirFondo, fondoDisponible, fondoElegido, fotoLista, imagenDelFondo, ponerFoto, traerFoto, verFondo, type Foto } from "../fondo";
import { DE_FABRICA, esDeFabrica, FONDO_FOTO, FONDOS, PASO_AJUSTE, PISO, type Ajustes, type Eleccion, type FondoId } from "../fondo-puro";
import { Hora } from "../hilo/Turno";
import { Texto } from "../hilo/Texto";
import { Selector, type Opcion } from "../hilo/Selector";
import { t, type ClaveSola } from "../i18n";
import { useIdioma } from "../i18n/react";
import { enOtros } from "../i18n/Fijo";
import { MODO } from "../modo";
import { ACENTOS, BASE_TEMA_DEF, TEMA_MIO, TEMAS, contraste, derivarTema, normalizarHex, textoSobreAcento, type BaseTema } from "../temas";
import { alCambiarApariencia, apariencia, FUENTES, LETRA_DEF, LETRA_MAX, LETRA_MIN, MONOS, verSinGuardar, type Apariencia, type EstiloVentana, type Fuente } from "../tipografia";
import { alCambiarVidrio, cambiarVidrio, vidrioElegido, vidrioEnWindows, vidrioSoportado } from "../vidrio";
import { Boton, Interruptor } from "../ui/componentes";
import { IcAtencion, IcEditar, IcImagen, IcOk, ICONO } from "../ui/iconos";
import { Info, Tooltip } from "../ui/apoyo";
import { crearHistoria } from "./apariencia-historia";
import { pendienteDeMostrar, suscribir } from "./ajustes-nav";
import { CerrarApariencia } from "./AjustesNav";
import "./apariencia.css";
import "./ajustes-estilo.css";

/** Un bloque del panel: el nombre, su explicación en el ⓘ y lo elegido a la derecha. `data-opc` es adonde salta el buscador de Ajustes. */
function Seccion({ nombre, que, valor, children }: { nombre: ClaveSola; que?: ClaveSola; valor?: string; children: ReactNode }) {
  return (
    <section className="ap-sec" data-opc={nombre}>
      <div className="ap-sec-cab">
        <h3>{t(nombre)}</h3>
        {que ? <Info>{t(que)}</Info> : null}
        {valor ? <span className="ap-sec-valor">{valor}</span> : null}
      </div>
      {children}
    </section>
  );
}

/** Lo que había antes de un cambio: con esto se deshace y se compara. */
type Antes = { a: Apariencia; f: Eleccion; v: boolean; foto?: Foto };
const historia = crearHistoria<Antes>();
const ahora = (): Antes => ({ a: apariencia(), f: fondoElegido(), v: vidrioElegido() });
/** `que` junta los cambios seguidos de un mismo control (arrastrar un color) en un solo paso de deshacer. */
const anotar = (que: string, extra?: Partial<Antes>) => historia.anotar(que, { ...ahora(), ...extra });
const poner = (cambio: Partial<Apariencia>) => {
  anotar(Object.keys(cambio).join());
  elegirApariencia(cambio);
};
const ponerFondo = (cambio: Partial<Eleccion>) => {
  anotar("fondo:" + Object.keys(cambio).join());
  elegirFondo(cambio);
};
function elegirVidrio(si: boolean) {
  cambiarVidrio(si);
  fuente.guardarVidrio(si);
}
async function volverA(x: Antes) {
  elegirApariencia(x.a);
  if (x.v !== vidrioElegido()) elegirVidrio(x.v);
  if (x.foto) {
    const { guardarFoto } = await import("../fondo-foto");
    ponerFoto(x.foto);
    await guardarFoto(x.foto).catch(() => {});
  }
  if (fondoDisponible) elegirFondo(x.f);
}

/** El borrador de «Armar el mío» sobrevive a salir de Ajustes mientras la app siga abierta. */
let borradorGuardado: BaseTema | null = null;
type CampoColor = keyof BaseTema;

const CAMPOS_MIO: { k: CampoColor; label: ClaveSola }[] = [
  { k: "fondo", label: "ajustes.temaMioFondo" },
  { k: "superficie", label: "ajustes.temaMioSuperficie" },
  { k: "texto", label: "ajustes.temaMioTexto" },
  { k: "acento", label: "ajustes.temaMioAcento" },
];

function Color() {
  const a = useSyncExternalStore(alCambiarApariencia, apariencia);
  const acentoActivo = normalizarHex(a.acento);
  const esMuestraFija = acentoActivo !== null && ACENTOS.some((m) => m.hex === acentoActivo);
  const acentoEsPropio = acentoActivo !== null && !esMuestraFija;
  const valorColorPropio = acentoActivo ?? a.mio?.acento ?? BASE_TEMA_DEF.acento;

  const [borrador, setBorrador] = useState<BaseTema>(() => borradorGuardado ?? a.mio ?? BASE_TEMA_DEF);
  const [armando, setArmando] = useState(MODO.variante === "armar");
  const [confirmaBorrar, setConfirmaBorrar] = useState(false);

  useEffect(() => {
    if (a.mio && !borradorGuardado) setBorrador(a.mio);
  }, [a.mio]);
  const salto = useSyncExternalStore(suscribir, pendienteDeMostrar);
  // En el mismo dibujo (no en un efecto): cuando Ajustes trae la fila a la vista, ya está abierta.
  const [visto, setVisto] = useState<typeof salto>(null);
  if (salto !== visto) {
    setVisto(salto);
    if (salto?.opc === "ajustes.temaMio") setArmando(true);
  }

  const derivado = useMemo(() => derivarTema(borrador), [borrador]);
  const ratioMin = Math.min(
    contraste(borrador.texto, borrador.fondo),
    contraste(borrador.texto, borrador.superficie),
  );
  const contrasteBajo = ratioMin < 4.5;

  const actualizarCampo = (k: CampoColor, valor: string) => {
    const limpio = normalizarHex(valor);
    if (!limpio) return;
    setBorrador((prev) => (borradorGuardado = { ...prev, [k]: limpio }));
  };

  const nombreAcento = acentoActivo === null ? t("ap.delTema") : esMuestraFija ? t(`ajustes.acento.${ACENTOS.find((m) => m.hex === acentoActivo)!.id}`) : t("ajustes.acentoPropio");

  return (
    <>
      <Seccion nombre="ajustes.tema" que="ajustes.temaQue" valor={t(a.tema === TEMA_MIO ? "ajustes.tema.mio" : `ajustes.tema.${a.tema}`)}>
        <div className="pn-temas ap-temas" role="radiogroup" aria-label={t("ajustes.tema")}>
          {[...TEMAS, ...(a.mio ? [TEMA_MIO] : [])].map((id) => (
            <button key={id} type="button" role="radio" aria-checked={id === a.tema} data-tema-id={id} onClick={() => poner({ tema: id })}>
              {/* Cada muestra es un chat chico pintado con los tokens de su tema (temas-colores.css); "sistema" es mitad grafito, mitad claro. */}
              <span className="ap-sw" aria-hidden="true">
                {id === "sistema" ? (
                  <>
                    <i data-tema="grafito" />
                    <i data-tema="claro" />
                    <b data-tema="grafito" />
                  </>
                ) : id === TEMA_MIO ? (
                  <i style={derivarTema(a.mio!).vars as CSSProperties} />
                ) : (
                  <i data-tema={id} />
                )}
              </span>
              {t(id === TEMA_MIO ? "ajustes.tema.mio" : `ajustes.tema.${id}`)}
            </button>
          ))}
        </div>
      </Seccion>

      <Seccion nombre="ajustes.acento" que="ajustes.acentoQue" valor={nombreAcento}>
        <div className="pn-acento" role="group" aria-label={t("ajustes.acento")}>
          <button
            type="button"
            className="pn-acento-tema"
            aria-pressed={acentoActivo === null}
            aria-label={t("ajustes.acentoTemaAria")}
            onClick={() => poner({ acento: null })}
          >
            {acentoActivo === null ? <IcOk size={14} strokeWidth={2.3} aria-hidden="true" /> : null}
            {t("ajustes.acentoTema")}
          </button>
          {ACENTOS.map((m) => {
            const activo = acentoActivo === m.hex;
            return (
              <Tooltip key={m.id} texto={t(`ajustes.acento.${m.id}`)}>
                <button
                  type="button"
                  className="pn-muestra-btn"
                  aria-pressed={activo}
                  aria-label={t(`ajustes.acento.${m.id}`)}
                  data-acento={m.id}
                  style={
                    {
                      "--muestra": m.hex,
                      "--muestra-texto": textoSobreAcento(m.hex),
                    } as CSSProperties
                  }
                  onClick={() => poner({ acento: m.hex })}
                >
                  {activo ? <IcOk size={16} strokeWidth={2.5} aria-hidden="true" /> : null}
                </button>
              </Tooltip>
            );
          })}
          <label className="pn-acento-propio" data-activo={acentoEsPropio ? "" : undefined} style={acentoEsPropio ? ({ "--muestra": acentoActivo, "--muestra-texto": textoSobreAcento(acentoActivo) } as CSSProperties) : undefined}>
            <input
              type="color"
              value={valorColorPropio}
              aria-label={t("ajustes.acentoPropioAria")}
              onChange={(e) => poner({ acento: e.target.value })}
            />
            {acentoEsPropio ? <IcOk size={16} strokeWidth={2.5} aria-hidden="true" /> : <Pipette size={18} aria-hidden="true" />}
          </label>
        </div>
      </Seccion>

      <section className="ap-sec" data-opc="ajustes.temaMio">
        <div className="ap-fila-zona">
          <button type="button" className="ap-fila" aria-expanded={armando} onClick={() => setArmando(!armando)}>
            <IcEditar {...ICONO} aria-hidden="true" />
            <span>{t("ap.armar")}</span>
            <span className="ap-fila-d">{t("ap.cuatro")}</span>
            {armando ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
          </button>
          <Info>{t("ajustes.temaMioQue")}</Info>
        </div>
        <div className="pn-mio" hidden={!armando}>
          <div className="pn-mio-cols">
            {CAMPOS_MIO.map((c) => (
              <label key={c.k} className="pn-mio-campo">
                <span className="pn-mio-etq">{t(c.label)}</span>
                <span className="pn-mio-ctrl">
                  <input
                    type="color"
                    value={borrador[c.k]}
                    aria-label={t(c.label)}
                    onChange={(e) => actualizarCampo(c.k, e.target.value)}
                  />
                  <code>{borrador[c.k]}</code>
                </span>
              </label>
            ))}
          </div>

          <div className="pn-mio-prev" style={derivado.vars as CSSProperties}>
            <div className="pn-mio-prev-sup">
              <div className="pn-mio-prev-txt">
                <strong>{t("ajustes.temaMioMuestra")}</strong>
                <span>{t("ajustes.temaMioMuestraSub")}</span>
              </div>
              <span className="pn-mio-prev-btn">{t("ajustes.temaMioMuestraBtn")}</span>
            </div>
          </div>

          {contrasteBajo ? (
            <div className="pn-mio-aviso" role="status">
              <IcAtencion {...ICONO} aria-hidden="true" />
              <span>{t("ajustes.temaMioContraste", { ratio: ratioMin.toFixed(1) })}</span>
            </div>
          ) : null}

          <div className="pn-mio-acc">
            <Boton
              primario
              onClick={() => {
                setConfirmaBorrar(false);
                poner({ tema: TEMA_MIO, mio: borrador, acento: null });
                borradorGuardado = null;
              }}
            >
              {t("ajustes.temaMioGuardar")}
            </Boton>
            {a.mio ? (
              confirmaBorrar ? (
                <div className="pn-mio-conf">
                  <span>{t("ajustes.temaMioBorrarConf")}</span>
                  <Boton
                    onClick={() => {
                      setConfirmaBorrar(false);
                      poner({ mio: null });
                    }}
                  >
                    {t("ajustes.temaMioBorrarSi")}
                  </Boton>
                  <Boton onClick={() => setConfirmaBorrar(false)}>{t("ajustes.temaMioCancelar")}</Boton>
                </div>
              ) : (
                <Boton onClick={() => setConfirmaBorrar(true)}>{t("ajustes.temaMioBorrar")}</Boton>
              )
            ) : null}
          </div>
        </div>
      </section>
    </>
  );
}

function Muestra({ id, nombre, puesto, alElegir, foto, children }: { id: FondoId | null; nombre: string; puesto: boolean; alElegir: () => void; foto?: string; children?: ReactNode }) {
  return (
    <button type="button" role="radio" className="fondo-op" aria-checked={puesto} data-fondo-id={id ?? "sin"} onClick={alElegir}>
      <span className="fondo-mini" data-fondo-muestra={id ?? "sin"} style={foto ? { backgroundImage: `url("${foto}")` } : undefined} aria-hidden="true">
        {children}
        {puesto ? (
          <span className="fondo-tilde">
            <IcOk size={13} strokeWidth={2.6} />
          </span>
        ) : null}
      </span>
      {nombre}
    </button>
  );
}

const DESLIZADORES: { k: keyof Ajustes; nombre: ClaveSola; que: ClaveSola }[] = [
  { k: "ver", nombre: "ajustes.fondo.ver", que: "ajustes.fondo.verQue" },
  { k: "piezas", nombre: "ajustes.fondo.piezas", que: "ajustes.fondo.piezasQue" },
  { k: "barras", nombre: "ajustes.fondo.barras", que: "ajustes.fondo.barrasQue" },
  { k: "borroso", nombre: "ajustes.fondo.borroso", que: "ajustes.fondo.borrosoQue" },
];

/** Un deslizador con su número. `alSoltar`: el número acompaña al dedo y el cambio se aplica una sola vez, al soltar (o con cada tecla). */
function Deslizador({ k, nombre, que, valor, alSoltar }: { k: keyof Ajustes; nombre: ClaveSola; que: ClaveSola; valor: number; alSoltar?: boolean }) {
  const [enMano, setEnMano] = useState<number | null>(null);
  const campo = useRef<HTMLInputElement>(null);
  const v = enMano ?? valor;
  // `onChange` de React es cada movimiento; el `change` del navegador llega una vez, cuando se suelta.
  useEffect(() => {
    const c = campo.current;
    if (!alSoltar || !c) return;
    const soltar = () => {
      ponerFondo({ [k]: Number(c.value) });
      setEnMano(null);
    };
    c.addEventListener("change", soltar);
    return () => c.removeEventListener("change", soltar);
  }, [alSoltar, k]);
  const min = PISO[k];
  return (
    <div className="ap-trans" data-ajuste={k}>
      <div className="ap-sec-cab">
        <h3>{t(nombre)}</h3>
        <Info>{t(que)}</Info>
        <output className="ap-sec-valor">{t("ajustes.fondo.pct", { n: v })}</output>
      </div>
      <input
        ref={campo}
        type="range"
        className="ap-rango"
        min={min}
        max={100}
        // Un valor que venía de los pasos viejos (28) no cae en la grilla de 5: hasta el primer movimiento va de a 1, así no se corre solo.
        step={v % PASO_AJUSTE ? 1 : PASO_AJUSTE}
        value={v}
        style={{ "--v": (v - min) / (100 - min) } as CSSProperties}
        aria-label={t(nombre)}
        aria-valuetext={t("ajustes.fondo.pct", { n: v })}
        onChange={(e) => {
          const n = Math.max(min, Math.round(Number(e.target.value) / PASO_AJUSTE) * PASO_AJUSTE);
          if (alSoltar) setEnMano(n);
          else ponerFondo({ [k]: n });
        }}
      />
    </div>
  );
}

function Fondo() {
  const angosto = useAngosto();
  const elegido = useSyncExternalStore(alCambiarFondo, fondoElegido);
  const { id } = elegido;
  const foto = useSyncExternalStore(alCambiarFondo, fotoLista);
  useSyncExternalStore(alCambiarApariencia, apariencia);
  const [estado, setEstado] = useState<"" | "preparando" | "error" | "sin-guardar">("");
  const campo = useRef<HTMLInputElement>(null);

  useEffect(() => void traerFoto(), []);

  const abrirGaleria = () => campo.current?.click();
  const usar = async (archivo: File) => {
    setEstado("preparando");
    try {
      const { guardarFoto, prepararFoto } = await import("../fondo-foto");
      const lista = await prepararFoto(archivo);
      const { leerFoto } = await import("../fondo-foto");
      anotar("foto", { foto: (await leerFoto().catch(() => null)) ?? undefined });
      ponerFoto(lista);
      elegirFondo({ id: FONDO_FOTO });
      setEstado(await guardarFoto(lista).then(() => "" as const, () => "sin-guardar" as const));
    } catch {
      setEstado("error");
    }
  };
  const claro = temaClaro();

  return (
    <Seccion nombre="ajustes.fondo" que="ajustes.fondoQue" valor={t(id === null ? "ajustes.fondo.sin" : `ajustes.fondo.${id}`)}>
      <div className="fondo-ops" data-luz={claro ? "claro" : "oscuro"} role="radiogroup" aria-label={t("ajustes.fondo")}>
        <Muestra id={null} nombre={t("ajustes.fondo.sin")} puesto={id === null} alElegir={() => ponerFondo({ id: null })}>
          <X size={22} strokeWidth={1.75} />
        </Muestra>
        {FONDOS.map((f) => (
          <Muestra key={f} id={f} nombre={t(`ajustes.fondo.${f}`)} puesto={id === f} alElegir={() => ponerFondo({ id: f })} />
        ))}
        <Muestra
          id={FONDO_FOTO}
          nombre={t(foto ? "ajustes.fondo.foto" : "ajustes.fondo.elegirFoto")}
          puesto={id === FONDO_FOTO}
          foto={foto?.[claro ? "claro" : "oscuro"]}
          alElegir={() => (foto ? ponerFondo({ id: FONDO_FOTO }) : abrirGaleria())}
        >
          {foto ? null : <IcImagen size={22} strokeWidth={1.75} />}
        </Muestra>
      </div>
      <input
        ref={campo}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const archivo = e.target.files?.[0];
          e.target.value = "";
          if (archivo) void usar(archivo);
        }}
      />
      {id ? (
        <div className="ap-ajustes">
          {DESLIZADORES.map((d) => (
            <Deslizador key={d.k} {...d} valor={elegido[d.k]} alSoltar={d.k === "borroso"} />
          ))}
          <button type="button" className="ap-otra ap-de-fabrica" disabled={esDeFabrica(elegido)} onClick={() => ponerFondo(DE_FABRICA)}>
            <RotateCcw size={18} strokeWidth={1.75} aria-hidden="true" /> {t("ajustes.fondo.deFabrica")}
          </button>
        </div>
      ) : null}
      {angosto ? null : <p className="fondo-nota">{t("ap.fondoAncho")}</p>}
      <p className="fondo-nota" role="status">
        {t(estado === "preparando" ? "ajustes.fondo.preparando" : "ajustes.fondo.privada")}
      </p>
      {estado === "error" || estado === "sin-guardar" ? (
        <p className="fondo-nota" role="alert">
          {t(estado === "error" ? "ajustes.fondo.error" : "ajustes.fondo.sinGuardar")}
        </p>
      ) : null}
      {foto ? (
        <button type="button" className="ap-otra" onClick={abrirGaleria}>
          <IcImagen size={18} strokeWidth={1.75} aria-hidden="true" /> {t("ajustes.fondo.otraFoto")}
        </button>
      ) : null}
    </Seccion>
  );
}

const opcionesFuente = (fuentes: readonly Fuente[]): Opcion[] =>
  fuentes.map((f, i) => ({ id: f.id, nombre: f.nombre ?? t("ajustes.fuenteSistema"), desc: f.nombre === null ? t("ajustes.fuenteSistemaQue") : "", rec: i === 0, fuente: f.pila }));
const LETRAS = Array.from({ length: LETRA_MAX - LETRA_MIN + 1 }, (_, i) => LETRA_MIN + i);

function Letra() {
  const a = useSyncExternalStore(alCambiarApariencia, apariencia);
  return (
    <>
      <Seccion nombre="ajustes.letra" que="ajustes.letraQue" valor={t("ajustes.letraPx", { n: a.letra })}>
        <div className="pn-letra" role="radiogroup" aria-label={t("ajustes.letra")}>
          {LETRAS.map((n) => (
            <button key={n} type="button" role="radio" aria-checked={n === a.letra} aria-label={t("ajustes.letraPx", { n })} data-def={n === LETRA_DEF ? "" : undefined} onClick={() => poner({ letra: n })}>
              {n}
            </button>
          ))}
        </div>
      </Seccion>
      <Seccion nombre="ajustes.fuente" que="ajustes.fuenteQue">
        <div className="pn-sel pn-abajo">
          <Selector etiqueta={t("ajustes.fuente")} opciones={opcionesFuente(FUENTES)} valor={a.fuente} alElegir={(fuente) => poner({ fuente })} abierto={MODO.variante === "fuente"} reserva={enOtros("ajustes.fuenteSistema")} />
        </div>
      </Seccion>
      <Seccion nombre="ajustes.mono" que="ajustes.monoQue">
        <div className="pn-sel pn-abajo">
          <Selector etiqueta={t("ajustes.mono")} opciones={opcionesFuente(MONOS)} valor={a.mono} alElegir={(mono) => poner({ mono })} abierto={MODO.variante === "mono"} reserva={enOtros("ajustes.fuenteSistema")} />
        </div>
      </Seccion>
    </>
  );
}

const temaClaro = () => getComputedStyle(document.documentElement).colorScheme === "light";

/** La muestra: el mismo fondo, tinte, globos y texto que el chat. No se toca (`inert`). */
function ChatMuestra({ fondo }: { fondo: Eleccion }) {
  const angosto = useAngosto();
  const id = fondoDisponible && angosto && fondo.ver ? fondo.id : null;
  const url = useSyncExternalStore(alCambiarFondo, () => (id ? imagenDelFondo(fondo, temaClaro() ? "claro" : "oscuro") : ""));
  const ts = useMemo(() => new Date().setHours(20, 29, 0, 0), []);
  const ts2 = ts + 180_000;
  return (
    <div className="ap-muestra" data-fondo-muestra={id ?? "sin"} style={url ? { backgroundImage: `url("${url}")` } : undefined}>
      <div className="ap-chat" inert>
        <div className="ap-migas">
          <span>{t("ap.muestraTitulo")}</span>
        </div>
        <div className="ap-conv">
          <div className="yo ap-largo">
            <Texto texto={t("ap.muestraPregunta")} propio />
          </div>
          <div className="ap-hizo ap-largo">
            <ChevronRight size={14} aria-hidden="true" /> {t("ap.muestraHizo")}
          </div>
          <div className="el">
            <Texto texto={t("ap.muestraEl")} vivo={false} />
          </div>
          <Hora ts={ts} />
          <div className="yo">
            <Texto texto={t("ap.muestraYo")} propio />
          </div>
          <div className="el ap-largo">
            <Texto texto={t("ap.muestraFin")} vivo={false} />
          </div>
          <div className="ap-largo">
            <Hora ts={ts2} />
          </div>
        </div>
        <div className="ap-caja ap-largo">
          <Paperclip size={18} aria-hidden="true" />
          <span>{t("ap.muestraCaja")}</span>
          <i>
            <Send size={16} aria-hidden="true" />
          </i>
        </div>
      </div>
    </div>
  );
}

/** Los tres estilos de la ventana (src/estilos-ventana.css): una tarjeta por estilo, con su miniatura dibujada con CSS. */
const ESTILOS_VENTANA_UI: { id: EstiloVentana; nombre: ClaveSola; frase: ClaveSola }[] = [
  { id: "vidrio", nombre: "ajustes.estilo.vidrio", frase: "ajustes.estilo.vidrioQue" },
  { id: "ventana", nombre: "ajustes.estilo.ventana", frase: "ajustes.estilo.ventanaQue" },
  { id: "islas", nombre: "ajustes.estilo.islas", frase: "ajustes.estilo.islasQue" },
];

/** Sólo en escritorio: en el celular no cambia nada. Es un grupo de opciones (radio): flechas, Inicio y Fin; sólo el elegido entra con Tab. */
function EstiloDeVentana() {
  const a = useSyncExternalStore(alCambiarApariencia, apariencia);
  const vidrio = useSyncExternalStore(alCambiarVidrio, vidrioElegido);
  const teclas = (e: KeyboardEvent<HTMLDivElement>) => {
    const paso = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!paso && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    const n = ESTILOS_VENTANA_UI.length;
    const i = ESTILOS_VENTANA_UI.findIndex((x) => x.id === a.estilo);
    const j = e.key === "Home" ? 0 : e.key === "End" ? n - 1 : (i + paso + n) % n;
    poner({ estilo: ESTILOS_VENTANA_UI[j].id });
    e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')[j]?.focus();
  };
  return (
    <section className="ap-sec ajes-estilo" data-opc="ajustes.estilo">
      <div className="ap-sec-cab">
        <h3>{t("ajustes.estilo")}</h3>
        <Info>{t("ajustes.estiloQue")}</Info>
      </div>
      <div className="ajes-tarjetas" role="radiogroup" aria-label={t("ajustes.estilo")} onKeyDown={teclas}>
        {ESTILOS_VENTANA_UI.map((e) => {
          const elegido = a.estilo === e.id;
          return (
            <button key={e.id} type="button" role="radio" aria-checked={elegido} tabIndex={elegido ? 0 : -1} data-estilo-id={e.id} className="ajes-tarjeta" onClick={() => poner({ estilo: e.id })}>
              <span className="ajes-mini" data-est={e.id} aria-hidden="true">
                <i className="ajes-bola" />
                <b className="ajes-p ajes-barra" />
                <b className="ajes-p ajes-lado" />
                <b className="ajes-p ajes-cen" />
                <b className="ajes-p ajes-der" />
              </span>
              <span className="ajes-nombre">{t(e.nombre)}</span>
              <span className="ajes-frase">{t(e.frase)}</span>
            </button>
          );
        })}
      </div>
      {!vidrio ? <p className="fondo-nota">{t("ajustes.estiloSinVidrio")}</p> : null}
    </section>
  );
}

type Pestana = "color" | "fondo" | "letra";
const PESTANA_DE: Partial<Record<string, Pestana>> = { "ajustes.tema": "color", "ajustes.acento": "color", "ajustes.temaMio": "color", "ajustes.fondo": "fondo", "ajustes.vidrio": "fondo", "ajustes.estilo": "fondo","ajustes.letra": "letra", "ajustes.fuente": "letra", "ajustes.mono": "letra" };

export function AjustesApariencia() {
  useIdioma();
  const angosto = useAngosto();
  const pasos = useSyncExternalStore(historia.suscribir, historia.pasos);
  useSyncExternalStore(alCambiarApariencia, apariencia);
  const fondo = useSyncExternalStore(alCambiarFondo, fondoElegido);
  const vidrio = useSyncExternalStore(alCambiarVidrio, vidrioElegido);
  const salto = useSyncExternalStore(suscribir, pendienteDeMostrar);
  const cerrar = useContext(CerrarApariencia);
  const [pestana, setPestana] = useState<Pestana>(() => (MODO.variante === "fondo" || MODO.variante === "letra" ? MODO.variante : MODO.variante === "fuente" || MODO.variante === "mono" ? "letra" : "color"));
  const [antes, setAntes] = useState(false);
  // En escritorio la pestaña Fondo siempre está: ahí van los estilos de la ventana, aunque no haya fondo ni transparencia que elegir.
  const hayFondo = fondoDisponible || vidrioSoportado || !angosto;

  // En el mismo dibujo (no en un efecto): el salto del buscador busca la fila apenas se dibuja, y tiene que estar a la vista.
  const [visto, setVisto] = useState<typeof salto>(null);
  if (salto !== visto) {
    setVisto(salto);
    const p = salto ? PESTANA_DE[salto.opc] : undefined;
    if (p) setPestana(p);
  }

  // Mientras se mantiene, se ve lo de antes; no se guarda nada. Al soltar (o al irse) vuelve lo elegido.
  useEffect(() => {
    const x = historia.inicio();
    if (!antes || !x) return;
    verSinGuardar(x.a);
    if (fondoDisponible) verFondo(x.f);
    const soltar = () => setAntes(false);
    addEventListener("blur", soltar);
    return () => {
      removeEventListener("blur", soltar);
      verSinGuardar(null);
      if (fondoDisponible) verFondo(null);
    };
  }, [antes]);

  const pestanas: { id: Pestana; nombre: ClaveSola; icono: ReactNode }[] = [
    { id: "color", nombre: "ap.color", icono: <Palette size={18} aria-hidden="true" /> },
    ...(hayFondo ? [{ id: "fondo" as const, nombre: "ap.fondo" as const, icono: <IcFoto size={18} aria-hidden="true" /> }] : []),
    { id: "letra", nombre: "ap.letra", icono: <Type size={18} aria-hidden="true" /> },
  ];

  return (
    <div className="ap">
      <header className="ap-barra">
        {angosto ? (
          <button type="button" className="ap-volver" aria-label={t("panel.ajustes")} onClick={() => cerrar?.()}>
            <ArrowLeft size={20} aria-hidden="true" />
          </button>
        ) : null}
        <h2 className="ap-titulo">{t("aj.cat.apariencia")}</h2>
        {/* Sin cambios no se ven, pero guardan su lugar: nada se corre al aparecer. */}
        <button type="button" className="ap-deshacer" disabled={!pasos} aria-label={t("ap.deshacer")} data-tip={t("ap.deshacer")} onClick={() => { const x = historia.deshacer(); if (x) void volverA(x); }}>
          <Undo2 size={20} aria-hidden="true" />
        </button>
        <button type="button" className="ap-listo" onClick={() => { historia.borrar(); cerrar?.(); }}>
          {t("ap.listo")}
        </button>
      </header>
      {/* `data-luz`: con tema claro la muestra pide el dibujo claro, el mismo que se pinta en el chat. */}
      <div className="ap-vista" data-luz={temaClaro() ? "claro" : "oscuro"}>
        <ChatMuestra fondo={antes ? (historia.inicio()?.f ?? fondo) : fondo} />
        <button
          type="button"
          className="ap-antes"
          disabled={!pasos}
          aria-pressed={antes}
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setAntes(true); }}
          onPointerUp={() => setAntes(false)}
          onPointerCancel={() => setAntes(false)}
          onKeyDown={(e) => (e.key === " " || e.key === "Enter") && setAntes(true)}
          onKeyUp={() => setAntes(false)}
          onBlur={() => setAntes(false)}
          onContextMenu={(e) => e.preventDefault()}
        >
          <Eye size={16} aria-hidden="true" /> {t("ap.antes")}
        </button>
      </div>
      <div className="ap-panel">
        <div className="ap-pestanas" role="tablist">
          {pestanas.map((p) => (
            <button key={p.id} type="button" role="tab" data-pestana={p.id} aria-selected={p.id === pestana} onClick={() => setPestana(p.id)}>
              {p.icono} {t(p.nombre)}
            </button>
          ))}
        </div>
        <div role="tabpanel" className="ap-hoja" hidden={pestana !== "color"}>
          <Color />
        </div>
        {hayFondo ? (
          <div role="tabpanel" className="ap-hoja" hidden={pestana !== "fondo"}>
            {!angosto ? <EstiloDeVentana /> : null}
            {fondoDisponible ? <Fondo /> : null}
            {vidrioSoportado ? (
              <section className="ap-sec" data-opc="ajustes.vidrio">
                <div className="ap-sec-cab">
                  <h3>{t("ajustes.vidrio")}</h3>
                  <Interruptor activo={vidrio} aria-label={t("ajustes.vidrio")} alCambiar={(si) => { anotar("vidrio"); elegirVidrio(si); }} />
                </div>
                <p className="fondo-nota">{t(vidrioEnWindows ? "ajustes.vidrioQueWindows" : "ajustes.vidrioQue")}</p>
              </section>
            ) : null}
          </div>
        ) : null}
        <div role="tabpanel" className="ap-hoja" hidden={pestana !== "letra"}>
          <Letra />
        </div>
        <p className="ap-nota">{t("ap.guardado")}</p>
      </div>
    </div>
  );
}
