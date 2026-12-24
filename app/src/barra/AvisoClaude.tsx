// El aviso de Claude Code nuevo, arriba en el riel (AvisosRiel.tsx): un puntito, "Claude Code
// 2.1.300 available" y un botón Actualizar que actualiza directo. Tocar el resto del renglón abre un globito con instalada → nueva,
// Actualizar (`claude update` en el main, sin shell; el progreso y el resultado acá mismo; si falla se abre solo con el motivo),
// el link al CHANGELOG (navegador) y Dismiss (no avisa más de esa versión). Lo
// chequea el main (electron/actualizacion.ts) al abrir y cada 6 h. Actualizado,
// dice qué falta: trama no se reinicia, los líderes nuevos ya usan la nueva y los
// abiertos siguen con la vieja hasta relanzarse (Reiniciar líderes inactivos).
// El mismo globito sirve para Antigravity CLI y Codex CLI. Si Codex se tiene que actualizar a mano, muestra el comando para copiar.
// Y para una Trama nueva (`cual="trama"`, electron/actualizacion-trama.ts): las notas del release en vez del changelog, "Ahora no" en
// vez de Ocultar, y Actualizar (git + instalador, en el main) deshabilitado y explicado si el checkout tiene cambios sin commitear.
// Actualizar reinicia el motor: con líderes trabajando o workers vivos ofrece "Actualizar cuando terminen" (espera y actualiza solo)
// o "Actualizar ya" (con confirmación que dice qué se corta). El avance (esperando, instalando, instalada) lo lleva el main y
// sobrevive al reinicio del motor; instalada, ofrece reiniciar la ventana con un toque. Desde el celular pide además la contraseña de
// la PC (ClaveTrama.tsx): el motor contesta `falta: "clave"` y no instala nada hasta que llegue bien.
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { ChevronUp, Download } from "lucide-react";
import { Avance, useAhora } from "../ui/Avance";
import { avance, faltaMs } from "../ui/avance-logica";
import { copiarConAviso } from "../copiar";
import { fuente, INSTANTE_CAPTURA, SIN_OCUPAR, type AvisoClaude as Aviso, type EstadoActTrama, type OcupacionTrama } from "../datos/fuente";
import { claveAviso, faseEfectiva, faseVigente, yaEstrenada, type FaseAct as Fase } from "./version-pagina";
import { useFoco } from "../foco";
import { ClaveTrama } from "./ClaveTrama";
import { Actualizando, Desplegar, Esperando, Fallo, Instalada } from "./CabeceraAct";
import { hilosDe } from "./tejido";
import { useTejido } from "./tejido-estado";
import "./marca-tejida.css";
import { t, textoMain } from "../i18n";
import { enOtros, Fijo, Reserva } from "../i18n/Fijo";
import { useIdioma } from "../i18n/react";
import { MODO } from "../modo";
import { soloCierra } from "../toque-afuera";

/** Los textos de cada uno (las claves literales: `t` las comprueba contra el diccionario). */
const K = {
  claude: { disponible: "claude.disponible", titulo: "claude.titulo", nota: "claude.nota", fallo: "claude.fallo", hecho: "claude.hecho", descartar: "claude.descartar" },
  agy: { disponible: "agy.disponible", titulo: "agy.titulo", nota: "agy.nota", fallo: "agy.fallo", hecho: "agy.hecho", descartar: "agy.descartar" },
  codex: { disponible: "codex.disponible", titulo: "codex.titulo", nota: "codex.nota", fallo: "codex.fallo", hecho: "codex.hecho", descartar: "codex.descartar" },
  trama: { disponible: "trama.disponible", titulo: "trama.titulo", nota: "trama.nota", fallo: "trama.fallo", hecho: "trama.hecho", descartar: "trama.descartar" },
} as const;

const ACCIONES = {
  claude: { leer: fuente.avisoClaude, oir: fuente.alCambiarAvisoClaude, descartar: fuente.descartarAvisoClaude, actualizar: fuente.actualizarClaude },
  agy: { leer: fuente.avisoAgy, oir: fuente.alCambiarAvisoAgy, descartar: fuente.descartarAvisoAgy, actualizar: fuente.actualizarAgy },
  codex: { leer: fuente.avisoCodex, oir: fuente.alCambiarAvisoCodex, descartar: fuente.descartarAvisoCodex, actualizar: fuente.actualizarCodex },
  trama: { leer: fuente.avisoTrama, oir: fuente.alCambiarAvisoTrama, descartar: fuente.descartarAvisoTrama },
};

/** El primer renglón de un error, recortado (el entero va en el tooltip). */
const corto = (s: string) => {
  const l = s.trim().split("\n")[0] ?? "";
  return l.length > 160 ? `${l.slice(0, 159)}…` : l;
};

/** Cuánto trabajo hay, en palabras ("2 líderes trabajando, 1 worker vivo"). */
const queHay = (o: OcupacionTrama) =>
  [
    o.lideres > 0 ? t(o.lideres === 1 ? "trama.lider1" : "trama.lideres", { n: o.lideres }) : null,
    o.workers > 0 ? t(o.workers === 1 ? "trama.worker1" : "trama.workers", { n: o.workers }) : null,
    o.otras > 0 ? t("trama.integracion") : null,
  ]
    .filter(Boolean)
    .join(", ");
const hayTrabajo = (o: OcupacionTrama) => o.lideres + o.workers + o.otras > 0;
/** Cada cuánto se mira qué hay ocupado mientras el globito está abierto (ms). */
const MIRAR_MS = 3000;
/** Cada cuánto se le pregunta al motor en qué anda Actualizar mientras diga "instalando" (ms). */
const PREGUNTAR_MS = 30_000;

/** Lo que se ve en una captura `claude-actualizado`: ya actualizado, con dos líderes abiertos. */
const faseInicial = (): Fase => (MODO.captura === "claude-actualizado" ? { tipo: "hecho", version: "2.1.300", abiertos: 2 } : { tipo: "nada" });

/** En las capturas con esto, el globito nace abierto. Lo que en la computadora se cuenta en la cabecera no tiene globito. */
const naceAbierto = (trama: boolean, tejido: boolean) => {
  const c = MODO.captura;
  if (c === "claude-abierto" || c === "claude-actualizado") return true;
  if (!trama) return false;
  if (c === "trama-abierto" || c === "trama-sucio" || c === "trama-clave" || c === "trama-ocupado") return true;
  return !tejido && (c === "trama-esperando" || c === "trama-error" || c?.startsWith("instalando-") === true);
};

/**
 * `tejido` (sólo Trama, en la computadora): la pastilla y su globito sirven para decidir; desde que se pide, lo que pasa se cuenta en la
 * cabecera (CabeceraAct.tsx), sin globitos.
 */
export const AvisoClaude = memo(function AvisoClaude({ cual = "claude", tejido = false }: { cual?: keyof typeof K; tejido?: boolean }) {
  useIdioma();
  const trama = cual === "trama";
  const acciones = ACCIONES[cual];
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const [abierto, setAbierto] = useState(() => naceAbierto(trama, tejido));
  const [faseLocal, setFase] = useState<Fase>(faseInicial);
  // Sólo Trama: en qué anda Actualizar (lo lleva el main), qué cortaría hoy, y si se está confirmando "Actualizar ya".
  const [act, setAct] = useState<EstadoActTrama>({ fase: "nada" });
  const [ocup, setOcup] = useState<OcupacionTrama>(SIN_OCUPAR);
  const [confirmando, setConfirmando] = useState(false);
  // Desde el celular: el motor pide la contraseña de la PC para este pedido (`error`: la que se mandó no servía).
  const [clave, setClave] = useState<{ modo: "ya" | "esperar"; error: string | null } | null>(
    MODO.captura === "trama-clave" ? { modo: "ya", error: MODO.variante === "mal" ? t("main.claveMal") : null } : null,
  );
  // Un error de Actualizar de un CLI no sobrevive a su aviso: si se instaló por otro camino, el renglón se limpia solo.
  const fase = trama ? faseLocal : faseVigente(faseLocal, aviso);
  useEffect(() => {
    if (fase !== faseLocal) setFase(fase);
  }, [fase, faseLocal]);
  const faseEf: Fase = faseEfectiva(trama, fase, act);
  // La ventana ya estrenó la instalada: el «hecho» del main se limpia solo, sin pedir otro reinicio.
  const estrenada = trama && act.fase === "hecho" && yaEstrenada(act.version);
  useEffect(() => {
    if (estrenada) fuente.limpiarTrama();
  }, [estrenada]);
  // Actualizado, el main ya no avisa (null): el globito sigue con lo último hasta cerrarlo.
  const visto = useRef<Aviso | null>(null);
  const enFase = useRef(faseEf.tipo !== "nada");
  enFase.current = faseEf.tipo !== "nada";
  const caja = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let vivo = true;
    void acciones.leer().then((a) => vivo && setAviso(a));
    const soltar = acciones.oir((a) => {
      setAviso(a);
      if (!a && !enFase.current) setAbierto(false);
    });
    return () => {
      vivo = false;
      soltar();
    };
  }, [acciones]);

  // Al enfocar la ventana, al volver la red y al volver a mostrarse se vuelve a preguntar (el motor sólo consulta afuera si hace
  // falta; la instalada se relee siempre, así una actualización hecha desde una terminal saca el aviso).
  useEffect(() => {
    let vivo = true;
    const pedir = () => {
      if (document.visibilityState !== "visible") return;
      void acciones.leer().then((a) => {
        if (!vivo) return;
        setAviso(a);
        if (!a && !enFase.current) setAbierto(false);
      });
    };
    window.addEventListener("focus", pedir);
    window.addEventListener("online", pedir);
    document.addEventListener("visibilitychange", pedir);
    return () => {
      vivo = false;
      window.removeEventListener("focus", pedir);
      window.removeEventListener("online", pedir);
      document.removeEventListener("visibilitychange", pedir);
    };
  }, [acciones]);

  useEffect(() => {
    if (!trama) return;
    let vivo = true;
    void fuente.estadoActTrama().then((e) => vivo && setAct(e));
    const soltar = fuente.alCambiarActTrama((e) => {
      setAct(e);
      setFase({ tipo: "nada" });
      // Que termine la instalación se avisa solo: el globito se abre. Si esta ventana ya es la nueva, no hay nada que pedir.
      if (e.fase === "hecho" && !tejido && !yaEstrenada(e.version)) setAbierto(true);
    });
    return () => {
      vivo = false;
      soltar();
    };
  }, [trama, tejido]);
  // Abierto (o esperando): qué hay ocupado, cada tanto.
  const mirando = trama && (abierto || act.fase === "esperando");
  useEffect(() => {
    if (!mirando) return;
    let vivo = true;
    const mirar = () => void fuente.ocupacionTrama().then((o) => vivo && setOcup(o));
    mirar();
    const id = setInterval(mirar, MIRAR_MS);
    return () => {
      vivo = false;
      clearInterval(id);
    };
  }, [mirando]);
  // Al abrir el aviso se pregunta en qué anda Actualizar, y mientras diga "instalando" cada tanto: el motor cierra un instalador
  // muerto sólo cuando le preguntan, así que sin esto el globito quedaba en "Actualizando…" para siempre.
  const instalando = trama && act.fase === "instalando";
  useEffect(() => {
    if (!trama || !abierto) return;
    let vivo = true;
    void fuente.estadoActTrama().then((e) => vivo && setAct(e));
    return () => {
      vivo = false;
    };
  }, [abierto, trama]);
  useEffect(() => {
    if (!instalando) return;
    const id = setInterval(() => void fuente.estadoActTrama().then(setAct), PREGUNTAR_MS);
    return () => clearInterval(id);
  }, [instalando]);

  const { ultimo, registro } = useTejido();
  const conTejido = trama && tejido;
  // Abierto: Esc (antes que la barra se entere), Tab que no se sale y un clic afuera lo cierran; el foco vuelve al botón.
  const globo = useRef<HTMLDivElement>(null);
  const boton = useRef<HTMLButtonElement>(null);
  const alCerrar = useCallback(() => setAbierto(false), []);
  useFoco(globo, { activo: abierto, alCerrar, devolver: () => boton.current });
  useEffect(() => {
    if (!abierto) return;
    const afuera = (e: PointerEvent) => {
      if (caja.current?.contains(e.target as Node)) return;
      soloCierra(e);
      setAbierto(false);
    };
    addEventListener("pointerdown", afuera, true);
    return () => removeEventListener("pointerdown", afuera, true);
  }, [abierto]);

  // En la cabecera: todo lo que ya se pidió, salvo mientras falta la contraseña (que se pide en el globito).
  const enCabecera = conTejido && faseEf.tipo !== "nada" && !(clave && act.fase !== "instalando" && act.fase !== "hecho" && act.fase !== "esperando");
  useEffect(() => {
    if (enCabecera) setAbierto(false);
  }, [enCabecera]);
  // El reloj de «Falta cerca de»: corre sólo instalando (una captura lo deja fijo).
  const reloj = useAhora(enCabecera && act.fase === "instalando" && INSTANTE_CAPTURA === undefined);

  if (aviso) visto.current = aviso;
  // Instalada la nueva ya no hay aviso (la instalada es la última): el globito sigue con la versión que quedó.
  const nueva = trama && act.fase !== "nada" && act.fase !== "error" ? act.version : null;
  const a = aviso ?? (faseEf.tipo !== "nada" ? (visto.current ?? (nueva ? { instalada: nueva, ultima: nueva } : null)) : null);
  // Cerrado tras actualizar (sin aviso nuevo): se va, salvo que haya que reiniciar la ventana.
  if (!a || (!aviso && !abierto && faseEf.tipo !== "instalada")) return null;
  const comando = cual === "codex" ? a.comando : undefined;
  const titulo = faseEf.tipo === "instalada" ? t("trama.instalada", { v: faseEf.version }) : t(K[cual].disponible, { v: a.ultima });
  // Trama es una pastilla junto a su nombre: con el riel ancho dice sólo en qué está; el texto entero va en el tooltip.
  const corto2 = t(faseEf.tipo === "esperando" ? "riel.av.espera" : faseEf.tipo === "actualizando" ? "riel.av.instalando" : "riel.av.actualizar");

  const pedirTrama = (modo: "ya" | "esperar", contra?: string) => {
    setConfirmando(false);
    setFase({ tipo: "actualizando" });
    void fuente.actualizarTrama(modo, contra).then(
      (r) => {
        if (!r.ok && r.falta === "clave") {
          setClave({ modo, error: contra ? r.error : null });
          setFase({ tipo: "nada" });
          return setAbierto(true);
        }
        setClave(null);
        setFase(r.ok ? { tipo: "nada" } : { tipo: "error", texto: r.error });
        if (r.ok) void fuente.estadoActTrama().then(setAct, () => {});
      },
      (e) => {
        setClave(null);
        setFase({ tipo: "error", texto: e instanceof Error ? e.message : String(e) });
      },
    );
  };
  const reiniciarVentana = () => {
    fuente.limpiarTrama();
    fuente.reiniciarVentana();
  };
  /** `directo`: desde el botón del renglón, sin abrir. El globito se abre sólo si hay algo que decir: falló, o quedan líderes por relanzar. */
  const actualizar = (directo = false) => {
    if (cual === "trama") return pedirTrama("ya");
    setFase({ tipo: "actualizando" });
    const fallar = (texto: string) => {
      setFase({ tipo: "error", texto, aviso: claveAviso(aviso) });
      if (directo) setAbierto(true);
    };
    void ACCIONES[cual].actualizar().then(
      (r) => {
        if (!r.ok) return fallar(r.error);
        if (directo && r.abiertos > 0) setAbierto(true);
        setFase(directo && r.abiertos === 0 ? { tipo: "nada" } : { tipo: "hecho", version: r.version, abiertos: r.abiertos });
      },
      (e) => fallar(e instanceof Error ? e.message : String(e)),
    );
  };
  const reiniciar = (version: string) => {
    setFase({ tipo: "reiniciando", version });
    void fuente.reiniciarLideres().then(
      (r) => setFase({ tipo: "reiniciado", version, ...r }),
      (e) => setFase({ tipo: "error", texto: e instanceof Error ? e.message : String(e) }),
    );
  };

  // Con la contraseña pedida el globito es sólo eso, salvo que la actualización ya haya arrancado (o terminado) por otro lado.
  const pideClave = trama && act.fase !== "instalando" && act.fase !== "hecho" && act.fase !== "esperando" ? clave : null;

  // El botón del renglón: con algo que instalar y sin comando a mano. Trama es una pastilla y todo va en su globito.
  const directo = !trama && !comando && !!aviso && (faseEf.tipo === "nada" || faseEf.tipo === "actualizando" || faseEf.tipo === "error");
  const etiqueta = !trama && faseEf.tipo === "error" ? t(K[cual].fallo, { e: corto(faseEf.texto) }) : titulo;
  const descartarError = () => {
    fuente.limpiarTrama();
    setFase({ tipo: "nada" });
  };
  const textoBoton = (
    <Reserva
      texto={t(faseEf.tipo === "actualizando" ? "claude.actualizando" : "claude.actualizar")}
      reserva={[...enOtros("claude.actualizar"), ...enOtros("claude.actualizando"), t(faseEf.tipo === "actualizando" ? "claude.actualizar" : "claude.actualizando")]}
    />
  );

  if (enCabecera) {
    const alNotas = a.notas ? () => fuente.abrirNotasTrama(a.notas ?? "") : undefined;
    const alRegistro = registro ? () => void fuente.archivoAbrir(registro) : undefined;
    const hilos = hilosDe(act, ultimo);
    const bloque = () => {
      if (faseEf.tipo === "instalada") return <Instalada version={faseEf.version} alReiniciar={reiniciarVentana} alNotas={alNotas} />;
      if (faseEf.tipo === "error") {
        // Si el pedido falló sin que el main cambie de estado, no hay paso que romper.
        return <Fallo hilos={hilos} texto={faseEf.texto} crudo={textoMain(faseEf.texto)} instalada={a.instalada === a.ultima ? "" : a.instalada} alReintentar={() => pedirTrama("esperar")} alRegistro={alRegistro} alDescartar={descartarError} />;
      }
      if (faseEf.tipo === "esperando" && act.fase === "esperando")
        return <Esperando hilos={hilos} espera={act.espera ?? []} que={queHay(ocup)} preparando={act.preparacion === "preparando"} alCancelar={() => void fuente.cancelarEsperaTrama()} alIgual={() => pedirTrama("ya")} />;
      const i = act.fase === "instalando" ? act : null;
      const ahora = INSTANTE_CAPTURA ?? reloj;
      const medido = i?.desde && i.previsto?.[i.paso ?? "bajando"];
      return (
        <Actualizando
          paso={i?.paso}
          hilos={(i ? hilos : null) ?? ["corre", "falta", "falta", "falta"]}
          falta={i ? faltaMs({ ...i, ahora }) : null}
          parte={medido ? (ahora - i!.desde!) / medido : null}
          lento={!!i && avance({ paso: i.paso, desde: i.desde, ultimaLinea: i.ultima, ahora }).lento}
          alNotas={alNotas}
          alRegistro={alRegistro}
        />
      );
    };
    return (
      <div className="avc tj-trama" data-cual="trama" data-bloque="" data-fase={faseEf.tipo} data-vivo={faseEf.tipo === "actualizando" ? "" : undefined}>
        <Desplegar>{bloque()}</Desplegar>
      </div>
    );
  }

  return (
    <div className={conTejido ? "avc tj-trama" : "avc"} data-cual={cual} ref={caja}>
      <div className="avc-fila">
        <button
          ref={boton}
          type="button"
          className="avc-b"
          aria-haspopup="dialog"
          aria-expanded={abierto}
          aria-label={trama ? `${corto2}: ${titulo}` : undefined}
          data-tip={!abierto && (trama || faseEf.tipo === "error") ? etiqueta : undefined}
          onClick={(e) => {
            // La barra puede estar de cualquier lado: el globito sale hacia donde hay lugar, al costado.
            const riel = e.currentTarget.closest(".riel")?.getBoundingClientRect();
            if (conTejido && riel) caja.current?.setAttribute("data-lado", riel.left + riel.width / 2 > innerWidth / 2 ? "izq" : "der");
            setAbierto((x) => !x);
          }}
        >
          <span className="avc-p" aria-hidden="true" />
          {conTejido ? <Download className="tj-ic" aria-hidden="true" /> : null}
          {trama ? (
            <span className="avc-etq">
              <span className="ra-corta">{corto2}</span>
              <span className="ra-larga">{titulo}</span>
            </span>
          ) : (
            <span className="avc-etq">{etiqueta}</span>
          )}
          <ChevronUp className="avc-flecha" aria-hidden="true" />
        </button>
        {directo ? (
          <button type="button" className="avc-ya" disabled={faseEf.tipo === "actualizando"} onClick={() => actualizar(true)}>
            {textoBoton}
          </button>
        ) : null}
      </div>
      {abierto ? (
        <div ref={globo} className="avc-g" role="dialog" aria-label={t(K[cual].titulo)} tabIndex={-1}>
          <div className="avc-t">{t(K[cual].titulo)}</div>
          <div className="avc-v">
            <span>{a.instalada}</span>
            <span aria-hidden="true">→</span>
            <b>{a.ultima}</b>
          </div>
          {conTejido && a.cambios && faseEf.tipo === "nada" && !confirmando && !pideClave ? (
            <ul className="tj-cambios">
              {a.cambios.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          ) : null}
          {pideClave ? (
            <ClaveTrama
              error={pideClave.error}
              comprobando={faseEf.tipo === "actualizando"}
              alConfirmar={(c) => pedirTrama(pideClave.modo, c)}
              alCancelar={() => setClave(null)}
            />
          ) : faseEf.tipo === "instalada" ? (
            <div className="avc-n avc-ok" role="status">
              {t("trama.hecho", { v: faseEf.version })}
            </div>
          ) : faseEf.tipo === "esperando" ? (
            <div className="avc-n" role="status">
              {t("trama.esperando", { que: queHay(ocup) || "…" })}
            </div>
          ) : faseEf.tipo === "actualizando" && trama ? (
            <>
              {act.fase === "instalando" ? <Avance estado={act} /> : null}
              <div className="avc-n">{t("trama.instalando")}</div>
            </>
          ) : faseEf.tipo === "nada" || faseEf.tipo === "actualizando" ? (
            <div className="avc-n">
              {confirmando
                ? t("trama.confirmaYa", { que: queHay(ocup) })
                : trama && !a.sucio && hayTrabajo(ocup)
                  ? t("trama.ocupado", { que: queHay(ocup) })
                  : conTejido && !a.sucio
                    ? [a.tardaMs ? t("tj.tarda", { n: Math.max(1, Math.round(a.tardaMs / 60_000)) }) : null, t("tj.alFinal")].filter(Boolean).join(" ")
                    : t(comando ? "codex.manual" : trama && a.sucio ? "trama.sucio" : K[cual].nota)}
            </div>
          ) : faseEf.tipo === "error" ? (
            <div className="avc-n avc-e" data-tip={faseEf.texto} role="alert">
              {t(K[cual].fallo, { e: corto(faseEf.texto) })}
            </div>
          ) : faseEf.tipo === "hecho" || faseEf.tipo === "reiniciando" || faseEf.tipo === "reiniciado" ? (
            <div className="avc-n avc-ok" role="status">
              {t(K[cual].hecho, { v: faseEf.version })}
              {faseEf.tipo === "hecho" && faseEf.abiertos > 0 ? (
                <> {t(faseEf.abiertos === 1 ? "claude.abierto" : "claude.abiertos", { n: faseEf.abiertos })}</>
              ) : null}
              {faseEf.tipo === "reiniciado" ? (
                <>
                  {" "}
                  {t("claude.reiniciados", { n: faseEf.reiniciados })}
                  {faseEf.ocupados > 0 ? <> {t("claude.ocupados", { n: faseEf.ocupados })}</> : null}
                </>
              ) : null}
            </div>
          ) : null}
          {comando ? <code className="avc-c">{comando}</code> : null}
          <div className="avc-a" hidden={pideClave !== null}>
            {faseEf.tipo === "instalada" ? (
              <button type="button" className="avc-u" onClick={reiniciarVentana}>
                {t("trama.reiniciarVentana")}
              </button>
            ) : faseEf.tipo === "esperando" ? (
              <button type="button" className="avc-u" onClick={() => void fuente.cancelarEsperaTrama()}>
                {t("trama.cancelarEspera")}
              </button>
            ) : trama && confirmando ? (
              <>
                <button type="button" className="avc-u" onClick={() => pedirTrama("ya")}>
                  {t("trama.confirmar")}
                </button>
                <button type="button" className="avc-l" onClick={() => setConfirmando(false)}>
                  {t("trama.volver")}
                </button>
              </>
            ) : trama && faseEf.tipo === "nada" && !a.sucio && hayTrabajo(ocup) ? (
              <>
                <button type="button" className="avc-u" onClick={() => pedirTrama("esperar")}>
                  {t("trama.esperar")}
                </button>
                <button type="button" className="avc-l" onClick={() => setConfirmando(true)}>
                  {t("trama.ya")}
                </button>
              </>
            ) : faseEf.tipo === "hecho" || faseEf.tipo === "reiniciando" ? (
              faseEf.tipo === "reiniciando" || faseEf.abiertos > 0 ? (
                <button type="button" className="avc-u" disabled={faseEf.tipo === "reiniciando"} onClick={() => reiniciar(faseEf.version)}>
                  <Fijo k="claude.reiniciar" />
                </button>
              ) : null
            ) : faseEf.tipo === "reiniciado" ? null : comando ? (
              <button type="button" className="avc-u" onClick={() => void copiarConAviso(comando)}>
                {t("codex.copiar")}
              </button>
            ) : conTejido && a.sucio ? null : (
              <button type="button" className="avc-u" disabled={faseEf.tipo === "actualizando" || (trama && a.sucio === true)} onClick={() => actualizar()}>
                {textoBoton}
              </button>
            )}
            <span className="esp" />
            {trama ? (
              // Un enlace de verdad no sirve acá (es un botón de la fila): lo abre el main (trama:notas) o, en el navegador, otra pestaña.
              a.notas ? (
                <button type="button" className="avc-l" onClick={() => fuente.abrirNotasTrama(a.notas ?? "")}>
                  {t(conTejido ? "tj.todasNotas" : "trama.notas")}
                </button>
              ) : null
            ) : cual === "claude" ? (
              <button type="button" className="avc-l" onClick={() => fuente.abrirChangelog()}>
                {t("claude.changelog")}
              </button>
            ) : null}
            {aviso ? (
              <button type="button" className="avc-d" onClick={acciones.descartar}>
                {t(K[cual].descartar)}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
});
