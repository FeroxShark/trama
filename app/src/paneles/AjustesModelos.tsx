// Ajustes > Modelos y proveedores: qué modelo usan el líder y cada tipo de worker (Claude, Gemini o uno local por Ollama),
// los modelos locales y los límites de Gemini. Es el archivo `~/.config/trama/modelos.json` que también lee `pa`. Trabaja
// sobre un borrador (modelos-borrador.ts): nada se escribe hasta Guardar, y sin archivo se muestra lo que corre hoy y no se
// crea nada hasta que se guarda un cambio. Los modelos locales se detectan preguntándole a Ollama (`/api/tags`); acá no se
// carga ninguno. Desde el celular (`soloPc`) se cambia todo el dibujo del equipo, las reglas, qué modelos se permiten, el consejero
// y el contexto (`cambiarModelos`, electron/modelos-celular.ts); lo demás se ve apagado con su cartel, porque el main lo rechaza.
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Check, FileClock, Plus, X } from "lucide-react";
import { Interruptor } from "../ui/componentes";
import { VERSION, type Uso } from "../datos/contrato";
import { fuente } from "../datos/fuente";
import { refrescarModelos } from "../datos/modelos-vivos";
import { avisarPerfil, EVENTO_PERFIL, perfilDe, type Perfil } from "../datos/perfil-reparto";
import { fuentePaneles, type Bajada, type EntornoOllama, type EstadoModelos, type Sondeo } from "../datos/paneles";
import { anotarSabido, sabido, useSabido } from "../datos/sabido";
import { defDe, EMPRESAS, type Empresa } from "../hilo/modelos";
import { Logo } from "../hilo/Logos";
import { effortsDeMenu } from "../hilo/opciones";
import { Selector, type Opcion } from "../hilo/Selector";
import { t, textoMain } from "../i18n";
import { enOtros, Fijo } from "../i18n/Fijo";
import { MODO } from "../modo";
import { main, mensaje } from "../puente";
import { Acciones, type FilaDato } from "./AjustesEditar";
import { Info, Pastilla, Tooltip } from "../ui/apoyo";
import { AjustesCupos, CuposTarjetas } from "./AjustesCupos";
import { AjustesCreditos } from "./AjustesCreditos";
import { TarjetaPlanDia } from "../barra/TarjetaPlanDia";
import { Boton } from "../ui/componentes";
import { Cat } from "./AjustesNav";
import { PanelCargando } from "./PanelCargando";
import { AjustesDsh } from "./AjustesDsh";
import { AjustesOpencode } from "./AjustesOpencode";
import { AjustesConectores } from "./AjustesConectores";
import { AjustesPrecios } from "./AjustesPrecios";
import { ModelosParaWorkers } from "./AjustesWorkers";
import { seguirCurva } from "./curva-carga";
import type { VistaCurva } from "../../electron/curva-modelos";
import { canalOrquestacion, orqVista, ponerEstiloOrq, ponerModoOrq, type EstadoOrquestacion, type ReglaLider } from "./orq/contrato";
import { cambioDeReglas, REGLA_AVANCES } from "./orq/equipo-logica";
import { EquipoDibujo } from "./orq/EquipoDibujo";
import { Plegable } from "./orq/Plegable";
import { ProbarReparto } from "./orq/ProbarReparto";
import { ReglasLider } from "./orq/ReglasLider";
import "./orq/equipo.css";
import { PlanesSuscripcion } from "./AjustesPlanes";
import type { VistaPlanes } from "../../electron/costo-planes-texto";
import { AutocompactFilas } from "./AjustesAutocompact";
import { AjustesAyudantes } from "./AjustesAyudantes";
import { AjustesMemoria } from "./AjustesMemoria";
import { AdvisorFilas } from "./AjustesAdvisor";
import { AjustesOrquestador } from "./AjustesOrquestador";
import { AjustesPresets } from "./AjustesPresets";
import { GuiaOllama, SugeridosOllama, textoBajada } from "./AjustesLocales";
import { LocalesDetectados } from "./LocalesDetectados";
import { irA, marcar } from "./ajustes-nav";
import { LogoProveedor } from "../ui/logos";
import { avisosTope } from "./cupos-aviso";
import {
  agregarLocal,
  borradorDe,
  configDe,
  ponerAvancesVivo,
  esAutomatico,
  modelosPara,
  nombreModeloValido,
  destrabarOn,
  DESTRABAR_MODELOS,
  nombreGemini,
  ponerAutomatico,
  ponerDestrabar,
  ponerPermitirMax,
  porcentaje,
  quitarLocal,
  sucio,
  TIPOS,
  todoEn,
  URL_OLLAMA,
  type Borrador,
  type Eleccion,
  type Modelo,
  type Proveedor,
} from "./modelos-borrador";
import { esClaude, esGrok, urlOllama } from "../../electron/modelos-tipos";
import { cambiosCelular } from "../../electron/modelos-celular";
import type { EfectivoPa } from "../../electron/modelos-config";

/** Para las capturas: `mdl` (con archivo), `mdl-agregar` (con el panel de otra dirección abierto), `mdl-lider` (el selector del líder abierto), `mdl-bajando` (un modelo a mitad de bajada), `mdl-sinollama` (Ollama sin instalar), `mdl-apagado` (instalado y apagado), `mdl-sugeridos` (los modelos sugeridos), `mdl-servidores` (lo que se detecta en la máquina), `mdl-prender` (con el aviso de prender abierto), `mdl-guias` (las guías de instalación), `mdl-win` (lo mismo visto desde Windows), `mdl-tope` (el aviso de un tope cruzado) y `sinmdl` (sin archivo). */
const VARIANTE = MODO.variante ?? "";

const ES_CAPTURA = VARIANTE.startsWith("mdl") || VARIANTE === "sinmdl";

const GRUPO: Record<Proveedor, string> = { anthropic: "Anthropic", google: "Google", grok: "Grok", ollama: "Ollama", otro: "" };
/** El logo y el lugar de cada proveedor en el menú en columnas (los de Ollama van en "Local", como en el selector de modelos del hilo). */
const COLUMNA: Record<Proveedor, { /** `null`: sin logo propio, va sólo el nombre. */ empresa: Empresa | null; col: string; colNombre: string; colOrden: number } | null> = {
  anthropic: { empresa: "anthropic", col: "anthropic", colNombre: EMPRESAS.anthropic, colOrden: 0 },
  google: { empresa: "google", col: "google", colNombre: EMPRESAS.google, colOrden: 1 },
  grok: { empresa: null, col: "grok", colNombre: "Grok", colOrden: 2 },
  ollama: { empresa: "ollama", col: "local", colNombre: EMPRESAS.local, colOrden: 3 },
  otro: null,
};

/** El borrador con que nace el panel; `mdl-auto-solo` se captura con «Hacelo vos» ya elegido. */
const borradorCapturado = (e: EstadoModelos): Borrador => (VARIANTE === "mdl-auto-solo" ? ponerEstiloOrq(borradorDe(e), "solo") : borradorDe(e));

const sinMarca = (o: Opcion): Opcion => ({ ...o, rec: false });

/** La descripción de un modelo, en el idioma de ahora. */
function descDe(m: Modelo): string {
  if (m.desc === "neon") return t("mdl.desc.neon");
  if (m.desc === "helium") return t("mdl.desc.helium");
  if (m.desc === "argon") return t("mdl.desc.argon");
  if (m.desc === "hydrogen") return t("mdl.desc.hydrogen");
  if (m.desc === "agy") return t("mdl.desc.agy");
  if (m.desc === "grok") return t("mdl.desc.grok");
  if (m.desc === "local") return t("mdl.desc.local");
  if (m.desc === "otro") return t("mdl.desc.otro");
  const d = defDe(m.id);
  return d ? t(d.desc) : "";
}

/** Las opciones de un selector de modelo, con "Como hoy" delante cuando se puede dejar sin elegir. */
function opcionesDe(modelos: Modelo[], comoHoy: boolean): Opcion[] {
  const ops = modelos.map((m): Opcion => {
    const c = COLUMNA[m.proveedor];
    if (!c) return { id: m.id, nombre: m.nombre, desc: descDe(m), grupo: t("mdl.grupoOtro"), col: "otro", colOrden: 4 };
    return {
      id: m.id,
      nombre: m.nombre,
      desc: descDe(m),
      grupo: GRUPO[m.proveedor],
      marca: c.empresa ? <Logo empresa={c.empresa} modelo={m.id} /> : <LogoProveedor id="grok" />,
      col: c.col,
      colNombre: c.colNombre,
      colMarca: c.empresa ? <Logo empresa={c.col === "local" ? "local" : c.empresa} /> : <LogoProveedor id="grok" />,
      colOrden: c.colOrden,
    };
  });
  const cab: Opcion[] = [];
  if (comoHoy) cab.push({ id: "", nombre: t("ajustes.mdlComoHoy"), desc: t("ajustes.mdlComoHoyQue") });
  return [...cab, ...ops];
}

const gb = (n: number | null) => (n === null ? "" : `${(n / 1e9).toFixed(1)} GB`);

type Estado = Sondeo | "comprobando";

/** El aviso aparece arriba de lo que se estaba cambiando, que puede haber quedado lejos. */
const aLaVista = (n: HTMLElement | null) => n?.scrollIntoView({ block: "center" });

/** Un pedazo de Ajustes que desde el celular se ve pero no se cambia: apagado y con «Sólo desde la PC». En la PC no agrega nada. */
function Cerrado({ si, children }: { si: boolean; children: ReactNode }) {
  if (!si) return children;
  return (
    <>
      <p className="pn-solo-pc">{t("ajustes.aaSoloPc")}</p>
      <fieldset disabled className="pn-cerrado">
        {children}
      </fieldset>
    </>
  );
}

/** El modelo de una fila y, si es de Claude, su esfuerzo. */
export function EleccionSel({
  etiqueta,
  modelos,
  valor,
  comoHoy,
  alModelo,
  alEffort,
  abierto,
}: {
  etiqueta: string;
  modelos: Modelo[];
  valor: Eleccion | undefined;
  comoHoy: boolean;
  alModelo: (id: string) => void;
  alEffort: (e: string) => void;
  abierto?: boolean;
}) {
  const ops = opcionesDe(modelos, comoHoy);
  const claude = valor && esClaude(valor.modelo);
  return (
    <div className="pn-sel">
      <Selector etiqueta={t("ajustes.mdlSelModelo", { que: etiqueta })} opciones={ops} valor={valor?.modelo ?? ""} alElegir={alModelo} reserva={[]} abierto={abierto} columnas />
      {claude ? (
        <Selector
          etiqueta={t("ajustes.mdlSelEsfuerzo", { que: etiqueta })}
          opciones={effortsDeMenu(valor.modelo).map(sinMarca)}
          valor={valor.effort ?? ""}
          alElegir={alEffort}
          reserva={[]}
        />
      ) : null}
    </div>
  );
}

export function AjustesModelos({ Dato, plan = null }: { Dato: FilaDato; plan?: string | null }) {
  const [e, setE] = useSabido<EstadoModelos | null>("modelos", null);
  const [falla, setFalla] = useState<string | null>(null);
  const [b, setB] = useState<Borrador | null>(() => (e ? borradorCapturado(e) : null));
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  /** Lo que se quiso guardar había cambiado mientras tanto en otro lado: el aviso; el panel ya muestra lo de ahora. */
  const [choque, setChoque] = useState<"main.modelosCambioEnPc" | "main.modelosCambioOtro" | null>(null);
  const [estados, setEstados] = useState<Record<string, Estado>>(() => Object.fromEntries((b?.locales ?? []).flatMap((l) => { const s = sabido<Sondeo>(`ollama:${l.url}`); return s ? [[l.url, s]] : []; })));
  const [ag, setAg] = useState<{ url: string; sondeo: Estado | null } | null>(null);
  const [ollama, setOllama] = useState<Estado>(() => sabido<Sondeo>(`ollama:${URL_OLLAMA}`) ?? "comprobando");
  const [bajando, setBajando] = useState<Record<string, Bajada>>({});
  const [bajar, setBajar] = useState("");
  const [errBajar, setErrBajar] = useState<string | null>(null);
  const [listo, setListo] = useState<string | null>(null);
  const [uso, setUso] = useSabido<Uso | null>("uso", null);
  // Costo por suscripción: datos de planes (Priors) y el plan detectado; llegan aparte y nunca frenan el panel.
  const [planes, setPlanes] = useSabido<VistaPlanes | null>("planes", null);
  // Lo del gráfico de la hoja de modelos (Artificial Analysis y los planes): llega aparte y se repinta con cada tabla nueva.
  const [curva, setCurva] = useSabido<VistaCurva | null | "cargando">("curva", "cargando");
  useEffect(() => seguirCurva(fuentePaneles, setCurva), []);
  const [entorno, setEntorno] = useSabido<EntornoOllama | null>("ollama-entorno", null);
  // Lo que `pa --modelos` dice que corre hoy tarda (corre `reparto` por tipo): la config se muestra sin esperarlo y esto llega después.
  const [efectivo, setEfectivo] = useState<EfectivoPa | null | "pendiente">(() => sabido<EfectivoPa>("modelos-efectivo") ?? "pendiente");
  const vivo = useRef(true);
  const pedidoEfectivo = useRef(0);
  const sondeados = useRef(new Set<string>());
  const sec = useRef<HTMLDivElement>(null);
  // Las reglas del líder y si la persona ya tiene su orquestación: van por su canal y no frenan el panel.
  const [orq, setOrq] = useSabido<EstadoOrquestacion | null>("orquestacion", null);
  const [reglas, setReglas] = useState<ReglaLider[] | null>(null);
  const [reglasEstado, setReglasEstado] = useState<{ guardando: boolean; ok: boolean; error: string | null }>({ guardando: false, ok: false, error: null });
  // Conexión con la PC (en el celular) o el motor: sin conexión, los controles no hacen de cuenta que guardaron.
  const [sinConexion, setSinConexion] = useState(() => typeof navigator !== "undefined" && navigator.onLine === false);
  const eRef = useRef(e);
  const bRef = useRef(b);
  const reglasRef = useRef(reglas);
  eRef.current = e;
  bRef.current = b;
  reglasRef.current = reglas;
  useEffect(() => {
    const offMain = main?.conexion?.alCambiar((c) => setSinConexion(c === false || c === "vieja"));
    const alCaer = () => setSinConexion(true);
    const alVolver = () => setSinConexion(false);
    window.addEventListener("offline", alCaer);
    window.addEventListener("online", alVolver);
    return () => {
      offMain?.();
      window.removeEventListener("offline", alCaer);
      window.removeEventListener("online", alVolver);
    };
  }, []);
  useEffect(() => {
    const canal = canalOrquestacion();
    if (!canal) return;
    const leer = () =>
      void canal.estado().then(
        (x) => vivo.current && setOrq(x),
        (x) => vivo.current && setReglasEstado((r) => ({ ...r, error: mensaje(x) })),
      );
    leer();
    // Si otro aparato (el celular o la PC) guardó reglas, esta ventana se actualiza sola sin recargar (si no hay cambios sin guardar).
    return canal.alCambiar?.(() => {
      if (!reglasRef.current) leer();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    vivo.current = true;
    return () => void (vivo.current = false);
  }, []);

  /** Pide lo que corre hoy; un fallo (o un `pa` viejo) deja `null` y el panel lo arma del borrador. `callado`: lo de antes sigue valiendo hasta que llegue. */
  const pedirEfectivo = (callado = false) => {
    const mio = ++pedidoEfectivo.current;   // si hay otro pedido en el aire (se guardó mientras tanto), contesta el último
    if (!callado) setEfectivo("pendiente");
    void fuentePaneles.efectivoModelos().then(
      (x) => vivo.current && mio === pedidoEfectivo.current && setEfectivo(x && anotarSabido("modelos-efectivo", x)),
      () => vivo.current && mio === pedidoEfectivo.current && setEfectivo(null),
    );
  };
  useEffect(() => {
    const leer = () =>
      void fuentePaneles.planes().then(
        (v) => vivo.current && setPlanes(v),
        () => undefined,
      );
    leer();
    // El motor refresca Priors de fondo (cada hora, caché de 6 h) y avisa con la tabla nueva: se vuelve a leer.
    return fuentePaneles.alTablaNueva(leer);
  }, []);
  useEffect(() => {
    const deEntrada = sabido<EstadoModelos>("modelos");
    fuentePaneles.modelos().then(
      (r) => {
        if (!vivo.current) return;
        if (r.version !== VERSION) return setFalla(t("error.version", { que: t("ajustes.mdlTitulo"), v: r.version, conozco: VERSION }));
        // Si dice lo mismo que lo que ya se veía, no se toca nada (ni lo que se haya empezado a cambiar); si no, manda lo recién leído.
        const igual = deEntrada !== undefined && anotarSabido("modelos", r) === deEntrada;
        if (!igual) {
          setE(r);
          setB(borradorCapturado(r));
        }
        pedirEfectivo(igual && sabido("modelos-efectivo") !== undefined);
        if (VARIANTE === "mdl-agregar") void detectar(URL_OLLAMA);
      },
      (x) => vivo.current && setFalla(mensaje(x)),
    );
    // Si el celular o la PC guardaron cambios en `modelos.json`, esta ventana los muestra sin recargar (sin pisar un borrador a medio editar).
    return fuentePaneles.alCambiarModelos(() => {
      void fuentePaneles.modelos().then((r) => {
        if (!vivo.current || r.version !== VERSION || r.error) return;
        anotarSabido("modelos", r);
        const curE = eRef.current;
        const curB = bRef.current;
        const editando =
          curE !== null &&
          curB !== null &&
          (curE.soloPc === true ? (() => { const cfg = configDe(curB); return cfg === null || cambiosCelular(curE.config, cfg).length > 0; })() : sucio(curE, curB));
        if (!editando) {
          setE(r);
          setB(borradorDe(r));
        }
        pedirEfectivo(true);
        void refrescarModelos();
        avisarPerfil(perfilDe(r.config));
      }, () => {});
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Mira si el Ollama de esta computadora contesta y qué modelos tiene: no carga nada. */
  async function mirarOllama(callado = false) {
    if (!callado) setOllama("comprobando");
    const s = await fuentePaneles.sondearOllama(URL_OLLAMA).catch((x): Sondeo => ({ ok: false, motivo: mensaje(x) }));
    if (vivo.current) setOllama(anotarSabido(`ollama:${URL_OLLAMA}`, s));
  }
  useEffect(() => {
    void mirarOllama(true);
    void fuentePaneles.bajadas().then((l) => vivo.current && l.some((x) => x.estado === "bajando") && setBajando(Object.fromEntries(l.filter((x) => x.estado === "bajando").map((x) => [x.modelo, x]))));
    const off = fuentePaneles.alBajar((x) => {
      if (!vivo.current) return;
      setBajando((a) => {
        const { [x.modelo]: _, ...resto } = a;
        return x.estado === "bajando" ? { ...resto, [x.modelo]: x } : resto;
      });
      if (x.estado === "listo") {
        setListo(x.modelo);
        void mirarOllama();
      } else if (x.estado === "error") setErrBajar(t("ajustes.mdlBajarFallo", { nombre: x.modelo, motivo: textoMain(x.motivo ?? "") }));
    });
    return off;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    void fuentePaneles.entornoOllama().then((x) => vivo.current && setEntorno(x), () => {});
  }, []);
  useEffect(() => {
    void fuente.uso().then((u) => vivo.current && setUso(u), () => {});
    return fuente.alCambiarUso((u) => vivo.current && setUso(u));
  }, []);

  // La barra de cupos guardó otro perfil de reparto: Ajustes lo muestra ya (sin tocar lo que haya a medio editar fuera del perfil).
  useEffect(() => {
    const alAvisar = (ev: Event) => {
      const p = (ev as CustomEvent<Perfil>).detail;
      const poner = <T extends { perfil?: Perfil }>(x: T): T => {
        const { perfil: _, ...resto } = x;
        return (p === "equilibrado" ? resto : { ...resto, perfil: p }) as T;
      };
      setE((x) => (x ? { ...x, config: poner(x.config) } : x));
      setB((x) => (x ? poner(x) : x));
    };
    window.addEventListener(EVENTO_PERFIL, alAvisar);
    return () => window.removeEventListener(EVENTO_PERFIL, alAvisar);
  }, []);

  /** Pregunta a Ollama qué tiene: no carga nada. */
  async function detectar(url: string) {
    setAg({ url, sondeo: "comprobando" });
    const s = await fuentePaneles.sondearOllama(url).catch((x): Sondeo => ({ ok: false, motivo: mensaje(x) }));
    if (vivo.current) setAg((a) => (a && a.url === url ? { url, sondeo: s } : a));
  }

  // Cada dirección de los locales se comprueba una vez: responde o no.
  const urls = useMemo(() => (b ? [...new Set(b.locales.map((l) => l.url))].sort() : []), [b]);
  const clave = urls.join("|");
  useEffect(() => {
    for (const url of urls) {
      if (sondeados.current.has(url)) continue;
      sondeados.current.add(url);
      setEstados((x) => (x[url] === undefined ? { ...x, [url]: "comprobando" } : x));
      void fuentePaneles
        .sondearOllama(url)
        .catch((x): Sondeo => ({ ok: false, motivo: mensaje(x) }))
        .then((s) => {
          const v = anotarSabido(`ollama:${url}`, s);
          if (vivo.current) setEstados((x) => (x[url] === v ? x : { ...x, [url]: v }));
        });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave]);

  const visible = e !== null && b !== null;
  useEffect(() => {
    if (!visible || !ES_CAPTURA) return;
    // Captura: `mdl-agregar` deja a la vista los locales y su panel; el resto, la cabecera de la sección.
    const mira = sec.current?.querySelector(VARIANTE === "mdl-agregar" ? ".mdl-panel" : VARIANTE === "mdl-bajando" || VARIANTE === "mdl-sinollama" || VARIANTE === "mdl-apagado" ? ".mdl-ollama" : VARIANTE.startsWith("mdl-wk") ? ".mdl-wk" : VARIANTE === "mdl-sugeridos" ? ".ol-sug" : VARIANTE === "mdl-servidores" || VARIANTE === "mdl-prender" || VARIANTE === "mdl-win" || VARIANTE === "mdl-guias" ? ".lc" : VARIANTE === "mdl-tope" ? ".mdl-cruce" : VARIANTE.startsWith("mdl-compactar") ? ".mdl-compactar" : "x:not(x)");
    if (mira) mira.scrollIntoView({ block: "center" });
    // Las del dibujo se miran desde arriba, con el título de la categoría a la vista.
    else if (VARIANTE === "mdl-auto-reglas") sec.current?.querySelector(".orq-plegables")?.scrollIntoView({ block: "start" });
    else if (!/^mdl-(auto|comparar)/.test(VARIANTE)) sec.current?.scrollIntoView({ block: "start" });
    // La tabla de workers carga después y empuja lo de abajo: «Contexto antes de compactar» se vuelve a centrar cuando ya está.
    if (!VARIANTE.startsWith("mdl-compactar")) return;
    const ids = [900, 1500, 2200].map((ms) => window.setTimeout(() => (VARIANTE === "mdl-compactar-limpio" ? sec.current?.querySelector(".mdl-compactar > :last-child") : (sec.current?.querySelector(".cmp-avisos") ?? sec.current?.querySelector(".mdl-compactar")))?.scrollIntoView({ block: "center" }), ms));
    return () => ids.forEach((id) => window.clearTimeout(id));
  }, [visible]);

  // Lo que le falta a Locales y a Cupos se dice en la barra lateral (ajustes-nav.ts).
  const sinResponder = b !== null && b.locales.some((l) => {
    const s = estados[l.url];
    return typeof s === "object" && !s.ok;
  });
  const primero = b !== null ? avisosTope(b, uso)[0] : undefined;
  const marcaTope = primero ? `${primero.quien}|${primero.ventana}|${primero.pct}` : null;
  useEffect(() => {
    marcar("locales", sinResponder ? "aj.marca.ollama" : null);
    if (!primero) marcar("cupos", null);
    else marcar("cupos", "aj.marca.topeDe", { quien: "Claude", ventana: t(primero.ventana === "5h" ? "cu.ventana5h" : "cu.ventanaSem"), pct: String(primero.pct) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sinResponder, marcaTope]);
  useEffect(
    () => () => {
      marcar("locales", null);
      marcar("cupos", null);
    },
    [],
  );

  if (falla)
    return (
      <Cat id="modelos">
        <div className="pn-aviso" data-error>{textoMain(falla)}</div>
      </Cat>
    );
  if (!e || !b)
    return (
      <Cat id="modelos">
        <PanelCargando />
      </Cat>
    );

  const cambiar = (nuevo: Borrador | ((actual: Borrador) => Borrador)) => {
    setB(typeof nuevo === "function" ? (x) => (x ? nuevo(x) : x) : nuevo);
    setError(null);
    setOk(false);
    setChoque(null);
  };
  const soloPc = e.soloPc === true;
  const config = configDe(b);
  const cambios = soloPc && config ? cambiosCelular(e.config, config) : [];
  const hayCambio = soloPc ? cambios.length > 0 : sucio(e, b);
  const instaladosOl = typeof ollama === "object" && ollama.ok ? ollama.modelos : null;
  const bajandoLista = Object.values(bajando);
  const valido = config !== null;
  const auto = esAutomatico(b);
  const locales = b.locales;
  const modelos = modelosPara(locales, [b.lider?.modelo ?? "", b.orquestacion.modelo?.modelo ?? "", ...TIPOS.map((x) => b.workers[x]?.modelo ?? "").filter((x) => !esGrok(x))], e.agy ?? true);
  // Los de Grok van sólo en los tipos de worker: no hay chat del líder ni orquestador con Grok.
  const modelosWorker = modelosPara(locales, TIPOS.map((x) => b.workers[x]?.modelo ?? ""), e.agy ?? true, e.grok);

  const guardar = async () => {
    if (!config || !hayCambio) return;
    if (sinConexion) {
      setError(t("error.sinConexion"));
      return;
    }
    setGuardando(true);
    setError(null);
    setOk(false);
    try {
      const nuevo = await (soloPc ? fuentePaneles.cambiarModelos(cambios) : fuentePaneles.guardarModelos(config, configDe(borradorDe(e)) ?? e.config));
      if (!vivo.current) return;
      if (nuevo.version !== VERSION) throw new Error(t("error.version", { que: t("ajustes.mdlTitulo"), v: nuevo.version, conozco: VERSION }));
      setE(nuevo);
      setB(borradorDe(nuevo));
      setOk(true);
      pedirEfectivo();
      // Los selectores de modelo (nuevo líder, etc.) siguen lo guardado sin reiniciar.
      void refrescarModelos();
      // La barra de cupos muestra el perfil guardado.
      avisarPerfil(perfilDe(nuevo.config));
    } catch (x) {
      // Si lo mismo cambió en otro lado (en la PC, visto desde el celular; o al revés): se muestra lo de ahora, para elegir de nuevo sobre eso.
      const aviso = soloPc ? "main.modelosCambioEnPc" : "main.modelosCambioOtro";
      const nuevo = mensaje(x) === t(aviso) ? await fuentePaneles.modelos().catch(() => null) : null;
      if (!vivo.current) return;
      if (nuevo?.version === VERSION && !nuevo.error) {
        setE(nuevo);
        setB(borradorDe(nuevo));
        setChoque(aviso);
      } else setError(mensaje(x));
    } finally {
      if (vivo.current) setGuardando(false);
    }
  };

  // Con lo guardado a la vista, `pa` dice con qué corre cada cosa; si no, se calcula del borrador.
  const ef = efectivo === "pendiente" ? null : efectivo;
  const soloGemini = e.solo_gemini === true;
  const hoy = { ef, soloGemini, sinCambios: !hayCambio };

  // Las reglas, con la de los avances siempre presente aunque el canal no conteste.
  const guardadas = orq?.reglas ?? [];
  const reglasVista = reglas ?? (guardadas.some((r) => r.id === REGLA_AVANCES) ? guardadas : [...guardadas, { id: REGLA_AVANCES, texto: "", activa: b.avancesVivo, mia: false }]);
  const cambioReglas = reglas ? cambioDeReglas(guardadas, reglas) : null;
  const prendidas = reglasVista.filter((r) => (r.id === REGLA_AVANCES ? b.avancesVivo : r.activa)).length;
  const guardarReglas = async () => {
    const canal = canalOrquestacion();
    if (!canal || !cambioReglas) return;
    if (sinConexion) {
      setReglasEstado({ guardando: false, ok: false, error: t("error.sinConexion") });
      return;
    }
    setReglasEstado({ guardando: true, ok: false, error: null });
    try {
      const nuevo = await canal.guardarReglas(cambioReglas, guardadas);
      if (!vivo.current) return;
      setOrq(nuevo);
      setReglas(null);
      setReglasEstado({ guardando: false, ok: true, error: null });
    } catch (x) {
      const aviso = soloPc ? "main.modelosCambioEnPc" : "main.modelosCambioOtro";
      const nuevo = mensaje(x) === t(aviso) ? await canal.estado().catch(() => null) : null;
      if (!vivo.current) return;
      if (nuevo) {
        setOrq(nuevo);
        setReglas(null);
        setReglasEstado({ guardando: false, ok: false, error: null });
        setChoque(aviso);
      } else setReglasEstado({ guardando: false, ok: false, error: mensaje(x) });
    }
  };

  const abrirAgregar = () => {
    if (ag) return setAg(null);
    void detectar(URL_OLLAMA);
  };
  const enviarUrl = (ev: FormEvent) => {
    ev.preventDefault();
    if (ag && urlOllama(ag.url)) void detectar(ag.url);
  };
  const bajarModelo = async (nombre: string) => {
    setErrBajar(null);
    setListo(null);
    try {
      const x = await fuentePaneles.bajarModelo(URL_OLLAMA, nombre);
      if (!vivo.current) return;
      setBajando((a) => ({ ...a, [x.modelo]: x }));
      return true;
    } catch (x) {
      if (vivo.current) setErrBajar(mensaje(x));
    }
  };
  const empezarBajada = async (ev: FormEvent) => {
    ev.preventDefault();
    const nombre = bajar.trim();
    if (!nombreModeloValido(nombre)) return;
    if (await bajarModelo(nombre)) setBajar("");
  };
  const urlValida = ag ? urlOllama(ag.url) !== null : true;
  const instalados = ag && typeof ag.sondeo === "object" && ag.sondeo && ag.sondeo.ok ? ag.sondeo.modelos : null;
  const motivoNo = ag && typeof ag.sondeo === "object" && ag.sondeo && !ag.sondeo.ok ? ag.sondeo.motivo : null;

  // Se repite en cada categoría desde la que se puede guardar (sólo se ve la abierta): así el rechazo nunca queda escondido.
  const avisoChoque = choque ? (
    <div className="pn-error" role="alert" ref={aLaVista}>
      {t(choque)}
    </div>
  ) : null;

  if (e.error)
    return (
      <Cat id="modelos">
        <section className="pn-sec" data-modelos>
          <div className="pn-error" role="alert">
            {textoMain(e.error)}
          </div>
        </section>
      </Cat>
    );

  const guardadoVisible = (ok || reglasEstado.ok) && !hayCambio && !cambioReglas && !error && !reglasEstado.error && !choque;

  return (
    <div className="aj-sin-caja" ref={sec} data-modelos>
      <Cat id="modelos">
        <div className="orq">
          {sinConexion ? (
            <div className="pn-error" role="alert">
              {t("error.sinConexion")}
            </div>
          ) : null}
          {avisoChoque}
          {guardadoVisible ? (
            <div className="pn-guardado" role="status">
              <Check size={15} aria-hidden />
              <span>{t("ajustes.guardadoOk")}</span>
            </div>
          ) : null}
          <EquipoDibujo
            b={b}
            cambiar={cambiar}
            ef={ef}
            esperando={efectivo === "pendiente"}
            sinCambios={!hayCambio}
            soloGemini={soloGemini}
            modelos={modelos}
            modelosWorker={modelosWorker}
            agy={e.agy ?? true}
            grok={e.grok?.listo === true}
            detectada={orq?.detectada ?? null}
            curva={curva}
            perfilGuardado={perfilDe(e.config)}
            soloPc={soloPc}
            abrirInicial={VARIANTE === "mdl-lider" ? "chat" : VARIANTE === "mdl-auto-elegir" || VARIANTE === "mdl-pago-cel" ? { tipo: "diseno" } : /^mdl-comparar-(hoja|varios|tabla|sindato)$/.test(VARIANTE) ? { tipo: "codigo-acotado" } : null}
          />

          <AjustesAyudantes b={b} cambiar={cambiar} />

          <div className="orq-plegables">
            <Plegable titulo={t("orq.reglas")} resumen={prendidas === 1 ? t("orq.unaPrendida") : t("orq.prendidas", { n: prendidas })} abiertoInicial={VARIANTE === "mdl-auto-reglas"}>
              <ReglasLider reglas={reglasVista} cambiar={(r) => { setReglas(r); setReglasEstado({ guardando: false, ok: false, error: null }); }} avances={b.avancesVivo} alAvances={(v) => cambiar(ponerAvancesVivo(b, v))} />
              {reglasEstado.error && !orq ? <p className="pn-error" role="alert">{textoMain(reglasEstado.error)}</p> : null}
            </Plegable>

            <Plegable titulo={t("orq.probar")}>
              <ProbarReparto b={b} hoy={hoy} />
            </Plegable>

            <Plegable titulo={t("orq.avanzado")} abiertoInicial={/^mdl-(wk|compactar|grok|efectivo)/.test(VARIANTE)}>
              <section className="pn-sec pn-edita">
                <div className="mdl-cab">
                  <span className="mdl-cab-t">{t("ajustes.mdlComo")}</span>
                  <Info lado="abajo">{t("ajustes.mdlIntro")}</Info>
                  {!e.existe ? (
                    <Tooltip lado="abajo" texto={t("ajustes.mdlSinArchivo")}>
                      <Pastilla icono={FileClock} className="mdl-cab-p" tabIndex={0}>
                        {t("ajustes.mdlSinArchivoCorto")}
                      </Pastilla>
                    </Tooltip>
                  ) : null}
                </div>

                <Dato cerrado={soloPc} nombre="ajustes.mdlAutomatico" que="ajustes.mdlAutomaticoQue">
                  <Interruptor activo={auto} alCambiar={(v) => cambiar(ponerAutomatico(b, v))} aria-label={t("ajustes.mdlAutomatico")} />
                </Dato>
                {auto && hayCambio ? <Fijo k="ajustes.mdlHoyAlGuardar" bloque className="pn-nota" /> : null}

                <Dato cerrado={soloPc} nombre="ajustes.mdlTodo" que="ajustes.mdlTodoQue">
                  <div className="pn-sel">
                    <Selector
                      etiqueta={t("ajustes.mdlSelTodo")}
                      opciones={[{ id: "", nombre: t("ajustes.mdlTodoElegir"), desc: "" }, ...opcionesDe(modelos, false)]}
                      valor=""
                      alElegir={(id) => cambiar(todoEn(b, id))}
                      reserva={enOtros("ajustes.mdlTodoElegir")}
                      columnas
                    />
                  </div>
                </Dato>

                {orq?.detectada.hay && (b.orquestacion as { modo?: string }).modo !== undefined ? (
                  <Dato nombre="orq.miForma" que="orq.miFormaQue">
                    <Interruptor activo={orqVista(b).modo === "propia"} alCambiar={(v) => cambiar(ponerModoOrq(b, v ? "propia" : "trama"))} aria-label={t("orq.miForma")} />
                  </Dato>
                ) : null}

            {e.grok && !e.grok.listo ? (
              <p className="pn-nota" data-grok-sin-sesion>
                {t("ajustes.mdlGrokSinSesion")}{" "}
                <button type="button" className="btn2" onClick={() => irA("cupos", "cu.grok")}>
                  {t("ajustes.mdlGrokConectar")}
                </button>
              </p>
            ) : null}
            <ModelosParaWorkers b={b} cambiar={cambiar} planes={planes} soloPc={soloPc} />

            <Dato cerrado={soloPc} nombre="ajustes.mdlOrquestador" que="ajustes.mdlOrquestadorQue">
              <AjustesOrquestador b={b} cambiar={cambiar} modelos={modelos} />
            </Dato>

            <Dato cerrado={soloPc} nombre="ajustes.mdlPresets" que="ajustes.mdlPresetsQue">
              <AjustesPresets />
            </Dato>

            <Dato nombre="ajustes.mdlCompactar" que="ajustes.mdlCompactarQue">
              <AutocompactFilas b={b} cambiar={cambiar} soloPc={soloPc} />
            </Dato>

            <Dato nombre="ajustes.mdlAdvisor" que="ajustes.mdlAdvisorQue">
              <AdvisorFilas b={b} cambiar={cambiar} motivo={e?.advisor?.motivo} />
            </Dato>

            <Dato cerrado={soloPc} nombre="ajustes.mdlMemoria" que="ajustes.mdlMemoriaQue">
              <AjustesMemoria b={b} cambiar={cambiar} />
            </Dato>

            <Dato cerrado={soloPc} nombre="ajustes.mdlPermitirMax" que="ajustes.mdlPermitirMaxQue">
              <Interruptor activo={b.permitir_max} alCambiar={(v) => cambiar(ponerPermitirMax(b, v))} aria-label={t("ajustes.mdlPermitirMax")} />
            </Dato>

            {e.agy ?? true ? (
              <Dato cerrado={soloPc} nombre="ajustes.mdlDestrabar" que="ajustes.mdlDestrabarQue">
                <ul className="pn-disp mdl-destrabar" aria-label={t("ajustes.mdlDestrabar")}>
                  {DESTRABAR_MODELOS.map((m) => {
                    const nombre = nombreGemini(`${m}-low`).replace(/ · low$/, "");
                    return (
                      <li key={m}>
                        <span className="mdl-destrabar-nom">{nombre}</span>
                        <Interruptor activo={destrabarOn(b, m)} alCambiar={(v) => cambiar(ponerDestrabar(b, m, v))} aria-label={t("ajustes.mdlDestrabarDe", { modelo: nombre })} />
                      </li>
                    );
                  })}
                </ul>
                <div className="pn-nota">{t("ajustes.mdlDestrabarCuenta", { veces: e.destrabo?.veces ?? 0, bien: e.destrabo?.bien ?? 0 })}</div>
              </Dato>
            ) : null}
              </section>
            </Plegable>
          </div>
        </div>
      </Cat>

      <Cat id="locales">
        <section className="pn-sec pn-edita">
          {avisoChoque}
          {/* Acá todo instala, baja o apunta a algo en la PC: desde el celular cada bloque se ve apagado, con su cartel. */}
          <Cerrado si={soloPc}>
            <LocalesDetectados b={b} cambiar={cambiar} />
          </Cerrado>

          <Cerrado si={soloPc}>
            <GuiaOllama estado={ollama} entorno={entorno} alMirar={() => void mirarOllama()} />
          </Cerrado>

          {instaladosOl ? (
            <>
              <Cerrado si={soloPc}>
                <SugeridosOllama
                  vramMiB={entorno?.gpu?.vramMiB ?? null}
                  instalados={instaladosOl.map((m) => m.nombre)}
                  bajando={bajando}
                  alBajar={(m) => void bajarModelo(m)}
                  alCancelar={(x) => void fuentePaneles.cancelarBajada(x.url, x.modelo)}
                />
              </Cerrado>
              <Dato cerrado={soloPc} nombre="ajustes.mdlInstalados" que="ajustes.mdlInstaladosQue">
                {instaladosOl.length ? (
                  <ul className="pn-disp mdl-instalados" aria-label={t("ajustes.mdlInstalados")}>
                    {instaladosOl.map((m) => {
                      const ya = locales.some((l) => l.id === `ollama:${m.nombre}`);
                      return (
                        <li key={m.nombre}>
                          <span className="mdl-local-nom">
                            <span className="pn-disp-nom">{m.nombre}</span>
                            <span className="mdl-url">{gb(m.bytes)}</span>
                          </span>
                          {ya ? (
                            <span className="mdl-estado" data-estado="ok">{t("ajustes.mdlEnUso")}</span>
                          ) : (
                            <Boton aria-label={t("ajustes.mdlUsarModelo", { nombre: m.nombre })} data-recien={listo === m.nombre ? "" : undefined} onClick={() => cambiar(agregarLocal(b, URL_OLLAMA, m.nombre))}>
                              <Fijo k="ajustes.mdlUsar" />
                            </Boton>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <div className="pn-nota">{t("ajustes.mdlNingunoInstalado")}</div>
                )}
              </Dato>

              <Dato cerrado={soloPc} nombre="ajustes.mdlBajar" que="ajustes.mdlBajarQue">
                <form className="pn-nuevo" onSubmit={(ev) => void empezarBajada(ev)}>
                  <input
                    className="pn-campo"
                    type="text"
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    value={bajar}
                    placeholder="llama3.2:3b"
                    aria-label={t("ajustes.mdlBajarCampo")}
                    aria-invalid={bajar.trim() !== "" && !nombreModeloValido(bajar)}
                    onChange={(ev) => {
                      setBajar(ev.target.value);
                      setErrBajar(null);
                    }}
                  />
                  <Boton type="submit" disabled={!nombreModeloValido(bajar)}>
                    <Fijo k="ajustes.mdlBajarBtn" />
                  </Boton>
                </form>
                {bajar.trim() !== "" && !nombreModeloValido(bajar) ? <div className="pn-error pn-campo-error">{t("ajustes.mdlBajarNombreMal")}</div> : null}
                {bajandoLista.map((x) => {
                  const pct = porcentaje(x);
                  return (
                    <div key={x.modelo} className="mdl-baja" role="status">
                      <div className="mdl-baja-fila">
                        <span className="mdl-baja-nom">{t("ajustes.mdlBajando", { nombre: x.modelo })}</span>
                        <span className="mdl-estado">{textoBajada(x)}</span>
                        <Boton aria-label={t("ajustes.mdlBajarCancelarModelo", { nombre: x.modelo })} onClick={() => void fuentePaneles.cancelarBajada(x.url, x.modelo)}>
                          <Fijo k="ajustes.mdlBajarCancelar" />
                        </Boton>
                      </div>
                      <div className="mdl-barra" role="progressbar" aria-label={t("ajustes.mdlBajando", { nombre: x.modelo })} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct ?? undefined}>
                        <div className="mdl-barra-r" data-indef={pct === null ? "" : undefined} style={pct === null ? undefined : { transform: `scaleX(${pct / 100})` }} />
                      </div>
                    </div>
                  );
                })}
                {listo && !bajando[listo] && !errBajar ? <div className="pn-nota" role="status">{t("ajustes.mdlBajarListo", { nombre: listo })}</div> : null}
                {errBajar ? <div className="pn-error pn-campo-error" role="alert">{textoMain(errBajar)}</div> : null}
              </Dato>
            </>
          ) : null}

          <Dato cerrado={soloPc} nombre="ajustes.mdlLocalesAgregados" que="ajustes.mdlLocalesQue">
            <ul className="pn-disp mdl-locales" aria-label={t("ajustes.mdlLocales")}>
              {locales.length ? (
                locales.map((l) => {
                  const s = estados[l.url];
                  const responde = typeof s === "object" && s.ok;
                  const texto = s === undefined || s === "comprobando" ? t("ajustes.mdlComprobando") : responde ? t("ajustes.mdlResponde") : t("ajustes.mdlNoResponde");
                  return (
                    <li key={l.id}>
                      <span className="mdl-local-nom">
                        <span className="pn-disp-nom">{l.nombre}</span>
                        <span className="mdl-url">{l.url}</span>
                      </span>
                      <span className="mdl-estado" data-estado={responde ? "ok" : typeof s === "object" ? "no" : "..."} data-tip={typeof s === "object" && !s.ok ? textoMain(s.motivo) : undefined}>
                        {texto}
                      </span>
                      <button type="button" className="pn-quitar" aria-label={t("ajustes.mdlQuitarLocal", { nombre: l.nombre })} data-tip={t("ajustes.mdlQuitarLocal", { nombre: l.nombre })} onClick={() => cambiar(quitarLocal(b, l.id))}>
                        <X size={14} aria-hidden />
                      </button>
                    </li>
                  );
                })
              ) : (
                <li className="pn-falta">
                  <Fijo k="ajustes.mdlNingunLocal" />
                </li>
              )}
            </ul>
            <Boton className="mdl-agregar-btn" aria-expanded={ag !== null} onClick={abrirAgregar}>
              {ag ? null : <Plus size={14} aria-hidden />}
              {ag ? t("ajustes.mdlCerrarAgregar") : t("ajustes.olOtroServidor")}
            </Boton>
          </Dato>

          {ag && !soloPc ? (
            <div className="mdl-panel" role="group" aria-label={t("ajustes.mdlAgregarLocal")}>
              <form className="pn-nuevo" onSubmit={enviarUrl}>
                <input
                  className="pn-campo"
                  type="text"
                  inputMode="url"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={ag.url}
                  aria-label={t("ajustes.mdlUrl")}
                  aria-invalid={!urlValida}
                  onChange={(ev) => setAg({ url: ev.target.value, sondeo: null })}
                />
                <Boton type="submit" disabled={!urlValida || ag.sondeo === "comprobando"}>
                  {ag.sondeo === "comprobando" ? t("ajustes.mdlDetectando") : t("ajustes.mdlDetectar")}
                </Boton>
              </form>
              {!urlValida ? <div className="pn-error pn-campo-error">{t("ajustes.mdlUrlMal")}</div> : null}
              {motivoNo ? <div className="pn-error pn-campo-error" role="alert">{textoMain(motivoNo)}</div> : null}
              {instalados ? (
                instalados.length ? (
                  <ul className="pn-disp mdl-instalados" aria-label={t("ajustes.mdlInstalados")}>
                    {instalados.map((m) => {
                      const ya = locales.some((l) => l.id === `ollama:${m.nombre}`);
                      return (
                        <li key={m.nombre}>
                          <span className="mdl-local-nom">
                            <span className="pn-disp-nom">{m.nombre}</span>
                            <span className="mdl-url">{gb(m.bytes)}</span>
                          </span>
                          <Boton disabled={ya} aria-label={t("ajustes.mdlAgregar", { nombre: m.nombre })} onClick={() => cambiar(agregarLocal(b, ag.url, m.nombre))}>
                            {ya ? t("ajustes.mdlYaAgregado") : <Plus size={14} aria-hidden />}
                            {ya ? null : <Fijo k="ajustes.celAgregar" />}
                          </Boton>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <div className="pn-nota">{t("ajustes.mdlNingunoInstalado")}</div>
                )
              ) : null}
            </div>
          ) : null}
        </section>
      </Cat>

      <AjustesPrecios />

      <AjustesOpencode Dato={Dato} />

      <AjustesDsh Dato={Dato} />

      <AjustesConectores />

      <Cat id="cupos" orden={1}>
        <AjustesCreditos />
        <TarjetaPlanDia enAjustes />
        <CuposTarjetas b={b} uso={uso} plan={plan} />
      </Cat>
      <Cat id="cupos" orden={2}>
        {avisoChoque}
        <Cerrado si={soloPc}>
          <PlanesSuscripcion b={b} cambiar={cambiar} planes={planes} />
        </Cerrado>
        <Cerrado si={soloPc}>
          <AjustesCupos Dato={Dato} b={b} cambiar={cambiar} uso={uso} />
        </Cerrado>
      </Cat>

      <Acciones id="modelos-reglas" sucio={cambioReglas !== null} valido={!sinConexion} guardando={reglasEstado.guardando} ok={reglasEstado.ok} error={sinConexion && cambioReglas !== null ? t("error.sinConexion") : reglasEstado.error} alGuardar={guardarReglas} alCancelar={() => { setReglas(null); setReglasEstado({ guardando: false, ok: false, error: null }); }} />
      <Acciones id="modelos" sucio={hayCambio} valido={valido && !sinConexion} guardando={guardando} ok={ok} error={sinConexion && hayCambio ? t("error.sinConexion") : error} alGuardar={guardar} alCancelar={() => cambiar(borradorDe(e))} />
    </div>
  );
}
