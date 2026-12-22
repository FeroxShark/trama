// «Esperan sudo»: los pedidos de todos los líderes y los comandos con sudo del tablero, juntos, para resolverlos de corrido en la PC o en el
// celular. Se decide de a uno, con el comando entero a la vista (no hay «aprobar todo»), y lo aprobado corre en orden con la contraseña
// escrita una vez (sudo-tanda.ts). Para aprobar cualquiera hay que decir «Ya lo leí», que vale para ese comando en esa máquina; y cuando algo
// movió las filas, «Aprobar» espera un instante, que un clic que ya iba en camino no apruebe otro.
// Seguridad: la contraseña vive sólo en el campo (no controlado), que no se edita con la cola andando, y se vacía al mandar el último, a los
// `OLVIDO_MS`, al cerrar o si no sirvió. Nunca pasa a un estado, al disco ni a la consola.
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check, ClipboardList, Clock, Copy, Eye, EyeOff, Folder, Hourglass, Monitor, RotateCw, ShieldAlert, TriangleAlert, X } from "lucide-react";
import { CARPETA_SUDO, escaparDireccion, porQueNoCorre } from "../../electron/sudo-comando";
import { esTactil } from "../angosto";
import { Reloj } from "../barra/piezas";
import { copiarConAviso } from "../copiar";
import { useFoco } from "../foco";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { MODO } from "../modo";
import { Girando } from "../ui/Girando";
import { ArchivosSudo, ComandoSudo, useArchivosSudo } from "./ComandoSudo";
import { alAbrirColaSudo, useEsperaSudo, type Espera } from "./sudo-espera-vivo";
import { decirErrorSudo, DestrabarSudo, puenteSudo, QuienPide } from "./TarjetaSudo";
import { enPausa, hayQueReleer, leidoDe, llaveLeido, nombreMaquina, PAUSA_MS, pausaDe, restanteSudo, type EsperaTablero, type ErrorSudo, type Leido, type Pausa, type PedidoSudoVista } from "./sudo-logica";
import { crearTanda, type PasoTanda } from "./sudo-tanda";
import "./seguir-dialogo.css";
import "./tarjeta-sudo.css";
import "./cola-sudo.css";

type Fila = { id: string; pedido: PedidoSudoVista } | { id: string; tablero: EsperaTablero };
const filasDe = (e: Espera): Fila[] => [...e.pedidos.map((pedido) => ({ id: pedido.id, pedido })), ...e.tablero.map((x) => ({ id: `t:${x.id}`, tablero: x }))];

/** ¿Se puede correr desde acá? Lo demás se copia o se rechaza, y no necesita la contraseña. */
const seCorre = (f: Fila): boolean => ("pedido" in f ? porQueNoCorre(f.pedido.comando) === null : f.tablero.maquinas.length > 0);

/** `false` un instante después de cada cambio de `firma` (lo que mueve las filas). Se mira también en el clic, no sólo al pintar. */
function useQuieta(firma: string): () => boolean {
  const pausa = useRef<Pausa | null>(null);
  const [, pintar] = useState(0);
  pausa.current = pausaDe(pausa.current, firma, performance.now());
  useEffect(() => {
    const reloj = window.setTimeout(() => pintar((n) => n + 1), PAUSA_MS + 20);
    return () => clearTimeout(reloj);
  }, [firma]);
  return () => !enPausa(pausa.current!, performance.now());
}

/** Vive en la barra: escucha el aviso del riel y la tarjeta del chat. */
export function ColaSudoHost() {
  const [abierta, setAbierta] = useState(MODO.captura === "sudo-cola");
  useEffect(() => alAbrirColaSudo(() => setAbierta(true)), []);
  const cerrar = useCallback(() => setAbierta(false), []);
  return abierta ? <ColaSudo alCerrar={cerrar} /> : null;
}

/** Los pasos de la captura: sin contraseña ni nada que correr. */
const PASOS_MUESTRA: Record<string, [string, PasoTanda][]> = {
  tanda: [["sudo-demo-1", { paso: "corrio", codigo: 0, salida: "" }], ["sudo-demo-2", { paso: "corriendo" }], ["sudo-demo-3", { paso: "cola" }]],
  listo: [["sudo-demo-1", { paso: "corrio", codigo: 0, salida: "" }], ["sudo-demo-2", { paso: "corrio", codigo: 1, salida: "" }], ["sudo-demo-3", { paso: "rechazado" }], ["t:214:0", { paso: "corrio", codigo: 0, salida: "SMART overall-health self-assessment test result: PASSED\n" }], ["t:231:0", { paso: "rechazado" }], ["t:240:0", { paso: "rechazado" }]],
};

function ColaSudo({ alCerrar }: { alCerrar: () => void }) {
  useIdioma();
  const base = useId();
  const raiz = useRef<HTMLDivElement>(null);
  const campo = useRef<HTMLInputElement>(null);
  const { espera, releer } = useEsperaSudo();
  const [pasos, setPasos] = useState<ReadonlyMap<string, PasoTanda>>(() => new Map(PASOS_MUESTRA[MODO.captura ? (MODO.variante ?? "") : ""] ?? []));
  const [mala, setMala] = useState<{ error: ErrorSudo; maquina: string } | null>(null);
  const [vencida, setVencida] = useState(false);
  const [falta, setFalta] = useState(false);
  const [verClave, setVerClave] = useState(false);
  const aLaVista = useRef<Fila[]>([]);

  const [tanda] = useState(() =>
    crearTanda({
      clave: () => campo.current?.value ?? "",
      olvidar: () => {
        if (campo.current) campo.current.value = "";
        setVerClave(false);
      },
      quedan: (libre) => aLaVista.current.some((f) => seCorre(f) && libre(f.id)),
      alCambiar: (p, m, v) => {
        setPasos(p);
        setMala(m);
        setVencida(v);
      },
    }),
  );
  // El campo sale del documento antes de que corra la limpieza de un efecto: se vacía en el momento en que se va.
  const ponerCampo = useCallback((el: HTMLInputElement | null) => {
    if (!el && campo.current) campo.current.value = "";
    campo.current = el;
  }, []);
  useEffect(() => () => tanda.cerrar(), [tanda]);

  // Lo que se resolvió acá sigue a la vista con su resultado, en su lugar, aunque ya no esté en la lista.
  const [filas, setFilas] = useState<Fila[]>(() => (espera ? filasDe(espera) : []));
  useEffect(() => {
    const nuevas = espera ? filasDe(espera) : [];
    setFilas((antes) => {
      const ahora = new Map(nuevas.map((f) => [f.id, f]));
      const quedan = antes.flatMap((f) => (ahora.has(f.id) ? [ahora.get(f.id)!] : pasos.has(f.id) ? [f] : []));
      const estaban = new Set(quedan.map((f) => f.id));
      return [...quedan, ...nuevas.filter((f) => !estaban.has(f.id))];
    });
  }, [espera, pasos]);

  const porDecidir = filas.filter((f) => !pasos.has(f.id) || pasos.get(f.id)!.paso === "fallo").length;
  const corriendo = [...pasos.values()].some((p) => p.paso === "cola" || p.paso === "corriendo");
  const terminada = filas.length > 0 && porDecidir === 0 && !corriendo;
  /** Queda algo que necesite la contraseña. */
  const conClave = corriendo || filas.some((f) => seCorre(f) && (!pasos.has(f.id) || pasos.get(f.id)!.paso === "fallo"));
  useEffect(() => void (aLaVista.current = filas), [filas]);
  useEffect(() => {
    if (!conClave && campo.current?.value) tanda.cerrar();
  }, [conClave, tanda]);
  // La contraseña se olvida por tiempo (sudo-tanda.ts). Con el teléfono bloqueado los relojes se frenan: al volver se mira la hora.
  useEffect(() => {
    document.addEventListener("visibilitychange", tanda.mirar);
    return () => document.removeEventListener("visibilitychange", tanda.mirar);
  }, [tanda]);

  // Lo dice la lista; recién frenado, hasta que se relee, lo que contestó el intento.
  const frenado = espera?.frenado ?? (mala?.error.clave === "tope" || mala?.error.quedan === 0 ? (mala.error.minutos ?? null) : null);
  const trabado = espera?.trabado === true || mala?.error.clave === "trabada";
  const noSePrueba = trabado || frenado !== null;
  // Los minutos que faltan se vuelven a pedir; al llegar a cero, el aviso se va.
  useEffect(() => {
    if (frenado === null) return;
    const reloj = window.setInterval(releer, 30_000);
    return () => clearInterval(reloj);
  }, [frenado, releer]);
  const [habiaFreno, setHabiaFreno] = useState(false);
  useEffect(() => {
    if (espera?.frenado != null) setHabiaFreno(true);
    else if (habiaFreno) {
      setHabiaFreno(false);
      tanda.sinFreno();
    }
  }, [espera, habiaFreno, tanda]);
  // Una contraseña mala no cambia la lista de otro modo: se relee para saber si quedó frenado.
  useEffect(() => {
    if (mala) releer();
  }, [mala, releer]);

  useFoco(raiz, { alCerrar, enfocar: "raiz" });

  const puente = useMemo(() => (MODO.captura ? null : puenteSudo()), []);
  const aprobar = (f: Fila, maquina: string, leido: Leido) => {
    if (!campo.current?.value) {
      setFalta(true);
      campo.current?.focus();
      return;
    }
    setFalta(false);
    tanda.aprobar(f.id, maquina, (clave) =>
      "pedido" in f ? puente!.aprobar(f.pedido.id, f.pedido.comando, clave, leido) : puente!.aprobarTablero!(f.tablero.id, f.tablero.comando, maquina, clave, leido),
    );
  };
  const rechazar = (f: Fila) => void tanda.rechazar(f.id, () => ("pedido" in f ? puente!.rechazar(f.pedido.id) : puente!.rechazarTablero!(f.tablero.id, f.tablero.comando)));

  const copia = espera?.modo === "copiar";
  const hosts = espera?.hosts ?? {};
  const errorClave = trabado
    ? mala?.error.clave === "trabada"
      ? decirErrorSudo(mala.error, mala.maquina)
      : t("sudo.claveTrabadaAca")
    : frenado !== null
      ? t("sudo.claveTope", { min: frenado })
      : mala
        ? decirErrorSudo(mala.error, mala.maquina)
        : vencida
          ? t("sudo.colaClaveVencio")
          : falta
            ? t(corriendo ? "sudo.colaClaveEspera" : "sudo.colaClaveFalta")
            : null;
  // Lo que cambia el lugar de los botones: qué filas hay, en qué anda cada una y los avisos de arriba.
  const firma = JSON.stringify([filas.map((f) => [f.id, pasos.get(f.id)?.paso ?? ""]), errorClave, conClave]);
  const grupos: [string, Fila[]][] = [
    [t("sudo.colaLideres"), filas.filter((f) => "pedido" in f)],
    [t("sudo.colaTablero"), filas.filter((f) => "tablero" in f)],
  ];

  return createPortal(
    <div className="seg-fondo csudo-fondo" data-sudo-cola onMouseDown={(e) => e.target === e.currentTarget && alCerrar()}>
      <div ref={raiz} className="seg csudo" role="dialog" aria-modal="true" aria-labelledby={`${base}-t`} aria-describedby={`${base}-d`} tabIndex={-1}>
        <div className="seg-cab">
          <span className="seg-ico" aria-hidden="true">
            <ShieldAlert size={16} strokeWidth={2.2} />
          </span>
          <div className="seg-txt">
            <h3 id={`${base}-t`} className="seg-t">
              {t(copia ? "sudo.colaCopiar" : "sudo.cola")}
            </h3>
            <p id={`${base}-d`} className="seg-d">
              {t(copia ? "sudo.colaCopiarQue" : "sudo.colaQue")}
            </p>
          </div>
          <button type="button" className="csudo-x" aria-label={t("sudo.colaCerrar")} onClick={alCerrar}>
            <X size={16} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>

        {copia || !filas.some(seCorre) ? null : (
          // Un formulario aparte: Enter en el campo no aprueba nada, que cada comando se aprueba con su botón.
          <form className="csudo-clave" autoComplete="off" onSubmit={(e) => e.preventDefault()} hidden={!conClave}>
            <label htmlFor={`${base}-c`} className="tsudo-et">
              {t("sudo.clave")}
            </label>
            <div className="csudo-campo">
              <input
                ref={ponerCampo}
                id={`${base}-c`}
                className="pozo capsula tsudo-clave"
                type={verClave ? "text" : "password"}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                enterKeyHint="done"
                placeholder={t("sudo.clavePh")}
                disabled={noSePrueba}
                readOnly={corriendo}
                aria-invalid={mala?.error.claveIncorrecta || undefined}
                aria-describedby={`${base}-q`}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && esTactil()) e.currentTarget.blur();
                }}
                onChange={() => {
                  setFalta(false);
                  tanda.escribio();
                }}
              />
              <button type="button" className="csudo-ojo" aria-pressed={verClave} aria-label={t(verClave ? "sudo.claveOcultar" : "sudo.claveVer")} disabled={noSePrueba} onClick={() => setVerClave((v) => !v)}>
                {verClave ? <EyeOff size={16} strokeWidth={2} aria-hidden="true" /> : <Eye size={16} strokeWidth={2} aria-hidden="true" />}
              </button>
            </div>
            <p id={`${base}-q`} className="csudo-nota" data-error={errorClave ? "" : undefined} role={errorClave ? "alert" : undefined}>
              {errorClave ? <TriangleAlert size={14} strokeWidth={2.2} aria-hidden="true" /> : null}
              <span>{errorClave ?? t("sudo.colaClaveQue")}</span>
            </p>
            {trabado ? (
              <DestrabarSudo
                alListo={(queda) => {
                  if (queda?.clave !== "trabada") tanda.sinFreno();
                  releer();
                }}
              />
            ) : null}
          </form>
        )}

        <div className="csudo-lista">
          {filas.length ? (
            grupos.map(([titulo, suyas]) =>
              suyas.length ? (
                <section key={titulo} aria-label={titulo}>
                  {copia ? null : <h4 className="csudo-grupo">{titulo}</h4>}
                  <ul>
                    {suyas.map((f) => (
                      <FilaCola key={f.id} f={f} paso={pasos.get(f.id)} hosts={hosts} firma={firma} frenada={noSePrueba} alAprobar={(m, leido) => aprobar(f, m, leido)} alRechazar={() => rechazar(f)} />
                    ))}
                  </ul>
                </section>
              ) : null,
            )
          ) : (
            <p className="csudo-vacio" role="status">
              {t("sudo.colaVacio")}
            </p>
          )}
        </div>

        {terminada ? (
          <div className="csudo-fin" role="status">
            <Check size={16} strokeWidth={2.2} aria-hidden="true" />
            <span>{t("sudo.colaListo")}</span>
            <button type="button" className="capsula" data-alto="boton" onClick={alCerrar}>
              {t("sudo.colaCerrar")}
            </button>
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}

type PropsFila = { f: Fila; paso: PasoTanda | undefined; hosts: Record<string, string>; firma: string; frenada: boolean; alAprobar: (maquina: string, leido: Leido) => void; alRechazar: () => void };
export function FilaCola({ f, paso, hosts, firma, frenada, alAprobar, alRechazar }: PropsFila) {
  const id = useId();
  const x = "tablero" in f ? f.tablero : null;
  const p = "pedido" in f ? f.pedido : null;
  const comando = (p ?? x)!.comando;
  const [leido, setLeido] = useState<string | null>(null);
  const [elegida, setElegida] = useState("");
  const maquina = p ? p.maquina : x!.maquinas.length === 1 ? x!.maquinas[0]! : elegida;
  const abierta = !paso || paso.paso === "fallo";
  const [guiones, releer] = useArchivosSudo(useMemo(puenteSudo, []), (p ?? x)!.id, comando, maquina, abierta && seCorre(f));
  const corre = seCorre(f) && !(guiones.estado === "no" && guiones.porque === "temporal");
  const archivos = guiones.estado === "listo" ? guiones.archivos : [];
  // Si después de leerlo cambia el comando, la máquina o lo que hay en un guion, hay que leerlo otra vez.
  const llave = llaveLeido(comando, maquina, hosts, archivos);
  const listo = leido === llave && guiones.estado === "listo";
  const cambio = paso?.paso === "fallo" && hayQueReleer(paso.error) ? paso : null;
  useEffect(() => {
    if (!cambio) return;
    setLeido(null);
    releer();
  }, [cambio, releer]);
  // El propio «Ya lo leí» también cuenta: «Aprobar» sale en su lugar, y un doble clic no puede ser las dos cosas.
  const quieta = useQuieta(`${firma} ${listo} ${guiones.estado}`);
  const alClic = (hacer: () => void) => () => {
    if (quieta()) hacer();
  };
  const enEspera = !quieta() || undefined;
  const noCorre = porQueNoCorre(comando);
  const porque = corre ? undefined : (x?.porque ?? (noCorre === "invisibles" ? "invisibles" : "temporal"));
  const vence = p?.vence ?? 0;
  const pintor = useCallback(
    (ahoraS: number) => {
      const r = restanteSudo(vence, ahoraS * 1000);
      return r.vencido ? { texto: t("sudo.vencido"), en: Infinity } : { texto: t("sudo.venceEn", { t: r.texto }), en: r.en };
    },
    [vence],
  );

  return (
    <li className="csudo-fila" data-paso={paso?.paso} data-sudo-fila={f.id}>
      {p ? <QuienPide origen={p.origen} /> : null}
      {p?.motivo ? <p className="csudo-para">{escaparDireccion(p.motivo)}</p> : null}
      {x ? (
        <>
          <p className="csudo-para">{escaparDireccion(x.titulo)}</p>
          <p className="csudo-de">
            <ClipboardList size={13} strokeWidth={2} aria-hidden="true" />
            <span>{[t("sudo.colaItem", { n: x.item }), escaparDireccion(x.proyecto)].filter(Boolean).join(" · ")}</span>
          </p>
          {x.prueba && ![comando, `sudo ${comando}`].includes(x.prueba.replace(/^`(.*)`$/, "$1")) ? (
            <p className="csudo-prueba">
              <b>{t("sudo.colaPrueba")}:</b> {escaparDireccion(x.prueba)}
              {x.cortado ? "…" : null}
            </p>
          ) : null}
          {x.cortado ? <p className="csudo-porque">{t("sudo.colaCortado")}</p> : null}
        </>
      ) : null}

      {/* Entero siempre, sin recortar ni scroll propio: hay que pasar por él para llegar a los botones. */}
      <ComandoSudo comando={comando} />
      {abierta && corre ? <ArchivosSudo vista={guiones} maquina={maquina} /> : null}

      <div className="csudo-pie">
        <div className="csudo-meta">
          {maquina && (p || x!.maquinas.length === 1) ? (
            <span className="tsudo-chip">
              <Monitor size={13} strokeWidth={2} aria-hidden="true" />
              <span>{t("sudo.maquina", { maquina: nombreMaquina(maquina, hosts) })}</span>
            </span>
          ) : null}
          {x && x.maquinas.length > 1 ? (
            <select id={id} className="pn-campo csudo-donde" aria-label={t("sudo.colaDonde")} value={elegida} disabled={!abierta} onChange={(e) => setElegida(e.target.value)}>
              <option value="">{t("sudo.colaElegi")}</option>
              {x.maquinas.map((m) => (
                <option key={m} value={m}>
                  {nombreMaquina(m, hosts)}
                </option>
              ))}
            </select>
          ) : null}
          {corre ? (
            <span className="tsudo-chip">
              <Folder size={13} strokeWidth={2} aria-hidden="true" />
              <span>{t("sudo.carpeta", { carpeta: CARPETA_SUDO })}</span>
            </span>
          ) : null}
          {p && abierta ? (
            <span className="tsudo-tiempo">
              <Clock size={13} strokeWidth={2} aria-hidden="true" />
              <Reloj pintor={pintor} />
            </span>
          ) : null}
          {porque && porque !== "windows" && abierta ? <span className="csudo-porque">{t(`sudo.colaPorque.${porque}`)}</span> : null}
        </div>
        {!abierta ? (
          <Estado paso={paso!} />
        ) : (
          <div className="tsudo-acciones">
            {porque === "invisibles" ? null : !corre ? (
              <button type="button" className="capsula tsudo-aprobar" data-alto="boton" onClick={() => void copiarConAviso(comando)}>
                <Copy size={15} strokeWidth={2} aria-hidden="true" />
                <span>{t("tablero.copiar")}</span>
              </button>
            ) : listo ? (
              <button type="button" className="capsula tsudo-aprobar" data-alto="boton" disabled={frenada || !maquina} aria-disabled={enEspera} onKeyDown={(e) => e.repeat && e.preventDefault()} onClick={alClic(() => alAprobar(maquina, leidoDe(maquina, hosts, archivos)))}>
                <Check size={15} strokeWidth={2.2} aria-hidden="true" />
                <span>{t("sudo.aprobar")}</span>
              </button>
            ) : guiones.estado === "no" ? (
              <button type="button" className="capsula tsudo-rechazar" data-alto="boton" onClick={releer}>
                <RotateCw size={15} strokeWidth={2} aria-hidden="true" />
                <span>{t("sudo.archivoReintentar")}</span>
              </button>
            ) : (
              <button type="button" className="capsula tsudo-rechazar" data-alto="boton" disabled={!maquina || guiones.estado === "mirando"} aria-disabled={enEspera} onClick={alClic(() => setLeido(llave))}>
                <Eye size={15} strokeWidth={2} aria-hidden="true" />
                <span>{t("sudo.colaLei")}</span>
              </button>
            )}
            {porque === "windows" ? null : (
              <button type="button" className="capsula tsudo-rechazar" data-alto="boton" onClick={alRechazar}>
                <X size={15} strokeWidth={2.2} aria-hidden="true" />
                <span>{t(p ? "sudo.rechazar" : "sudo.colaNoCorrer")}</span>
              </button>
            )}
          </div>
        )}
      </div>
      {paso?.paso === "fallo" ? (
        <p className="tsudo-error csudo-error" role="alert">
          <TriangleAlert size={15} strokeWidth={2.2} aria-hidden="true" />
          <span>{decirErrorSudo(paso.error, maquina)}</span>
        </p>
      ) : null}
      {paso?.paso === "corrio" ? <Salida texto={paso.salida} /> : null}
    </li>
  );
}

/** Cómo va o cómo terminó: siempre con ícono y palabra. */
function Estado({ paso }: { paso: PasoTanda }) {
  const mal = paso.paso === "corrio" && paso.codigo !== 0;
  const [icono, texto]: [ReactNode, string] =
    paso.paso === "cola"
      ? [<Hourglass size={14} strokeWidth={2} aria-hidden="true" />, t("sudo.colaPaso.cola")]
      : paso.paso === "corriendo"
        ? [<Girando size={14} strokeWidth={2.2} />, t("sudo.colaPaso.corriendo")]
        : paso.paso === "rechazado"
          ? [<X size={14} strokeWidth={2.2} aria-hidden="true" />, t("sudo.est.rechazado")]
          : mal
            ? [<TriangleAlert size={14} strokeWidth={2.2} aria-hidden="true" />, t("sudo.est.fallo", { codigo: (paso as { codigo: number }).codigo })]
            : [<Check size={14} strokeWidth={2.2} aria-hidden="true" />, t("sudo.est.ejecutado")];
  return (
    <span className="csudo-estado" data-mal={mal || undefined} role="status">
      {icono}
      {texto}
    </span>
  );
}

function Salida({ texto }: { texto: string }) {
  if (!texto.trim()) return <p className="csudo-nota">{t("sudo.colaSinSalida")}</p>;
  return (
    <details className="csudo-salida">
      <summary>{t("sudo.colaSalida")}</summary>
      <pre>{texto}</pre>
    </details>
  );
}
