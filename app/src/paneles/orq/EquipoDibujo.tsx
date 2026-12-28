// El dibujo del equipo: los tres estilos, tu chat, la frase de cuándo y cuántos (el único lugar donde se cambian) y las tareas.
// Tocar el chat o una tarea abre el elegidor. Todo trabaja sobre el borrador de Ajustes: nada se escribe hasta Guardar.
import { useState, type CSSProperties } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Check, ChevronDown, Pencil, Plus, RotateCcw } from "lucide-react";
import { t, textoMain, type ClaveSola } from "../../i18n";
import { MODO } from "../../modo";
import { AYUDANTES_MAX, AYUDANTES_MIN, CUANDO_TEXTO_MAX, cuandoTextoValido, CUANDOS_ORQ, ESTILOS_ORQ, type CuandoOrq, type EstiloOrq, type ModoOrq } from "../../../electron/modelos-tipos";
import type { EfectivoPa } from "../../../electron/modelos-config";
import { elegirLider, type Borrador, type Eleccion, type Modelo, type Tipo } from "../modelos-borrador";
import { fijarModeloTarea, orqVista, ponerAyudantesOrq, ponerCuandoOrq, ponerEstiloOrq, ponerModoOrq, soltarModeloTarea, type SeñalOrquestacion } from "./contrato";
import { hoyUsaria, modeloDelChat, modeloDeTarea, OTRAS_TAREAS, tareasVisibles, type Hoy } from "./equipo-logica";
import { ElegirModelo, etiquetaEsfuerzo, Hoja, LogoDe, nombreCorto, Origen } from "./ElegirModelo";

export const nombreTarea = (tipo: Tipo) => t(`mdl.t.${tipo}` as ClaveSola);

type Abierta = null | "chat" | "cuando" | "cuantos" | "agregar" | { tipo: Tipo };

export function EquipoDibujo({
  b,
  cambiar,
  ef,
  esperando,
  sinCambios,
  soloGemini,
  soloPc,
  modelos,
  modelosWorker,
  agy,
  grok,
  detectada,
  abrirInicial = null,
}: {
  b: Borrador;
  cambiar: (b: Borrador) => void;
  ef: EfectivoPa | null;
  /** `pa` todavía no dijo qué corre hoy. */
  esperando: boolean;
  sinCambios: boolean;
  soloGemini: boolean;
  soloPc: boolean;
  modelos: Modelo[];
  modelosWorker: Modelo[];
  agy: boolean;
  grok: boolean;
  detectada: { hay: boolean; señales: SeñalOrquestacion[] } | null;
  abrirInicial?: Abierta;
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
  const cerrar = () => setAbierta(null);
  const mov = quieto ? { duration: 0 } : { duration: 0.28, ease: [0.22, 1, 0.36, 1] as const };

  const tarjetaChat = (
    <motion.button
      layout={quieto ? false : "position"}
      transition={mov}
      type="button"
      className="orq-chat"
      data-grande={solo ? "" : undefined}
      disabled={soloPc}
      aria-haspopup="dialog"
      onClick={() => setAbierta("chat")}
    >
      <span className="orq-logo" aria-hidden>
        <LogoDe id={chat.eleccion.modelo} />
      </span>
      <span className="orq-chat-txt">
        <span className="orq-chat-rot">{t("orq.tuChat")}</span>
        <span className="orq-chat-nom">{nombreCorto(chat.eleccion.modelo, b.locales)}</span>
        <Origen origen={chat.origen} />
      </span>
      <ChevronDown size={18} aria-hidden />
    </motion.button>
  );

  const link = (texto: string, que: "cuando" | "cuantos", nombre: string) => (
    <button type="button" className="orq-link" disabled={soloPc} aria-haspopup="dialog" aria-label={`${nombre}: ${texto}`} onClick={() => setAbierta(que)}>
      {texto}
    </button>
  );
  const textoCuando = (c: CuandoOrq) => t(`orq.cuando.${c}` as ClaveSola);
  const [antes, despues] = t(o.ayudantes === 1 ? "orq.reparteUno" : "orq.reparteHasta").split("#");

  return (
    <div className="orq-equipo">
      {soloPc ? <p className="pn-solo-pc orq-solo-pc">{t("ajustes.aaSoloPc")}</p> : null}
      <div className="orq-estilos" role="group" aria-label={t("orq.estilo")} data-opc="orq.estilo">
        {ESTILOS_ORQ.map((x) => (
          <button key={x} type="button" className="orq-estilo" disabled={soloPc} aria-pressed={estilo === x} onClick={() => cambiar(ponerEstiloOrq(b, x))}>
            {estilo === x ? <Check size={15} aria-hidden /> : null}
            {t(`orq.estilo.${x}` as ClaveSola)}
          </button>
        ))}
      </div>

      {detectada?.hay && !decidido && !soloPc ? (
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
              {o.tocado && !soloPc ? (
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
                  const nombre = nombreCorto(x.eleccion.modelo, b.locales);
                  const esfuerzo = etiquetaEsfuerzo(x.eleccion);
                  const detalle = [esfuerzo ? t("orq.esfuerzoDe", { n: esfuerzo }) : "", x.motivo ? textoMain(x.motivo) : ""].filter(Boolean).join(". ");
                  return (
                    <li key={tipo} data-tipo={tipo} data-ramal={i < 4 ? "" : undefined} style={{ "--d": i - 1.5 } as CSSProperties}>
                      <button type="button" className="orq-tarea" disabled={soloPc} aria-haspopup="dialog" aria-busy={cargando || undefined} data-tip={detalle || undefined} onClick={() => setAbierta({ tipo })}>
                        <span className="orq-tarea-cab">
                          <span className="orq-logo" aria-hidden>
                            {cargando ? null : <LogoDe id={x.eleccion.modelo} />}
                          </span>
                          <span className="orq-tarea-tipo">{nombreTarea(tipo)}</span>
                        </span>
                        {cargando ? <span className="pn-cargando-barra" aria-hidden /> : <span className="orq-tarea-nom">{nombre}</span>}
                        <Origen origen={x.origen} />
                      </button>
                    </li>
                  );
                })}
              </ul>
              {OTRAS_TAREAS.some((x) => !tareas.includes(x)) && !soloPc ? (
                <button type="button" className="orq-texto-b orq-agregar" aria-haspopup="dialog" onClick={() => setAbierta("agregar")}>
                  <Plus size={16} aria-hidden />
                  {t("orq.agregarTarea")}
                </button>
              ) : null}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {abierta === "chat" ? (
        <ElegirModelo
          titulo={t("orq.tuChat")}
          origen={<Origen origen={chat.origen} />}
          modelos={modelos}
          locales={b.locales}
          elegido={b.lider}
          hoy={modeloDelChat(elegirLider(b, ""), { ...hoy, sinCambios: sinCambios && !b.lider }).eleccion}
          agy={agy}
          grok={grok}
          alTrama={() => cambiar(elegirLider(b, ""))}
          alElegir={(e) => cambiar(ponerLider(b, e))}
          cerrar={cerrar}
        />
      ) : null}

      {abierta !== null && typeof abierta === "object" ? (
        <ElegirModelo
          titulo={nombreTarea(abierta.tipo)}
          origen={<Origen origen={modeloDeTarea(b, abierta.tipo, hoy).origen} />}
          modelos={modelosWorker}
          locales={b.locales}
          elegido={modeloDeTarea(b, abierta.tipo, hoy).origen === "vos" ? b.workers[abierta.tipo] : undefined}
          hoy={hoyUsaria(b, abierta.tipo, hoy).eleccion}
          agy={agy}
          grok={grok}
          alTrama={() => cambiar(soltarModeloTarea(b, abierta.tipo))}
          alElegir={(e) => cambiar(fijarModeloTarea(b, abierta.tipo, e))}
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
