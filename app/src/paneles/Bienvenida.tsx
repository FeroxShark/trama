// La bienvenida: la pantalla del primer arranque (y "Bienvenida" en Ajustes > General, que la vuelve a abrir). Un paso por vez, corto,
// con "Más tarde" en los que guardan algo: idioma, proveedores, modelos automáticos, modelos que no se usan, esfuerzo max,
// compactación y celular. Guarda por los mismos caminos que Ajustes (`fuentePaneles.guardarModelos|guardarAjustes|guardarRemoto`, la
// validación de `valida-ajustes`), nunca por uno propio. La marca de "ya vista" va en preferencias.json al cerrarla, de cualquier modo.
// Es un modal: atrapa el foco, Esc lo cierra (`useFoco`). Los componentes son los de `src/ui`; la lógica pura, `bienvenida-pasos.ts`.
import { Fragment, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { carcasa } from "../carcasa";
import { fuente, type CuentaEstado, type EstadoCuentas } from "../datos/fuente";
import { fuentePaneles, type Ajustes, type ConfigModelos, type EstadoModelos, type EstadoRemoto } from "../datos/paneles";
import { useFoco } from "../foco";
import { cambiarIdioma, esIdioma, IDIOMAS, idioma, locale, t, textoMain, type Clave, type ClaveSola } from "../i18n";
import { useIdioma } from "../i18n/react";
import { MODO } from "../modo";
import { esVentana, mensaje } from "../puente";
import { Boton, Chip, FilaAjuste, Interruptor, Tarjeta } from "../ui/componentes";
import { IcCerrar, IcLocal, IcOk, ICONO } from "../ui/iconos";
import { LogoCaja } from "../ui/logos";
import type { ResultadoDeteccion } from "../../electron/locales-deteccion";
import { cuentasDe, AgregarCuenta, CuentaFila, useCuentas } from "./CuentasVarias";
import { UmbralCompactar } from "./UmbralCompactar";
import { CuerpoMaquinas, useMaquinas } from "./Maquinas";
import { ClaveArtificialAnalysis } from "./AjustesWorkersAA";
import { ComoInstalar } from "./ComoInstalar";
import {
  automaticoPrendido,
  COMPACTACION_SUGERIDA,
  estadoLocales,
  excluirCon,
  FAMILIAS,
  familiasMarcadas,
  pasosVisibles,
  type ClavePendiente,
  type Familia,
  type Paso,
  type SituacionLocales,
} from "./bienvenida-pasos";
import "./bienvenida-logica.css";
import "./bienvenida-vidrio.css";

/** Sólo la ventana de la PC abre la bienvenida sola: el celular y el navegador la ven si la piden desde Ajustes. */
const enVentana = esVentana();

let abierta = MODO.captura === "bienvenida";
const oyentes = new Set<() => void>();
const poner = (v: boolean) => {
  abierta = v;
  oyentes.forEach((o) => o());
};
const suscribir = (f: () => void) => (oyentes.add(f), () => void oyentes.delete(f));

export const abrirBienvenida = () => poner(true);
/** Cerrarla, de cualquier modo (✕, Esc, Terminar), la deja como vista: no vuelve sola. */
const cerrar = () => {
  poner(false);
  void fuente.guardarBienvenida(true);
};

export function Bienvenida() {
  const va = useSyncExternalStore(suscribir, () => abierta);
  useEffect(() => {
    if (!enVentana) return;
    void fuente.bienvenidaPendiente().then((si) => si && poner(true));
  }, []);
  return va ? <Dialogo /> : null;
}

/** Lo que ya hay guardado y se pide una vez al abrir; `null`: esa fuente no contestó (el paso lo dice y se puede seguir). */
type Datos = { modelos: EstadoModelos | null; ajustes: Ajustes | null; remoto: EstadoRemoto | null; cuentas: EstadoCuentas | null };

/** Una fuente lenta (el motor reconectando) no deja la bienvenida sin abrir: a los 4 s se sigue sin ella. */
const conTope = <T,>(p: Promise<T>, ms = 4000): Promise<T | null> =>
  Promise.race([p.catch(() => null), new Promise<null>((ok) => setTimeout(() => ok(null), ms))]);

type Nav = { atras: (() => void) | null; sig: () => void; primera: boolean; ultima: boolean };
type Ctx = {
  d: Datos;
  nav: Nav;
  /** Guarda esos campos de modelos.json (lo demás del archivo no se toca) y deja el estado al día. */
  guardarModelos: (parche: Partial<ConfigModelos>) => Promise<void>;
  guardarRed: (n: number) => Promise<void>;
  guardarRemoto: (activo: boolean) => Promise<void>;
  refrescarCuentas: () => void;
};

const TITULOS: Record<Paso, ClaveSola> = {
  idioma: "bv.idiomaT",
  proveedores: "bv.provT",
  automatico: "bv.autoT",
  excluir: "bv.exclT",
  max: "bv.maxT",
  compactacion: "bv.compT",
  maquinas: "bv.maquinasT",
  celular: "bv.celT",
};

function Dialogo() {
  useIdioma();
  const caja = useRef<HTMLDivElement>(null);
  useFoco(caja, { alCerrar: cerrar });
  const [d, setD] = useState<Datos | null>(null);
  const [i, setI] = useState(0);

  useEffect(() => {
    let vivo = true;
    void Promise.all([
      conTope(fuentePaneles.modelos()),
      conTope(fuentePaneles.ajustes()),
      conTope(fuentePaneles.remoto()),
      conTope(fuente.cuentas()),
    ]).then(([modelos, ajustes, remoto, cuentas]) => {
      if (!vivo) return;
      setD({ modelos, ajustes, remoto, cuentas });
      const ya = pasosVisibles(remoto?.editable === true).indexOf(MODO.captura === "bienvenida" ? (MODO.variante?.replace(/-.*/, "") as Paso) : "idioma");
      if (ya > 0) setI(ya);
    });
    return () => void (vivo = false);
  }, []);

  if (!d) return null;
  const pasos = pasosVisibles(d.remoto?.editable === true);
  const paso = pasos[Math.min(i, pasos.length - 1)];
  const n = pasos.indexOf(paso);
  const mod = (f: (d: Datos) => Datos) => setD((x) => (x ? f(x) : x));

  const ctx: Ctx = {
    d,
    nav: { atras: n > 0 ? () => setI(n - 1) : null, sig: () => (n + 1 < pasos.length ? setI(n + 1) : cerrar()), primera: n === 0, ultima: n === pasos.length - 1 },
    async guardarModelos(parche) {
      if (!d.modelos) throw new Error(t("bv.noCarga"));
      const e = await fuentePaneles.guardarModelos({ ...d.modelos.config, ...parche });
      mod((x) => ({ ...x, modelos: e }));
    },
    async guardarRed(red) {
      const a = await fuentePaneles.guardarAjustes({ red_seguridad: red });
      // Lo que Ajustes va a mostrar es lo que quedó en el archivo: si no es lo elegido, que se vea acá y no después.
      if (a.red_seguridad !== red) throw new Error(t("bv.compNoQuedo", { n: red.toLocaleString(locale()) }));
      mod((x) => ({ ...x, ajustes: a }));
    },
    async guardarRemoto(activo) {
      if (d.remoto?.editable !== true) throw new Error(t("bv.noCarga"));
      const r = await fuentePaneles.guardarRemoto({ activo, puerto: d.remoto.puerto, dispositivos: d.remoto.dispositivos });
      mod((x) => ({ ...x, remoto: r }));
    },
    refrescarCuentas() {
      void conTope(fuente.cuentas()).then((cuentas) => cuentas && mod((x) => ({ ...x, cuentas })));
    },
  };

  return createPortal(
    <div className="at" onClick={(e) => e.target === e.currentTarget && cerrar()}>
      <div ref={caja} className="at-caja bv-caja" role="dialog" aria-modal="true" aria-labelledby="bv-titulo" tabIndex={-1}>
        <header className="bv-cab">
          <div className="bv-cab-t">
            <span className="bv-marca">{t("bv.titulo")}</span>
            <span className="bv-n">{t("bv.paso", { n: n + 1, total: pasos.length })}</span>
          </div>
          <button type="button" className="bv-x" aria-label={t("bv.cerrar")} onClick={cerrar}>
            <IcCerrar {...ICONO} />
          </button>
        </header>
        <ol className="bv-prog" aria-hidden="true">
          {pasos.map((p, k) => (
            <li key={p} data-estado={k < n ? "hecho" : k === n ? "actual" : undefined} />
          ))}
        </ol>
        <div className="bv-cuerpo" key={paso}>
          {paso === "idioma" ? <PasoIdioma ctx={ctx} /> : null}
          {paso === "proveedores" ? <PasoProveedores ctx={ctx} /> : null}
          {paso === "automatico" ? <PasoAutomatico ctx={ctx} /> : null}
          {paso === "excluir" ? <PasoExcluir ctx={ctx} /> : null}
          {paso === "max" ? <PasoMax ctx={ctx} /> : null}
          {paso === "compactacion" ? <PasoCompactacion ctx={ctx} /> : null}
          {paso === "maquinas" ? <PasoMaquinas ctx={ctx} /> : null}
          {paso === "celular" ? <PasoCelular ctx={ctx} /> : null}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** El título y la explicación de un paso, y su contenido. */
function Hoja({ paso, children }: { paso: Paso; children: ReactNode }) {
  const d: Record<Paso, ClaveSola> = {
    idioma: "bv.idiomaD",
    proveedores: "bv.provD",
    automatico: "bv.autoD",
    excluir: "bv.exclD",
    max: "bv.maxD",
    compactacion: "bv.compD",
    maquinas: "bv.maquinasD",
    celular: "bv.celD",
  };
  return (
    <section className="bv-hoja">
      <h2 id="bv-titulo" className="bv-h">
        {t(TITULOS[paso])}
      </h2>
      <p className="bv-p">{t(d[paso])}</p>
      {children}
    </section>
  );
}

/** Guardar un paso: ocupado, el error en una línea, y al salir bien pasa al siguiente. */
function useCorrer(nav: Nav) {
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const vivo = useRef(true);
  useEffect(() => {
    vivo.current = true;
    return () => void (vivo.current = false);
  }, []);
  /** `f` puede devolver `false` para quedarse en el paso (sin error): ya mostró por su cuenta qué pasó. */
  const correr = async (f: () => Promise<void | boolean>) => {
    setOcupado(true);
    setError(null);
    try {
      if ((await f()) === false) {
        if (vivo.current) setOcupado(false);
        return;
      }
    } catch (e) {
      if (vivo.current) {
        setError(textoMain(mensaje(e)));
        setOcupado(false);
      }
      return;
    }
    if (vivo.current) setOcupado(false);
    nav.sig();
  };
  return { ocupado, error, correr };
}

/** El pie de un paso: Atrás a la izquierda; a la derecha Más tarde (si el paso guarda algo) y el botón principal. */
function Pie({ nav, guarda, alPrimario, ocupado = false, error = null, deshabilitado = false }: {
  nav: Nav;
  guarda: boolean;
  alPrimario: () => void;
  ocupado?: boolean;
  error?: string | null;
  deshabilitado?: boolean;
}) {
  const texto = ocupado ? t("bv.guardando") : guarda ? t(nav.ultima ? "bv.guardarFin" : "bv.guardarSeguir") : t(nav.ultima ? "bv.fin" : "bv.continuar");
  return (
    <>
      {error ? (
        <div className="bv-error" role="alert">
          {error}
        </div>
      ) : null}
      <footer className="bv-pie">
        {nav.atras ? (
          <Boton onClick={nav.atras} disabled={ocupado}>
            {t("bv.atras")}
          </Boton>
        ) : (
          <span />
        )}
        <div className="bv-pie-der">
          {guarda ? (
            <Boton onClick={nav.sig} disabled={ocupado}>
              {t("bv.mas_tarde")}
            </Boton>
          ) : null}
          <Boton primario onClick={alPrimario} disabled={ocupado || deshabilitado}>
            {texto}
          </Boton>
        </div>
      </footer>
      {nav.primera || nav.ultima ? <p className="bv-nota">{t("bv.reabrir")}</p> : null}
    </>
  );
}

// --- idioma ---------------------------------------------------------------------------------------------------------------

const NOMBRE_IDIOMA: Record<string, string> = { en: "English", es: "Español" };

function PasoIdioma({ ctx }: { ctx: Ctx }) {
  useIdioma();
  const actual = idioma();
  // Cambia en el momento y se guarda como en Ajustes (preferencias.json).
  const elegir = (id: string) => {
    if (!esIdioma(id) || id === actual) return;
    cambiarIdioma(id);
    void fuente.guardarIdioma(id);
  };
  return (
    <Hoja paso="idioma">
      <div className="bv-ops" role="radiogroup" aria-labelledby="bv-titulo">
        {IDIOMAS.map((id) => (
          <button key={id} type="button" role="radio" aria-checked={id === actual} className="bv-op" lang={id} onClick={() => elegir(id)}>
            {NOMBRE_IDIOMA[id]}
          </button>
        ))}
      </div>
      <Pie nav={ctx.nav} guarda={false} alPrimario={ctx.nav.sig} />
    </Hoja>
  );
}

// --- proveedores ----------------------------------------------------------------------------------------------------------

/** Lo que se dice de una cuenta de la máquina; sin respuesta no se afirma nada. */
function estadoCuenta(c: CuentaEstado | null | undefined): { chip: ClaveSola; tono?: "ok"; cuenta: string | null; conectable: boolean } {
  if (!c) return { chip: "bv.provSinDato", cuenta: null, conectable: false };
  if (c.vencida) return { chip: "cu.vencida", cuenta: c.cuenta, conectable: true };
  if (c.logueado) return { chip: "bv.provConectado", tono: "ok", cuenta: c.cuenta, conectable: false };
  if (!c.instalado) return { chip: "bv.provNoInstalado", cuenta: null, conectable: false };
  return { chip: "bv.provSinConectar", cuenta: null, conectable: true };
}

/** El chip de cada situación de los modelos locales, y la línea de detalle con sus números (ver `estadoLocales`). */
const CHIP_LOCALES: Record<SituacionLocales, ClaveSola> = {
  andando: "bv.locAndando",
  apagado: "bv.locApagado",
  instalado: "bv.locInstalado",
  ninguno: "bv.provNoInstalado",
  sinDato: "bv.provSinDato",
};

function detalleLocales(s: ReturnType<typeof estadoLocales>): string | undefined {
  if (s.estado === "andando") return t("bv.locAndandoD", { n: s.andando, m: s.apagados });
  if (s.estado === "apagado") return t("bv.locApagadoD", { n: s.apagados });
  if (s.estado === "instalado") return t("bv.locInstaladoD", { lista: s.arneses.join(", ") });
  if (s.estado === "ninguno") return t("bv.locNingunoD");
  return undefined;
}

export function PasoProveedores({ ctx }: { ctx: Ctx }) {
  useIdioma();
  const { cuentas } = ctx.d;
  const puente = carcasa();
  const [local, setLocal] = useState<{ r: ResultadoDeteccion | null } | null>(null);
  const { refrescarCuentas } = ctx;
  const { lista, mirar: mirarCuentas } = useCuentas();
  useEffect(() => {
    let vivo = true;
    // Lo que hay en esta máquina (units, puertos, GGUF, arneses): sólo se lee, pero puede tardar más que lo demás.
    void conTope(fuente.detectarLocales(), 8000).then((r) => vivo && setLocal({ r }));
    return () => void (vivo = false);
  }, []);
  const sit = local ? estadoLocales(local.r) : null;
  // Al volver a la ventana (se cerró la consola donde se inició sesión) se mira de nuevo, sin reloj.
  useEffect(() => {
    window.addEventListener("focus", refrescarCuentas);
    return () => window.removeEventListener("focus", refrescarCuentas);
  }, [refrescarCuentas]);

  const filas = [
    { id: "claude" as const, nombre: "bv.provClaude" as const, e: estadoCuenta(cuentas?.claude), conectar: "claude" as const, conectada: cuentas?.claude?.logueado === true },
    { id: "google" as const, nombre: "bv.provGoogle" as const, e: estadoCuenta(cuentas?.agy), conectar: "gemini" as const, conectada: cuentas?.agy?.logueado === true },
  ];
  const chatgpt = estadoCuenta(cuentas?.codex);
  const grok = cuentas?.grok ? estadoCuenta(cuentas.grok) : null;
  // Las cuentas agregadas (no la de siempre): se listan aparte, con sus acciones.
  const extras = lista ? (["claude", "google"] as const).map((p) => ({ p, cs: cuentasDe(lista, p).filter((c) => !c.defecto) })).filter((x) => x.cs.length > 0) : [];
  const sinConectar = filas.some((f) => f.e.conectable);

  return (
    <Hoja paso="proveedores">
      <Tarjeta>
        {filas.map((f) => (
          <Fragment key={f.id}>
            <FilaAjuste icono={<LogoCaja id={f.id} />} titulo={t(f.nombre)} detalle={f.e.chip === "bv.provNoInstalado" ? <ComoInstalar id={f.id} /> : f.e.cuenta ? t("bv.provConectadoComo", { cuenta: f.e.cuenta }) : undefined}>
              {f.e.conectable && puente ? (
                <Boton onClick={() => void puente.conectar(f.conectar)}>{t("bv.provConectar")}</Boton>
              ) : (
                <Chip tono={f.e.tono}>{t(f.e.chip)}</Chip>
              )}
            </FilaAjuste>
            {/* Con la cuenta de siempre conectada se ofrece sumar otra, igual que en Ajustes > Cuentas (mismo `AgregarCuenta`). */}
            {lista && f.conectada ? (
              <div className="bv-otra">
                <AgregarCuenta proveedor={f.id} alCambiar={mirarCuentas} />
              </div>
            ) : null}
          </Fragment>
        ))}
        <FilaAjuste
          icono={<LogoCaja id="chatgpt" />}
          titulo={t("bv.provChatgpt")}
          detalle={chatgpt.chip === "bv.provNoInstalado" ? <ComoInstalar id="chatgpt" /> : chatgpt.conectable ? t("cu.comoCodex") : undefined}
        >
          <Chip tono={chatgpt.tono}>{t(chatgpt.chip)}</Chip>
        </FilaAjuste>
        {grok ? (
          <FilaAjuste icono={<LogoCaja id="grok" />} titulo={t("bv.provGrok")} detalle={grok.chip === "bv.provNoInstalado" ? <ComoInstalar id="grok" /> : grok.conectable ? t("bv.provGrokComo") : undefined}>
            <Chip tono={grok.tono}>{t(grok.chip)}</Chip>
          </FilaAjuste>
        ) : null}
        <FilaAjuste icono={<IcLocal {...ICONO} />} titulo={t("bv.provLocal")} detalle={sit ? detalleLocales(sit) : undefined}>
          {sit ? <Chip tono={sit.estado === "andando" ? "ok" : undefined}>{t(CHIP_LOCALES[sit.estado])}</Chip> : null}
        </FilaAjuste>
      </Tarjeta>
      {extras.length > 0 ? (
        <Tarjeta titulo={t("bv.otrasCuentas")}>
          <div className="bv-cuentas">
            {extras.map(({ p, cs }) => (
              <div key={p} className="bv-cuentas-p" data-proveedor={p}>
                <div className="bv-cuentas-n">
                  <LogoCaja id={p} />
                  <span>{t(p === "claude" ? "bv.provClaude" : "bv.provGoogle")}</span>
                </div>
                {cs.map((c) => (
                  <CuentaFila key={c.id} perfil={c} alCambiar={mirarCuentas} />
                ))}
              </div>
            ))}
          </div>
        </Tarjeta>
      ) : null}
      {sinConectar && !puente ? <p className="bv-nota">{t("bv.provAyuda")}</p> : null}
      <Pie nav={ctx.nav} guarda={false} alPrimario={ctx.nav.sig} />
    </Hoja>
  );
}

// --- modelos --------------------------------------------------------------------------------------------------------------

/** Lo que impide guardar en modelos.json desde acá: no se pudo leer, o el archivo está roto (no se escribe encima). */
function falloModelos(m: EstadoModelos | null): string | null {
  if (!m) return t("bv.noCarga");
  return m.error ? t("bv.archivoRoto") : null;
}

function PasoAutomatico({ ctx }: { ctx: Ctx }) {
  useIdioma();
  const m = ctx.d.modelos;
  const [on, setOn] = useState(automaticoPrendido(m?.config.reparto));
  const { ocupado, error, correr } = useCorrer(ctx.nav);
  const fallo = falloModelos(m);
  const clavePendiente = useRef<(() => Promise<ClavePendiente>) | null>(null);
  return (
    <Hoja paso="automatico">
      <Tarjeta>
        <FilaAjuste titulo={<span id="bv-auto">{t("bv.autoFila")}</span>} detalle={t("bv.autoFilaD")}>
          <Interruptor activo={on} alCambiar={setOn} aria-labelledby="bv-auto" disabled={!!fallo} />
        </FilaAjuste>
      </Tarjeta>
      <Tarjeta>
        <ClaveArtificialAnalysis bienvenida medida={false} alActualizar={() => undefined} guardarPendiente={clavePendiente} />
      </Tarjeta>
      <Pie nav={ctx.nav} guarda alPrimario={() =>
          void correr(async () => {
            // Una key escrita y sin guardar se guarda y prueba ahora; si está mal se queda en el paso con el aviso (y «Guardar y seguir» otra vez sigue igual).
            if ((await clavePendiente.current?.()) === "quedarse") return false;
            await ctx.guardarModelos({ reparto: on ? "auto" : "fijo" });
          })
        } ocupado={ocupado} error={error ?? fallo} deshabilitado={!!fallo} />
    </Hoja>
  );
}

function PasoExcluir({ ctx }: { ctx: Ctx }) {
  useIdioma();
  const m = ctx.d.modelos;
  const [marcadas, setMarcadas] = useState(() => familiasMarcadas(m?.config.excluir));
  const { ocupado, error, correr } = useCorrer(ctx.nav);
  const fallo = falloModelos(m);
  const alternar = (f: Familia) =>
    setMarcadas((x) => {
      const y = new Set(x);
      if (!y.delete(f)) y.add(f);
      return y;
    });
  return (
    <Hoja paso="excluir">
      <Tarjeta>
        <div role="group" aria-labelledby="bv-titulo">
          {FAMILIAS.map((f) => (
            <button key={f.id} type="button" role="checkbox" aria-checked={marcadas.has(f.id)} className="ui-fila bv-fila" disabled={!!fallo} onClick={() => alternar(f.id)}>
              <span className="bv-cb" aria-hidden="true">
                {marcadas.has(f.id) ? <IcOk size={14} strokeWidth={2.4} /> : null}
              </span>
              <LogoCaja id={f.empresa === "google" ? "google" : "claude"} />
              <span className="ui-fila-txt">
                <span className="ui-fila-t">{f.nombre}</span>
              </span>
              {f.sugerida ? <Chip>{t("bv.exclSugerida")}</Chip> : null}
            </button>
          ))}
        </div>
      </Tarjeta>
      <Pie
        nav={ctx.nav}
        guarda
        alPrimario={() => void correr(() => ctx.guardarModelos({ excluir: excluirCon(m?.config.excluir, marcadas) }))}
        ocupado={ocupado}
        error={error ?? fallo}
        deshabilitado={!!fallo}
      />
    </Hoja>
  );
}

function PasoMax({ ctx }: { ctx: Ctx }) {
  useIdioma();
  const m = ctx.d.modelos;
  const [on, setOn] = useState(m?.config.permitir_max === true);
  const { ocupado, error, correr } = useCorrer(ctx.nav);
  const fallo = falloModelos(m);
  return (
    <Hoja paso="max">
      <Tarjeta>
        <FilaAjuste titulo={<span id="bv-max">{t("bv.maxFila")}</span>} detalle={t("bv.maxFilaD")}>
          <Interruptor activo={on} alCambiar={setOn} aria-labelledby="bv-max" disabled={!!fallo} />
        </FilaAjuste>
      </Tarjeta>
      <Pie nav={ctx.nav} guarda alPrimario={() => void correr(() => ctx.guardarModelos({ permitir_max: on }))} ocupado={ocupado} error={error ?? fallo} deshabilitado={!!fallo} />
    </Hoja>
  );
}

// --- compactación y celular -----------------------------------------------------------------------------------------------

function PasoCompactacion({ ctx }: { ctx: Ctx }) {
  useIdioma();
  const a = ctx.d.ajustes;
  // El mismo campo (y la misma clave guardada, `red_seguridad`) que Ajustes > General.
  const [valor, setValor] = useState<number | null>(a?.red_seguridad ?? COMPACTACION_SUGERIDA);
  const [malo, setMalo] = useState(false);
  const { ocupado, error, correr } = useCorrer(ctx.nav);
  const fallo = a ? null : t("bv.noCarga");
  const guardar = () => {
    if (valor !== null && !malo) void correr(() => ctx.guardarRed(valor));
  };
  return (
    <Hoja paso="compactacion">
      <Tarjeta>
        <FilaAjuste titulo={<label htmlFor="bv-red">{t("bv.compCampo")}</label>} detalle={t("bv.compSugerida")}>
          <UmbralCompactar
            id="bv-red"
            valor={valor}
            disabled={!a}
            alCambiar={(c) => {
              setMalo(c.error !== null);
              if (c.error === null) setValor(c.valor);
            }}
          />
        </FilaAjuste>
      </Tarjeta>
      <Pie nav={ctx.nav} guarda alPrimario={guardar} ocupado={ocupado} error={error ?? fallo} deshabilitado={!a || valor === null || malo} />
    </Hoja>
  );
}

/** Las otras máquinas de la tailnet: el mismo formulario que en Ajustes > Otras máquinas (Maquinas.tsx). */
function PasoMaquinas({ ctx }: { ctx: Ctx }) {
  useIdioma();
  const m = useMaquinas(true);
  const { ocupado, error, correr } = useCorrer(ctx.nav);
  return (
    <Hoja paso="maquinas">
      <CuerpoMaquinas m={m} />
      <Pie nav={ctx.nav} guarda alPrimario={() => void correr(() => m.guardar())} ocupado={ocupado || m.ocupado} error={error} deshabilitado={!m.form} />
    </Hoja>
  );
}

function PasoCelular({ ctx }: { ctx: Ctx }) {
  useIdioma();
  const r = ctx.d.remoto;
  const [on, setOn] = useState(r?.editable === true && r.activo);
  const { ocupado, error, correr } = useCorrer(ctx.nav);
  return (
    <Hoja paso="celular">
      <Tarjeta>
        <FilaAjuste titulo={<span id="bv-cel">{t("bv.celFila")}</span>} detalle={t("bv.celFilaD")}>
          <Interruptor activo={on} alCambiar={setOn} aria-labelledby="bv-cel" />
        </FilaAjuste>
      </Tarjeta>
      <Pie nav={ctx.nav} guarda alPrimario={() => void correr(() => ctx.guardarRemoto(on))} ocupado={ocupado} error={error} />
    </Hoja>
  );
}

export type { Clave };
