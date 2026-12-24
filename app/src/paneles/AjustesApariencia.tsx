// Ajustes > Apariencia: color, fondo y letra mirando un chat de muestra hecho con las piezas del chat de verdad.
// Todo se guarda al momento (salir sin «Listo» no pierde nada); deshacer y «mantené: antes» salen de apariencia-historia.ts.
import { useContext, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { ChevronRight, Eye, Image as IcFoto, Palette, Type, Undo2 } from "lucide-react";
import { useAngosto } from "../angosto";
import { elegirApariencia } from "../apariencia";
import { fuente } from "../datos/fuente";
import { alCambiarFondo, elegirFondo, fondoDisponible, fondoElegido, fotoLista, ponerFoto, traerFoto, verFondo, type Foto } from "../fondo";
import { FONDO_FOTO, FONDOS, PASOS, type Eleccion, type FondoId } from "../fondo-puro";
import { Hora } from "../hilo/Turno";
import { Texto } from "../hilo/Texto";
import { Selector, type Opcion } from "../hilo/Selector";
import { t, type ClaveSola } from "../i18n";
import { useIdioma } from "../i18n/react";
import { enOtros } from "../i18n/Fijo";
import { MODO } from "../modo";
import { ACENTOS, BASE_TEMA_DEF, TEMA_MIO, TEMAS, contraste, derivarTema, normalizarHex, textoSobreAcento, type BaseTema } from "../temas";
import { alCambiarApariencia, apariencia, FUENTES, LETRA_DEF, LETRA_MAX, LETRA_MIN, MONOS, verSinGuardar, type Apariencia, type Fuente } from "../tipografia";
import { alCambiarVidrio, cambiarVidrio, vidrioElegido, vidrioEnWindows, vidrioSoportado } from "../vidrio";
import { Boton, Interruptor } from "../ui/componentes";
import { IcApariencia, IcAtencion, IcCodigo, IcEditar, IcImagen, IcLetra, IcOk, IcTipografia, ICONO } from "../ui/iconos";
import { Tooltip } from "../ui/apoyo";
import { crearHistoria } from "./apariencia-historia";
import { pendienteDeMostrar, suscribir } from "./ajustes-nav";
import { CerrarApariencia } from "./AjustesNav";
import "./apariencia.css";

type DatoProps = { nombre: ClaveSola; que: ClaveSola; icono?: ReactNode; children: ReactNode };
type Fila = (p: DatoProps) => ReactNode;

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

function Color({ Dato }: { Dato: Fila }) {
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
  useEffect(() => {
    if (salto?.opc === "ajustes.temaMio") setArmando(true);
  }, [salto]);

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

  return (
    <>
      <Dato nombre="ajustes.tema" que="ajustes.temaQue" icono={<IcApariencia {...ICONO} />}>
        <div className="pn-temas ap-temas" role="radiogroup" aria-label={t("ajustes.tema")}>
          {TEMAS.map((id) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={id === a.tema}
              data-tema-id={id}
              onClick={() => poner({ tema: id })}
            >
              {/* La muestra pinta con los tokens del tema de la propia muestra (temas-colores.css); "sistema" es mitad grafito, mitad claro. */}
              <span className="pn-muestra" aria-hidden="true">
                {id === "sistema" ? (
                  <>
                    <i data-tema="grafito" />
                    <i data-tema="claro" />
                  </>
                ) : (
                  <i data-tema={id} />
                )}
              </span>
              {t(`ajustes.tema.${id}`)}
            </button>
          ))}
          {a.mio ? (
            <button
              key={TEMA_MIO}
              type="button"
              role="radio"
              aria-checked={a.tema === TEMA_MIO}
              data-tema-id={TEMA_MIO}
              onClick={() => poner({ tema: TEMA_MIO })}
            >
              <span className="pn-muestra" aria-hidden="true">
                <i
                  style={
                    {
                      "--fondo-ventana": a.mio.fondo,
                      "--sup-1": a.mio.superficie,
                      "--acento": a.mio.acento,
                    } as CSSProperties
                  }
                />
              </span>
              {t("ajustes.tema.mio")}
            </button>
          ) : null}
        </div>
      </Dato>

      <Dato nombre="ajustes.acento" que="ajustes.acentoQue" icono={<IcApariencia {...ICONO} />}>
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
                  {activo ? <IcOk size={14} strokeWidth={2.5} aria-hidden="true" /> : null}
                </button>
              </Tooltip>
            );
          })}
          <label className="pn-acento-propio" data-activo={acentoEsPropio ? "" : undefined}>
            <input
              type="color"
              value={valorColorPropio}
              aria-label={t("ajustes.acentoPropioAria")}
              onChange={(e) => poner({ acento: e.target.value })}
            />
            <span>{t("ajustes.acentoPropio")}</span>
          </label>
        </div>
      </Dato>

      <Dato nombre="ajustes.temaMio" que="ajustes.temaMioQue" icono={<IcEditar {...ICONO} />}>
        <button type="button" className="ap-fila" aria-expanded={armando} onClick={() => setArmando(!armando)}>
          <span>{t("ap.armar")}</span>
          <span className="ap-fila-d">{t("ap.cuatro")}</span>
          <ChevronRight size={16} aria-hidden="true" />
        </button>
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
      </Dato>
    </>
  );
}

function Muestra({ id, nombre, puesto, alElegir, foto, children }: { id: FondoId | null; nombre: string; puesto: boolean; alElegir: () => void; foto?: string; children?: ReactNode }) {
  return (
    <button type="button" role="radio" className="fondo-op" aria-checked={puesto} data-fondo-id={id ?? "sin"} onClick={alElegir}>
      <span className="fondo-mini" data-fondo-muestra={id ?? "sin"} data-tarjeta={id && (id !== FONDO_FOTO || foto) ? "" : undefined} style={foto ? { backgroundImage: `url("${foto}")` } : undefined} aria-hidden="true">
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

function Fondo({ Dato }: { Dato: Fila }) {
  const { id, paso } = useSyncExternalStore(alCambiarFondo, fondoElegido);
  const foto = useSyncExternalStore(alCambiarFondo, fotoLista);
  useSyncExternalStore(alCambiarApariencia, apariencia);
  const [estado, setEstado] = useState<"" | "preparando" | "error" | "sin-guardar">("");
  const campo = useRef<HTMLInputElement>(null);
  const etiqueta = useId();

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
  const claro = getComputedStyle(document.documentElement).colorScheme === "light";

  return (
    <Dato nombre="ajustes.fondo" que="ajustes.fondoQue" icono={<IcApariencia {...ICONO} />}>
      <div className="fondo-ops" data-luz={claro ? "claro" : "oscuro"} data-fondo-paso={paso} role="radiogroup" aria-label={t("ajustes.fondo")}>
        <Muestra id={null} nombre={t("ajustes.fondo.sin")} puesto={id === null} alElegir={() => ponerFondo({ id: null })} />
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
          {foto ? null : <IcImagen size={20} strokeWidth={1.75} />}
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
      <div className="fondo-pie">
        {foto ? <Boton onClick={abrirGaleria}>{t("ajustes.fondo.otraFoto")}</Boton> : null}
        <p className="fondo-nota" role="status">
          {t(estado === "preparando" ? "ajustes.fondo.preparando" : "ajustes.fondo.privada")}
        </p>
        {estado === "error" || estado === "sin-guardar" ? (
          <p className="fondo-nota" role="alert">
            {t(estado === "error" ? "ajustes.fondo.error" : "ajustes.fondo.sinGuardar")}
          </p>
        ) : null}
      </div>
      {id ? (
        <div className="fondo-pie">
          <span id={etiqueta} className="fondo-nota">
            {t("ajustes.fondo.transparencia")}
          </span>
          <div className="pn-seg" role="group" aria-labelledby={etiqueta}>
            {PASOS.map((p) => (
              <button key={p} type="button" aria-pressed={p === paso} onClick={() => ponerFondo({ paso: p })}>
                {t(`ajustes.fondo.paso.${p}`)}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </Dato>
  );
}

const opcionesFuente = (fuentes: readonly Fuente[]): Opcion[] =>
  fuentes.map((f, i) => ({ id: f.id, nombre: f.nombre ?? t("ajustes.fuenteSistema"), desc: f.nombre === null ? t("ajustes.fuenteSistemaQue") : "", rec: i === 0, fuente: f.pila }));
const LETRAS = Array.from({ length: LETRA_MAX - LETRA_MIN + 1 }, (_, i) => LETRA_MIN + i);

function Letra({ Dato }: { Dato: Fila }) {
  const a = useSyncExternalStore(alCambiarApariencia, apariencia);
  return (
    <>
      <Dato nombre="ajustes.letra" que="ajustes.letraQue" icono={<IcLetra {...ICONO} />}>
        <div className="pn-letra" role="radiogroup" aria-label={t("ajustes.letra")}>
          {LETRAS.map((n) => (
            <button key={n} type="button" role="radio" aria-checked={n === a.letra} aria-label={t("ajustes.letraPx", { n })} data-def={n === LETRA_DEF ? "" : undefined} onClick={() => poner({ letra: n })}>
              {n}
            </button>
          ))}
        </div>
      </Dato>
      <Dato nombre="ajustes.fuente" que="ajustes.fuenteQue" icono={<IcTipografia {...ICONO} />}>
        <div className="pn-sel pn-abajo">
          <Selector etiqueta={t("ajustes.fuente")} opciones={opcionesFuente(FUENTES)} valor={a.fuente} alElegir={(fuente) => poner({ fuente })} abierto={MODO.variante === "fuente"} reserva={enOtros("ajustes.fuenteSistema")} />
        </div>
      </Dato>
      <Dato nombre="ajustes.mono" que="ajustes.monoQue" icono={<IcCodigo {...ICONO} />}>
        <div className="pn-sel pn-abajo">
          <Selector etiqueta={t("ajustes.mono")} opciones={opcionesFuente(MONOS)} valor={a.mono} alElegir={(mono) => poner({ mono })} abierto={MODO.variante === "mono"} reserva={enOtros("ajustes.fuenteSistema")} />
        </div>
      </Dato>
    </>
  );
}

/** La muestra: el mismo fondo, tinte, globos y texto que el chat. No se toca (`inert`). */
function ChatMuestra({ fondo }: { fondo: Eleccion }) {
  const foto = useSyncExternalStore(alCambiarFondo, fotoLista);
  const angosto = useAngosto();
  const id = fondoDisponible && angosto && fondo.paso !== "nada" ? fondo.id : null;
  const claro = document.documentElement.style.colorScheme === "light" || document.documentElement.dataset.tema === "claro";
  const url = id === FONDO_FOTO ? foto?.[claro ? "claro" : "oscuro"] : undefined;
  const ts = useMemo(() => new Date().setHours(20, 29, 0, 0), []);
  return (
    <div className="ap-muestra" data-fondo-muestra={id ?? "sin"} style={url ? { backgroundImage: `url("${url}")` } : undefined}>
      <div className="ap-chat" inert>
        <div className="ap-migas">{t("ap.muestraTitulo")}</div>
        <div className="ap-conv">
          <div className="el">
            <Texto texto={t("ap.muestraEl")} vivo={false} />
          </div>
          <Hora ts={ts} />
          <div className="yo">
            <Texto texto={t("ap.muestraYo")} propio />
          </div>
        </div>
      </div>
    </div>
  );
}

type Pestana = "color" | "fondo" | "letra";
const PESTANA_DE: Partial<Record<string, Pestana>> = { "ajustes.tema": "color", "ajustes.acento": "color", "ajustes.temaMio": "color", "ajustes.fondo": "fondo", "ajustes.vidrio": "fondo", "ajustes.letra": "letra", "ajustes.fuente": "letra", "ajustes.mono": "letra" };

export function AjustesApariencia({ Dato, DatoConTexto }: { Dato: Fila; DatoConTexto: Fila }) {
  useIdioma();
  const pasos = useSyncExternalStore(historia.suscribir, historia.pasos);
  useSyncExternalStore(alCambiarApariencia, apariencia);
  const fondo = useSyncExternalStore(alCambiarFondo, fondoElegido);
  const vidrio = useSyncExternalStore(alCambiarVidrio, vidrioElegido);
  const salto = useSyncExternalStore(suscribir, pendienteDeMostrar);
  const cerrar = useContext(CerrarApariencia);
  const [pestana, setPestana] = useState<Pestana>(() => (MODO.variante === "fondo" || MODO.variante === "letra" ? MODO.variante : MODO.variante === "fuente" || MODO.variante === "mono" ? "letra" : "color"));
  const [antes, setAntes] = useState(false);
  const hayFondo = fondoDisponible || vidrioSoportado;

  useEffect(() => {
    const p = salto ? PESTANA_DE[salto.opc] : undefined;
    if (p) setPestana(p);
  }, [salto]);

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
      <div className="ap-barra">
        <button type="button" className="ap-deshacer" disabled={!pasos} aria-label={t("ap.deshacer")} data-tip={t("ap.deshacer")} onClick={() => { const x = historia.deshacer(); if (x) void volverA(x); }}>
          <Undo2 size={18} aria-hidden="true" />
        </button>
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
        <button type="button" className="ap-listo" onClick={() => { historia.borrar(); cerrar?.(); }}>
          {t("ap.listo")}
        </button>
      </div>
      <p className="ap-nota">{t("ap.guardado")}</p>
      <ChatMuestra fondo={antes ? (historia.inicio()?.f ?? fondo) : fondo} />
      <div className="ap-panel">
        <div className="ap-pestanas" role="tablist">
          {pestanas.map((p) => (
            <button key={p.id} type="button" role="tab" data-pestana={p.id} aria-selected={p.id === pestana} onClick={() => setPestana(p.id)}>
              {p.icono} {t(p.nombre)}
            </button>
          ))}
        </div>
        <div role="tabpanel" hidden={pestana !== "color"}>
          <Color Dato={Dato} />
        </div>
        {hayFondo ? (
          <div role="tabpanel" hidden={pestana !== "fondo"}>
            {fondoDisponible ? <Fondo Dato={Dato} /> : null}
            {vidrioSoportado ? (
              <DatoConTexto nombre="ajustes.vidrio" que={vidrioEnWindows ? "ajustes.vidrioQueWindows" : "ajustes.vidrioQue"} icono={<IcApariencia {...ICONO} />}>
                <div className="pn-sel">
                  <Interruptor activo={vidrio} aria-label={t("ajustes.vidrio")} alCambiar={(si) => { anotar("vidrio"); elegirVidrio(si); }} />
                </div>
              </DatoConTexto>
            ) : null}
          </div>
        ) : null}
        <div role="tabpanel" hidden={pestana !== "letra"}>
          <Letra Dato={Dato} />
        </div>
      </div>
    </div>
  );
}
