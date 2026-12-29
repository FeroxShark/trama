// El dibujo del equipo: las tres formas de trabajo, tu chat, la frase de cuándo y cuántos (el único lugar donde se cambian) y las
// tareas. Tocar el chat o una tarea abre la hoja de modelos (HojaModelo.tsx). Todo trabaja sobre el borrador de Ajustes: nada se
// escribe hasta Guardar.
import { useState, type CSSProperties } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Check, ChartSpline, ChevronDown, Feather, Pencil, Plus, RotateCcw, Scale, Zap } from "lucide-react";
import { t, textoMain, type ClaveSola } from "../../i18n";
import { MODO } from "../../modo";
import { AYUDANTES_MAX, AYUDANTES_MIN, CUANDO_TEXTO_MAX, cuandoTextoValido, CUANDOS_ORQ, ESTILOS_ORQ, type CuandoOrq, type EstiloOrq, type ModoOrq } from "../../../electron/modelos-tipos";
import type { EfectivoPa } from "../../../electron/modelos-config";
import { elegirLider, type Borrador, type Eleccion, type Modelo, type Tipo } from "../modelos-borrador";
import { alternarModeloTarea, fijarModeloTarea, opcionesDeTarea, orqVista, ponerAyudantesOrq, ponerCuandoOrq, ponerEstiloOrq, ponerModoOrq, soltarModeloTarea, type SeñalOrquestacion } from "./contrato";
import { hoyUsaria, modeloDelChat, modeloDeTarea, OTRAS_TAREAS, ponerForma, tareasVisibles, type Hoy } from "./equipo-logica";
import { etiquetaEsfuerzo, Hoja, LogoDe, nombreCorto, Origen } from "./ElegirModelo";
import { baseDe, effortDe, HojaModelo, puntoDe, useLineas } from "./HojaModelo";
import { calidad, cantidad, nivel } from "./formato";
import type { VistaCurva } from "../../../electron/curva-modelos";

export const nombreTarea = (tipo: Tipo) => t(`mdl.t.${tipo}` as ClaveSola);

/** Cuánto se usa la suscripción con cada forma: es cómo está armada (cuántos ayudantes y con qué prioridad), no una medición. */
const USO = { solo: Feather, equilibrado: Scale, equipo: Zap } as const;

type Abierta = null | "chat" | "cuando" | "cuantos" | "agregar" | "comparar" | { tipo: Tipo };

export function EquipoDibujo({
  b,
  cambiar,
  ef,
  esperando,
  sinCambios,
  soloGemini,
  modelos,
  modelosWorker,
  agy,
  grok,
  detectada,
  abrirInicial = null,
  curva,
  perfilGuardado,
  soloPc = false,
}: {
  b: Borrador;
  cambiar: (b: Borrador | ((actual: Borrador) => Borrador)) => void;
  ef: EfectivoPa | null;
  /** `pa` todavía no dijo qué corre hoy. */
  esperando: boolean;
  sinCambios: boolean;
  soloGemini: boolean;
  modelos: Modelo[];
  modelosWorker: Modelo[];
  agy: boolean;
  grok: boolean;
  detectada: { hay: boolean; señales: SeñalOrquestacion[] } | null;
  abrirInicial?: Abierta;
  /** Artificial Analysis y los planes (`curva:leer`). */
  curva: VistaCurva | null | "cargando";
  /** El perfil de reparto que está en el archivo: con ése `pa` dijo qué corre hoy. */
  perfilGuardado: string;
  /** Se entró desde el celular (HojaModelo.tsx). */
  soloPc?: boolean;
}) {
  const [abierta, setAbierta] = useState<Abierta>(abrirInicial);
  const [agregadas, setAgregadas] = useState<Tipo[]>([]);
  const quieto = useReducedMotion() || MODO.quieto;
  const o = orqVista(b);
  const hoy: Hoy = { ef, soloGemini, sinCambios };
  const decidido = (b.orquestacion as { modo?: ModoOrq }).modo !== undefined;
  const propia = o.modo === "propia";
  const solo = !propia && (o.modo === "ninguna" || o.estilo === "solo");
  const estilo: EstiloOrq | null = propia ? null : o.modo === "ninguna" ? "solo" : o.estilo;
  const tareas = tareasVisibles(b, agregadas);
  const chat = modeloDelChat(b, hoy);
  // Todo lo que puede aparecer en el dibujo, para saber su calidad y su gasto.
  const { lineas } = useLineas([...modelosWorker, ...modelos.filter((m) => !modelosWorker.some((x) => x.id === m.id))], curva, b.planes);
  const datoDe = (e: Eleccion) => puntoDe(lineas.get(baseDe(e)), effortDe(e));
  /** «49 · ~2,7 mil/sem»: lo que haya; sin nada, vacío (no se muestra). */
  const numerosDe = (e: Eleccion, largo = false): string => {
    const p = datoDe(e);
    const q = calidad(p);
    return [q === null ? "" : largo ? t("elegir.calidadN", { n: q }) : String(q), p?.porSemana ? t("elegir.porSem", { n: cantidad(p.porSemana) }) : ""].filter(Boolean).join(" · ");
  };
  const nombreForma = t(`orq.estilo.${o.estilo}` as ClaveSola);
  const cerrar = () => setAbierta(null);
  const mov = quieto ? { duration: 0 } : { duration: 0.28, ease: [0.22, 1, 0.36, 1] as const };

  const tarjetaChat = (
    <motion.button
      layout={quieto ? false : "position"}
      transition={mov}
      type="button"
      className="orq-chat"
      data-grande={solo ? "" : undefined}
      aria-haspopup="dialog"
      onClick={() => setAbierta("chat")}
    >
      <span className="orq-logo" aria-hidden>
        <LogoDe id={chat.eleccion.modelo} />
      </span>
      <span className="orq-chat-txt">
        <span className="orq-chat-rot">{t("orq.tuChat")}</span>
        <span className="orq-chat-nom">{nombreCorto(chat.eleccion.modelo, b.locales)}</span>
        <span className="orq-numeros-m">
          {effortDe(chat.eleccion) ? <span className="orq-nivel">{nivel(effortDe(chat.eleccion))}</span> : null}
          {curva === "cargando" || !numerosDe(chat.eleccion, true) ? null : <span>{numerosDe(chat.eleccion, true)}</span>}
        </span>
        <Origen origen={chat.origen} />
      </span>
      <ChevronDown size={18} aria-hidden />
    </motion.button>
  );

  const link = (texto: string, que: "cuando" | "cuantos", nombre: string) => (
    <button type="button" className="orq-link" aria-haspopup="dialog" aria-label={`${nombre}: ${texto}`} onClick={() => setAbierta(que)}>
      {texto}
    </button>
  );
  const textoCuando = (c: CuandoOrq) => t(`orq.cuando.${c}` as ClaveSola);
  const [antes, despues] = t(o.ayudantes === 1 ? "orq.reparteUno" : "orq.reparteHasta").split("#");

  return (
    <div className="orq-equipo">
      <div className="orq-estilos" role="group" aria-label={t("orq.estilo")} data-opc="orq.estilo">
        {ESTILOS_ORQ.map((x) => {
          const con = ponerForma(b, x);
          const v = orqVista(con);
          const sola = x === "solo";
          // Con otro perfil de reparto, lo que correría lo dice `pa` aparte (`otro`); sin eso no se muestra la calidad.
          const perfil = con.perfil ?? "equilibrado";
          const efCon = perfil === perfilGuardado || !ef?.reparto ? ef : ef.otro?.perfil === perfil ? { ...ef, reparto: ef.otro.reparto } : null;
          const corren = sola ? [chat.eleccion] : efCon === null && ef ? [] : [chat.eleccion, ...tareas.map((tipo) => modeloDeTarea(con, tipo, { ...hoy, ef: efCon }).eleccion)];
          const qs = esperando || curva === "cargando" ? [] : corren.flatMap((e) => calidad(datoDe(e)) ?? []);
          const rango = !qs.length ? "" : Math.min(...qs) === Math.max(...qs) ? String(qs[0]) : `${Math.min(...qs)}–${Math.max(...qs)}`;
          const Icono = USO[x];
          return (
            <button key={x} type="button" className="orq-estilo" data-estilo={x} aria-pressed={estilo === x} onClick={() => cambiar(ponerForma(b, x))}>
              <span className="orq-estilo-cab">
                {estilo === x ? <Check size={14} aria-hidden /> : null}
                <span className="orq-estilo-nom">{t(`orq.estilo.${x}` as ClaveSola)}</span>
              </span>
              <span className="orq-estilo-quien">{sola ? t("orq.soloChat") : v.ayudantes === 1 ? t("orq.unAyudante") : t("orq.ayudantesHasta", { n: v.ayudantes })}</span>
              {/* Sin dato no va el renglón; el lugar queda para que las tres tarjetas sigan parejas. */}
              <span className="orq-estilo-dato">
                {rango ? (
                  <>
                    <span>{t("elegir.colCalidad")}</span> <strong>{rango}</strong>
                  </>
                ) : null}
              </span>
              <span className="orq-estilo-dato">
                <span>{t("orq.uso")}</span>{" "}
                <strong>
                  <Icono size={13} aria-hidden />
                  {t(`orq.usoDe.${x}` as ClaveSola)}
                </strong>
              </span>
            </button>
          );
        })}
      </div>
      {estilo ? <p className="orq-estilo-que">{t(`orq.estiloQue.${estilo}` as ClaveSola)}</p> : null}

      {detectada?.hay && !decidido ? (
        <div className="orq-aviso" role="group" aria-labelledby="orq-aviso-t">
          <p id="orq-aviso-t" data-tip={detectada.señales.map((s) => s.nombre).join(", ") || undefined}>
            {t("orq.detectada")}
          </p>
          <div>
            <button type="button" className="btn2" onClick={() => cambiar(ponerModoOrq(b, "propia"))}>
              {t("orq.usarTuya")}
            </button>
            <button type="button" className="btn2" onClick={() => cambiar(ponerModoOrq(b, "trama"))}>
              {t("orq.usarTrama")}
            </button>
          </div>
        </div>
      ) : null}

      <div className="orq-escena" data-solo={solo || propia ? "" : undefined}>
        <div data-opc="ajustes.mdlLider" className="orq-chat-caja">
          {tarjetaChat}
        </div>
        <AnimatePresence initial={false} mode="popLayout">
          {solo || propia ? (
            <motion.p key="solo" className="orq-frase orq-frase-solo" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={mov}>
              {t(propia ? "orq.fraseTuya" : "orq.fraseSolo")}
            </motion.p>
          ) : (
            <motion.div key="equipo" className="orq-ramas" initial={{ opacity: 0, y: -48, scale: 0.8 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -72, scale: 0.6 }} transition={mov}>
              <span className="orq-tallo" aria-hidden />
              <p className="orq-frase">
                <span>
                  {link(textoCuando(o.cuando), "cuando", t("orq.cuandoTitulo"))},
                </span>
                <span>
                  {antes}
                  {link(o.ayudantes === 1 ? t("orq.uno") : t("orq.hasta", { n: o.ayudantes }), "cuantos", t("orq.cuantosTitulo"))}
                  {despues}
                </span>
              </p>
              {o.cuando === "texto" ? <p className="orq-regla-propia">«{o.cuandoTexto}»</p> : null}
              {o.tocado ? (
                <p className="orq-tocado">
                  <span>
                    <Pencil size={13} aria-hidden />
                    {t("orq.cambiado")}
                  </span>
                  <button type="button" className="orq-texto-b" onClick={() => cambiar(ponerEstiloOrq(b, o.estilo))}>
                    <RotateCcw size={13} aria-hidden />
                    {t("orq.comoVenia")}
                  </button>
                </p>
              ) : null}
              <Hilos n={o.ayudantes} />
              <ul className="orq-tareas" aria-label={t("orq.tareas")}>
                {tareas.map((tipo, i) => {
                  const x = modeloDeTarea(b, tipo, hoy);
                  const cargando = esperando && x.origen !== "vos";
                  const varias = opcionesDeTarea(b, tipo);
                  const hayVarias = x.origen === "vos" && varias.length > 1;
                  const nombres = hayVarias ? varias.map((e) => nombreCorto(e.modelo, b.locales)).join(", ") : nombreCorto(x.eleccion.modelo, b.locales);
                  const esfuerzo = etiquetaEsfuerzo(x.eleccion);
                  const detalle = x.motivo ? textoMain(x.motivo) : "";
                  return (
                    <li key={tipo} data-tipo={tipo} data-ramal={i < 4 ? "" : undefined} style={{ "--d": i - 1.5 } as CSSProperties}>
                      <button
                        type="button"
                        className="orq-tarea"
                        aria-haspopup="dialog"
                        aria-busy={cargando || undefined}
                        data-abierta={typeof abierta === "object" && abierta?.tipo === tipo ? "" : undefined}
                        data-tip={detalle || undefined}
                        onClick={() => setAbierta({ tipo })}
                      >
                        <span className="orq-tarea-cab">
                          {hayVarias ? (
                            <span className="orq-logos" aria-hidden>
                              {varias.map((e) => (
                                <span key={e.modelo} className="orq-logo">
                                  <LogoDe id={e.modelo} />
                                </span>
                              ))}
                            </span>
                          ) : (
                            <span className="orq-logo" aria-hidden>
                              {cargando ? null : <LogoDe id={x.eleccion.modelo} />}
                            </span>
                          )}
                          <span className="orq-tarea-tipo">{nombreTarea(tipo)}</span>
                        </span>
                        {cargando ? <span className="pn-cargando-barra" aria-hidden /> : <span className="orq-tarea-nom">{nombres}</span>}
                        {cargando ? null : hayVarias ? (
                          <span className="orq-numeros-m">{t("orq.eligeEntre", { n: varias.length })}</span>
                        ) : (
                          <span className="orq-numeros-m">
                            {esfuerzo ? <span className="orq-nivel">{nivel(esfuerzo)}</span> : null}
                            {curva === "cargando" || !numerosDe(x.eleccion) ? null : <span>{numerosDe(x.eleccion)}</span>}
                          </span>
                        )}
                        <Origen origen={x.origen} />
                      </button>
                    </li>
                  );
                })}
              </ul>
              {OTRAS_TAREAS.some((x) => !tareas.includes(x)) ? (
                <button type="button" className="orq-texto-b orq-agregar" aria-haspopup="dialog" onClick={() => setAbierta("agregar")}>
                  <Plus size={16} aria-hidden />
                  {t("orq.agregarTarea")}
                </button>
              ) : null}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <button type="button" className="orq-comparar" aria-haspopup="dialog" data-opc="elegir.comparar" onClick={() => setAbierta("comparar")}>
        <ChartSpline size={16} aria-hidden />
        {t("elegir.comparar")}
      </button>

      {abierta === "chat" ? (
        <HojaModelo
          soloPc={soloPc}
          titulo={t("orq.tuChat")}
          origen={<Origen origen={chat.origen} />}
          modelos={modelos}
          locales={b.locales}
          curva={curva}
          planes={b.planes}
          elegido={b.lider}
          opciones={[]}
          varios={false}
          hoy={modeloDelChat(elegirLider(b, ""), { ...hoy, sinCambios: sinCambios && !b.lider }).eleccion}
          forma={nombreForma}
          agy={agy}
          grok={grok}
          alTrama={() => cambiar(elegirLider(b, ""))}
          alUsar={(e) => {
            cambiar(ponerLider(b, e));
            cerrar();
          }}
          alAlternar={() => {}}
          cerrar={cerrar}
        />
      ) : null}

      {abierta !== null && typeof abierta === "object" ? (
        <HojaModelo
          soloPc={soloPc}
          titulo={nombreTarea(abierta.tipo)}
          origen={<Origen origen={modeloDeTarea(b, abierta.tipo, hoy).origen} />}
          modelos={modelosWorker}
          locales={b.locales}
          curva={curva}
          planes={b.planes}
          elegido={modeloDeTarea(b, abierta.tipo, hoy).origen === "vos" ? b.workers[abierta.tipo] : undefined}
          opciones={modeloDeTarea(b, abierta.tipo, hoy).origen === "vos" ? opcionesDeTarea(b, abierta.tipo) : []}
          varios
          hoy={hoyUsaria(b, abierta.tipo, hoy).eleccion}
          forma={nombreForma}
          agy={agy}
          grok={grok}
          excluidos={b.excluir}
          alTrama={() => {
            cambiar(soltarModeloTarea(b, abierta.tipo));
            if (OTRAS_TAREAS.includes(abierta.tipo)) {
              setAgregadas((a) => a.filter((x) => x !== abierta.tipo));
              cerrar();
            }
          }}
          alUsar={(e) => {
            cambiar(fijarModeloTarea(b, abierta.tipo, e));
            cerrar();
          }}
          // Sobre el borrador de ahora: sacar y volver a poner una opción (para cambiarle el esfuerzo) son dos pasos seguidos.
          alAlternar={(e) => cambiar((x) => alternarModeloTarea(x, abierta.tipo, e))}
          cerrar={cerrar}
        />
      ) : null}

      {abierta === "comparar" ? (
        <HojaModelo
          soloPc={soloPc}
          mirar
          titulo={t("elegir.comparar")}
          modelos={modelosWorker}
          locales={b.locales}
          curva={curva}
          planes={b.planes}
          elegido={undefined}
          opciones={[]}
          varios={false}
          hoy={chat.eleccion}
          forma={nombreForma}
          agy={agy}
          grok={grok}
          excluidos={b.excluir}
          alTrama={() => {}}
          alUsar={() => {}}
          alAlternar={() => {}}
          cerrar={cerrar}
        />
      ) : null}

      {abierta === "cuando" ? <HojaCuando b={b} cambiar={cambiar} cerrar={cerrar} /> : null}

      {abierta === "cuantos" ? (
        <Hoja titulo={t("orq.cuantosTitulo")} cerrar={cerrar}>
          <div className="orq-numeros" role="group" aria-label={t("orq.cuantosTitulo")}>
            {Array.from({ length: AYUDANTES_MAX - AYUDANTES_MIN + 1 }, (_, i) => i + AYUDANTES_MIN).map((n) => (
              <button
                key={n}
                type="button"
                className="orq-numero"
                aria-pressed={o.ayudantes === n}
                autoFocus={o.ayudantes === n}
                onClick={() => {
                  cambiar(ponerAyudantesOrq(b, n));
                  cerrar();
                }}
              >
                {n}
                {o.ayudantes === n ? <Check size={13} aria-hidden /> : null}
              </button>
            ))}
          </div>
        </Hoja>
      ) : null}

      {abierta === "agregar" ? (
        <Hoja titulo={t("orq.agregarTarea")} cerrar={cerrar}>
          <ul className="orq-lista">
            {OTRAS_TAREAS.filter((x) => !tareas.includes(x)).map((tipo) => (
              <li key={tipo}>
                <button
                  type="button"
                  className="orq-fila"
                  onClick={() => {
                    setAgregadas([...agregadas, tipo]);
                    cerrar();
                  }}
                >
                  <span className="orq-logo" aria-hidden>
                    <Plus size={18} />
                  </span>
                  <span className="orq-fila-txt">
                    <span className="orq-fila-nom">{nombreTarea(tipo)}</span>
                    <span className="orq-fila-que">{t(`mdl.t.${tipo}Que` as ClaveSola)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Hoja>
      ) : null}
    </div>
  );
}

/** El líder con la elección que sale del elegidor (modelo y, si es de Claude, su esfuerzo). */
const ponerLider = (b: Borrador, e: Eleccion): Borrador => ({ ...elegirLider(b, e.modelo), lider: e });

/** Tantos hilos como ayudantes a la vez, que se juntan en el tronco. */
function Hilos({ n }: { n: number }) {
  const ancho = 200;
  const paso = n > 1 ? Math.min(28, 176 / (n - 1)) : 0;
  return (
    <svg key={n} className="orq-hilos" width={ancho} height={48} viewBox={`0 0 ${ancho} 48`} aria-hidden>
      {Array.from({ length: n }, (_, i) => {
        const x = ancho / 2 + (i - (n - 1) / 2) * paso;
        return <path key={i} d={`M${x} 1C${x} 22 ${ancho / 2} 20 ${ancho / 2} 40V48`} />;
      })}
    </svg>
  );
}

function HojaCuando({ b, cambiar, cerrar }: { b: Borrador; cambiar: (b: Borrador) => void; cerrar: () => void }) {
  const o = orqVista(b);
  const [escribiendo, setEscribiendo] = useState(o.cuando === "texto");
  const [texto, setTexto] = useState(o.cuandoTexto);
  const vale = cuandoTextoValido(texto);
  return (
    <Hoja titulo={t("orq.cuandoTitulo")} cerrar={cerrar}>
      <ul className="orq-lista">
        {CUANDOS_ORQ.map((c) => {
          const marcada = escribiendo ? c === "texto" : o.cuando === c;
          return (
            <li key={c}>
              <button
                type="button"
                className="orq-fila"
                aria-pressed={marcada}
                autoFocus={marcada}
                onClick={() => {
                  if (c === "texto") return setEscribiendo(true);
                  cambiar(ponerCuandoOrq(b, c));
                  cerrar();
                }}
              >
                <span className="orq-fila-txt">
                  <span className="orq-fila-nom">{t(`orq.cuandoOpc.${c}` as ClaveSola)}</span>
                </span>
                {marcada ? <Check className="orq-tilde" size={18} aria-hidden /> : null}
              </button>
            </li>
          );
        })}
      </ul>
      {escribiendo ? (
        <form
          className="orq-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!vale) return;
            cambiar(ponerCuandoOrq(b, "texto", texto.trim()));
            cerrar();
          }}
        >
          <label htmlFor="orq-cuando-texto">{t("orq.tuRegla")}</label>
          <textarea id="orq-cuando-texto" className="pn-campo" rows={3} maxLength={CUANDO_TEXTO_MAX} value={texto} placeholder={t("orq.tuReglaEjemplo")} aria-invalid={texto !== "" && !vale} onChange={(e) => setTexto(e.target.value.replace(/[\r\n]+/g, " "))} />
          {texto !== "" && !vale ? <p className="pn-error">{t("orq.tuReglaMal")}</p> : null}
          <button type="submit" className="btn2" data-primario disabled={!vale}>
            {t("orq.usarRegla")}
          </button>
        </form>
      ) : null}
    </Hoja>
  );
}
