// Estadísticas de los WORKERS (`medicion.tsv`; los líderes no se anotan) y la
// cuota de toda la cuenta (`statusline/historial.jsonl`). Barras finas sin
// librerías de gráficos; cada sección nombra su ventana de tiempo, porque hay
// cuatro (ver resumen.ts). La plata no se muestra salvo el costo equivalente por modelo (precios de API, no lo que se paga:
// la suscripción no cobra por token; ver CostoPorModelo.tsx).
import { ArrowDown, ArrowUp, ChevronRight, FoldVertical, Minus, Play, RefreshCw, Users } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { VERSION } from "../datos/contrato";
import { fuentePaneles, type Corrida, type Muestra, type Sustitucion } from "../datos/paneles";
import { MODO } from "../modo";
import { coma, diaSemana, locale, t } from "../i18n";
import { duracion, esperaTexto } from "../tiempo";
import { abrirAjustes } from "./ajustes-nav";
import { ErrorCarga } from "./ErrorCarga";
import { Historial } from "./Historial";
import { CostoPorModelo } from "./CostoPorModelo";
import { Vacio } from "./Vacio";
import { Anillo, Info, Pastilla, Tooltip } from "../ui/apoyo";
import { nombreLindo, tendenciaTiempoCache } from "./estadisticas-logica";
import "./estadisticas-vista.css";
import { mensaje } from "../puente";
import { useNombreProyecto } from "../datos/proyectos";
import {
  cambio,
  cuota,
  diario,
  etiquetas,
  FAMILIAS,
  inicioDia,
  resumir,
  semanas,
  tendencia,
  tokens,
  type Dia,
  type Familia,
  type Suma,
} from "./resumen";

const RANGOS = [7, 30] as const;

/** "dom 4/10" en español, "Sun 10/4" en inglés. */
const fecha = (ts: number) => {
  const f = new Date(ts * 1000);
  return t("est.fecha", { dia: diaSemana(f), d: f.getDate(), m: f.getMonth() + 1 });
};
const diaMes = (ts: number) => {
  const f = new Date(ts * 1000);
  return t("est.diaMes", { d: f.getDate(), m: f.getMonth() + 1 });
};
const hora = (ts: number) => {
  const f = new Date(ts * 1000);
  return `${String(f.getHours()).padStart(2, "0")}:${String(f.getMinutes()).padStart(2, "0")}`;
};
/** "hoy 12:50", "mañana 12:00", "dom 4/10 12:00". */
const cuando = (ts: number, ahora: number) => {
  const dia = (t: number) => new Date(t * 1000).toDateString();
  if (dia(ts) === dia(ahora)) return t("est.hoyHora", { h: hora(ts) });
  if (dia(ts) === dia(ahora + 86400)) return t("est.mananaHora", { h: hora(ts) });
  return `${fecha(ts)} ${hora(ts)}`;
};
const pct = (x: number) => `${Math.round(x * 100)} %`;
const signo = (x: number | null) => (x === null ? "—" : `${x >= 0 ? "+" : "−"}${Math.abs(Math.round(x * 100))} %`);
const decimal = (x: number) => (x >= 10 ? String(Math.round(x)) : coma(x.toFixed(1)));
const corridas = (n: number) => t(n === 1 ? "est.corrida1" : "est.corridaN", { n });
/** "otro" es el nombre interno de la familia; se muestra traducido. */
const familia = (f: Familia) => (f === "otro" ? t("est.otro") : f);

type Datos = { corridas: Corrida[]; desde: number | null; cuota: Muestra[] | null; sustituciones: Sustitucion[]; ahora: number };

export function Estadisticas() {
  const [datos, setDatos] = useState<Datos | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Ningún worker corrió todavía (no hay `medicion.tsv`): estado vacío, no error.
  const [vacia, setVacia] = useState(false);
  const [dias, setDias] = useState<(typeof RANGOS)[number]>(MODO.captura === "estadisticas-30" ? 30 : 7);
  // Reintentar: otro pedido (el efecto depende de esto).
  const [intento, setIntento] = useState(0);
  // «En qué se van los tokens» arranca plegado, salvo la captura que mira adentro o si el registro falla (para que el error se vea).
  const [abierto, setAbierto] = useState(MODO.captura === "estadisticas-medido");
  // Cuántas veces se tocó Reintentar en el registro histórico: el costo por modelo sale de ahí y lo pide de nuevo con él.
  const [vuelta, setVuelta] = useState(0);

  useEffect(() => {
    let vivo = true;
    fuentePaneles.medicion().then(
      (r) => {
        if (!vivo) return;
        if (r.version !== VERSION) setError(t("error.version", { que: t("panel.estadisticas"), v: r.version, conozco: VERSION }));
        else if ("error" in r) setError(r.error);
        else if ("vacia" in r) setVacia(true);
        else setDatos({ corridas: r.corridas, desde: r.desde, cuota: r.cuota, sustituciones: r.sustituciones ?? [], ahora: Date.now() / 1000 });
      },
      (e) => vivo && setError(mensaje(e)),
    );
    return () => {
      vivo = false;
    };
  }, [intento]);

  const fijo = useMemo(() => {
    if (!datos) return null;
    const { corridas: cs, desde, ahora } = datos;
    return {
      tendencia: tendencia(cs, ahora, desde),
      extra: tendenciaTiempoCache(cs, ahora, desde),
      semanas: semanas(cs, ahora, desde),
      cuota: cuota(datos.cuota, cs, ahora),
      sesenta: diario(cs, 60, ahora),
    };
  }, [datos]);
  const r = useMemo(() => (datos ? resumir(datos.corridas, dias, datos.ahora, datos.desde) : null), [datos, dias]);

  const reintentar = () => {
    setError(null);
    setIntento((n) => n + 1);
  };
  if (error) return <ErrorCarga error={error} alReintentar={reintentar} />;
  if (vacia) return <Vacio titulo={t("est.vaciaT")} texto={t("est.vaciaP")} />;
  if (!datos || !r || !fijo) return <div className="pn-aviso">{t("est.leyendo")}</div>;

  const { ahora, desde } = datos;
  const evaluadas = r.bien.si + r.bien.parcial + r.bien.no;
  const faltan = desde === null ? t("est.sinCorridas") : t("est.faltan", { f: fecha(desde) });

  // Las flechas: siempre 7 días corridos contra los 7 anteriores, elijas 7 o 30 (es lo que mostraba el bloque «Tendencia»).
  const { tendencia: te, semanas: se, extra } = fijo;
  const promedio = t("est.promedio", { hay: te.dias < 7 ? t("est.hay", { n: decimal(te.dias) }) : "" });
  const contra = (a: string, b: string | null) => (
    <>
      <p>{promedio}</p>
      <p>{b === null ? `${a} · ${faltan}` : t("est.ahoraAntes", { a, b })}</p>
    </>
  );
  const semana = (k: keyof Suma, f: (n: number) => string) => (
    <>
      <p>{t("est.semana", { f: diaMes(se.lunes) })}</p>
      <p>
        {se.aLaAltura && se.pasada
          ? `${f(se.actual[k])}, ${t("est.antesEntera", { b: f(se.aLaAltura[k]), e: f(se.pasada[k]) })} (${signo(cambio(se.actual[k], se.aLaAltura[k]))})`
          : `${f(se.actual[k])} · ${faltan}`}
      </p>
    </>
  );
  const tendCorridas = (
    <Flecha c={te.anterior ? cambio(te.actual.n, te.anterior.n) : null}>
      {contra(decimal(te.actual.n), te.anterior ? decimal(te.anterior.n) : null)}
      {semana("n", String)}
    </Flecha>
  );
  const tendTokens = (
    <Flecha c={te.anterior ? cambio(te.actual.tokens, te.anterior.tokens) : null}>
      {contra(tokens(te.actual.tokens), te.anterior ? tokens(te.anterior.tokens) : null)}
      {semana("tokens", tokens)}
    </Flecha>
  );
  const tendTiempo = (
    <Flecha c={extra.tiempo.antes === null ? null : cambio(extra.tiempo.actual, extra.tiempo.antes)}>
      {contra(duracion(extra.tiempo.actual), extra.tiempo.antes === null ? null : duracion(extra.tiempo.antes))}
    </Flecha>
  );
  // El caché es un porcentaje: la diferencia va en puntos, no en porcentaje del porcentaje.
  const { actual: cAhora, antes: cAntes } = extra.cache;
  const tendCache = (
    <Flecha c={cAhora === null || cAntes === null ? null : cAhora - cAntes} puntos>
      <p>{t("est.cacheTendencia")}</p>
      <p>
        {cAhora === null ? "—" : cAntes === null ? `${pct(cAhora)} · ${faltan}` : t("est.ahoraAntes", { a: pct(cAhora), b: pct(cAntes) })}
      </p>
    </Flecha>
  );
  return (
    <>
      <div className="pn-cab est-cab">
        <div className="pn-seg" role="group" aria-label={t("est.periodo")}>
          {RANGOS.map((d) => (
            <button key={d} type="button" aria-pressed={dias === d} onClick={() => setDias(d)}>
              {t("est.dias", { n: d })}
            </button>
          ))}
        </div>
        {r.desde !== null ? <span className="pn-periodo">{t("est.desde", { f: fecha(r.desde) })}</span> : null}
        <Tooltip texto={t("est.soloWorkersInfo")} lado="abajo">
          <Pastilla icono={Users} tabIndex={0} className="est-solo">
            {t("est.soloWorkers")}
          </Pastilla>
        </Tooltip>
      </div>

      <div className="est-caja">
        <section className="pn-cifras est-cifras">
          <Cifra nombre={t("est.corridas")} valor={r.corridas.toLocaleString(locale())} info={t("est.corridasSub")} flecha={tendCorridas} />
          <Cifra nombre={t("est.tiempo")} valor={r.corridas ? duracion(r.tiempo_s) : "0 m"} info={t("est.tiempoSub")} flecha={tendTiempo} />
          <Cifra nombre={t("est.tokens")} valor={tokens(r.tokens)} info={t("est.tokensSub")} flecha={tendTokens} />
          <Cifra
            nombre={t("est.cache")}
            valor={
              <Anillo fraccion={r.cache} tamano={24} tono="acento" donde="lado">
                {r.cache === null ? "—" : pct(r.cache)}
              </Anillo>
            }
            info={t("est.cacheSub")}
            flecha={tendCache}
          />
        </section>
      </div>

      <div className="est-caja">
        <div className="est-par">
          <section className="pn-sec">
            <h2 className="pn-h">
              {t("est.porDia", { n: dias })}
              {r.conCompactaciones ? (
                <Tooltip texto={t("est.compactSub")}>
                  <Pastilla icono={FoldVertical} tabIndex={0} className="est-h-fin">
                    {t(r.compactaciones === 1 ? "est.compact1" : "est.compactN", { n: r.compactaciones.toLocaleString(locale()) })}
                  </Pastilla>
                </Tooltip>
              ) : null}
            </h2>
            <Barras dias={r.porDia} valor={(d) => d.n} texto={String} tip={(d) => corridas(d.n)} ahora={ahora} />
          </section>
          <Cuota q={fijo.cuota} ahora={ahora} desde={desde} />
        </div>
      </div>

      <PorProyecto partes={r.porProyecto} modelos={r.porModelo} />

      <div className="est-caja">
        <div className="est-par est-par-b">
          <CostoPorModelo dias={dias} vuelta={vuelta} alFallar={() => setAbierto(true)} />
          <Espera dias={r.porDia} />
        </div>
      </div>

      {evaluadas > 0 ? (
        <section className="pn-sec">
          <h2 className="pn-h">
            {t("est.bien")} <span className="pn-h-sub">{t("est.evaluadas", { n: evaluadas })}</span>
            <Info className="est-h-fin">{t("est.bienNota")}</Info>
          </h2>
          <div className="pn-pila" aria-hidden="true">
            <i data-b="si" style={{ flexGrow: r.bien.si }} />
            <i data-b="parcial" style={{ flexGrow: r.bien.parcial }} />
            <i data-b="no" style={{ flexGrow: r.bien.no }} />
          </div>
          <div className="pn-leyenda">
            <span data-b="si">
              {t("est.si")} <b>{r.bien.si}</b>
            </span>
            <span data-b="parcial">
              {t("est.parcial")} <b>{r.bien.parcial}</b>
            </span>
            <span data-b="no">
              {t("est.no")} <b>{r.bien.no}</b>
            </span>
            <span className="pn-tasa">{t("est.tasa", { p: pct(r.bien.si / evaluadas) })}</span>
          </div>
        </section>
      ) : null}

      <div className="est-pliegues">
        <Pliegue titulo={t("est.tokensDia")}>
          <section className="pn-sec">
            <h2 className="pn-h">{t("est.tokensDia")}</h2>
            <Barras dias={fijo.sesenta} valor={(d) => d.tokens} texto={tokens} tip={(d) => t("est.tipTokens", { t: tokens(d.tokens), c: corridas(d.n) })} ahora={ahora} />
            {desde !== null && inicioDia(desde) > fijo.sesenta[0].ts ? <div className="pn-nota">{t("est.hayDesde", { f: fecha(desde) })}</div> : null}
          </section>
        </Pliegue>
        <Pliegue titulo={t("est.masTokens")} abierto={abierto} alCambiar={setAbierto}>
          <Historial dias={dias} alReintentar={() => setVuelta((n) => n + 1)} />
        </Pliegue>
        <Sustituciones filas={datos.sustituciones.filter((s) => s.ts >= ahora - dias * 86400)} />
      </div>
    </>
  );
}

function Cifra({ nombre, valor, info, flecha }: { nombre: string; valor: ReactNode; info: string; flecha: ReactNode }) {
  return (
    <div className="pn-cifra">
      <div className="pn-h">
        {nombre}
        <Info className="est-h-fin">{info}</Info>
      </div>
      <div className="est-cifra-fila">
        <b>{valor}</b>
        {flecha}
      </div>
    </div>
  );
}

/** Cuánto subió o bajó: flecha y número (nunca sólo color); el detalle, en el tooltip. `c` es una fracción; `null`: sin con qué comparar. */
function Flecha({ c, puntos, children }: { c: number | null; puntos?: boolean; children: ReactNode }) {
  const n = c === null ? null : Math.round(c * 100);
  const texto = n === null ? "—" : puntos ? t("est.pts", { n: Math.abs(n) }) : `${Math.abs(n)} %`;
  const nombre = n === null ? t("est.tendSin") : n === 0 ? t("est.tendIgual") : t(n > 0 ? "est.tendSube" : "est.tendBaja", { v: texto });
  return (
    <Tooltip texto={<div className="est-tip">{children}</div>} lado="abajo">
      <Pastilla icono={n === null || n === 0 ? Minus : n > 0 ? ArrowUp : ArrowDown} role="img" aria-label={nombre} tabIndex={0}>
        {texto}
      </Pastilla>
    </Tooltip>
  );
}

/**
 * Barras verticales finas a todo el ancho: el número arriba y el día abajo,
 * visibles sin hover cuando entran (`etiquetas`); el detalle, en el tip.
 */
/** Cuánto esperaron las corridas para arrancar: una barrita por día (el promedio, con su cifra) y el máximo del período arriba. */
function Espera({ dias }: { dias: Dia[] }) {
  const con = dias.filter((d) => d.espera.n > 0);
  const tope = Math.max(1, ...con.map((d) => d.espera.prom));
  const e = etiquetas(dias.length);
  const detalle = (d: Dia) =>
    d.espera.n
      ? t("est.esperaTip", { d: fecha(d.ts), p: esperaTexto(d.espera.prom), m: esperaTexto(d.espera.max), c: corridas(d.espera.n) })
      : t("est.esperaNada", { d: fecha(d.ts) });
  return (
    <section className="pn-sec">
      <h2 className="pn-h">
        {t("est.espera")}
        <Info>{t("est.esperaInfo")}</Info>
        {con.length ? <span className="pn-h-sub est-h-fin">{t("est.esperaTope", { m: esperaTexto(Math.max(...con.map((d) => d.espera.max))) })}</span> : null}
      </h2>
      {con.length ? (
        <ul className="est-cola" data-denso={e.numero === "todas" && dias.length <= 14 ? undefined : ""}>
          {dias.map((d, i) => (
            <li key={d.ts} tabIndex={0} data-tip={detalle(d)} aria-label={detalle(d)}>
              <span className="est-cola-num">{dias.length <= 14 && d.espera.n ? esperaTexto(d.espera.prom) : ""}</span>
              <span className="est-cola-riel">
                {d.espera.n ? <i style={{ transform: `scaleY(${Math.max(0.04, d.espera.prom / tope)})` }} /> : null}
              </span>
              <span className="est-cola-dia">
                {dias.length <= 14 ? diaSemana(new Date(d.ts * 1000)) : i === 0 || i === dias.length - 1 ? diaMes(d.ts) : ""}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <div className="pn-nota">{t("est.esperaSin")}</div>
      )}
    </section>
  );
}

function Barras({
  dias,
  valor,
  texto,
  tip,
  ahora,
}: {
  dias: Dia[];
  valor: (d: Dia) => number;
  texto: (n: number) => string;
  tip: (d: Dia) => string;
  ahora: number;
}) {
  const e = etiquetas(dias.length);
  const vs = dias.map(valor);
  const tope = Math.max(1, ...vs);
  const maximo = vs.indexOf(Math.max(...vs));
  const ultimo = dias.length - 1;
  return (
    <div className="pn-barras" data-denso={e.dia === "lunes" ? "" : undefined} style={{ gridTemplateColumns: `repeat(${dias.length}, minmax(0, 1fr))` }}>
      {dias.map((d, i) => {
        const v = vs[i];
        const f = new Date(d.ts * 1000);
        // En 60 días: el máximo y hoy, salvo que estén tan cerca que se pisen (gana el máximo).
        const numero = e.numero === "todas" || (v > 0 && (i === maximo || (i === ultimo && ultimo - maximo >= 6)));
        const dia =
          i === ultimo && e.dia !== "corto"
            ? t("est.hoy")
            : e.dia === "largo"
              ? `${diaSemana(f)} ${f.getDate()}`
              : e.dia === "corto"
                ? String(f.getDate())
                : f.getDay() === 1
                  ? diaMes(d.ts)
                  : "";
        return (
          <div key={d.ts} className="pn-b" data-tip={`${fecha(d.ts)} · ${tip(d)}`} data-hoy={d.ts > ahora - 86400 ? "" : undefined}>
            <span className="pn-b-num" data-cero={v === 0 ? "" : undefined}>
              {numero ? texto(v) : ""}
            </span>
            <div className="pn-b-riel">
              <i style={{ transform: `scaleY(${v / tope})` }} />
            </div>
            <span className="pn-b-dia" data-lunes={f.getDay() === 1 ? "" : undefined}>
              {dia}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** La cuota de la cuenta: dos anillos con la hora en que se renueva. La tarjeta entera abre Ajustes > Plan y cupos. */
function Cuota({ q, ahora, desde }: { q: ReturnType<typeof cuota>; ahora: number; desde: number | null }) {
  return (
    <section className="pn-sec est-cupo">
      <h2 className="pn-h">
        <button type="button" className="est-cupo-abre" aria-label={t("est.cuotaVer")} onClick={() => abrirAjustes("cupos")}>
          {t("est.cuota")}
          <ChevronRight size={14} strokeWidth={2} aria-hidden />
        </button>
        <Info className="est-h-fin">
          <div className="est-tip-lista">
            <p>{t("est.cuotaSub")}</p>
            {q === null ? (
              <p>{t("est.sinHistorial")}</p>
            ) : (
              <>
                {q.semVencida ? (
                  <p>{t("est.renovoSin", { c: cuando(q.ultima.sem_reset, ahora) })}</p>
                ) : (
                  <p>
                    {t("est.workersSemana", { c: corridas(q.workers.n), t: tokens(q.workers.tokens) })}
                    {desde !== null && desde > q.ultima.sem_reset - 7 * 86400 ? t("est.arranca", { f: fecha(desde) }) : ""}
                  </p>
                )}
                <p>{t("est.cuotaTip")}</p>
                <p>
                  {q.anteriores.length
                    ? q.anteriores.slice(0, 6).map((s) => `${t("est.cerro", { f: fecha(s.reset) })}: ${s.sem} %`).join(" · ")
                    : t("est.seJunta", { c: cuando(q.desde, ahora) })}
                </p>
              </>
            )}
          </div>
        </Info>
      </h2>
      {q === null ? (
        <div className="pn-aviso">{t("est.sinCupo")}</div>
      ) : (
        <div className="est-anillos">
          <AnilloCupo
            nombre={t("est.semanal")}
            valor={q.semVencida ? null : q.ultima.sem}
            vencido={q.semVencida}
            hora={cuando(q.ultima.sem_reset, ahora)}
          />
          <AnilloCupo nombre={t("est.5h")} valor={q.h5Vencida ? null : q.ultima.h5} vencido={q.h5Vencida} hora={cuando(q.ultima.h5_reset, ahora)} />
        </div>
      )}
    </section>
  );
}

function AnilloCupo({ nombre, valor, vencido, hora }: { nombre: string; valor: number | null; vencido: boolean; hora: string }) {
  return (
    <div className="est-anillo">
      <Anillo fraccion={valor === null ? null : valor / 100} tamano={40}>
        {valor === null ? "—" : `${valor} %`}
      </Anillo>
      <span className="est-anillo-nom">{nombre}</span>
      <span className="est-anillo-hora">
        {vencido ? (
          t("est.renovo", { c: hora })
        ) : (
          <>
            <RefreshCw size={12} strokeWidth={2} role="img" aria-label={t("est.seRenueva")} />
            {hora}
          </>
        )}
      </span>
    </div>
  );
}

function Pliegue({ titulo, contador, abierto, alCambiar, children }: { titulo: string; contador?: number; abierto?: boolean; alCambiar?: (v: boolean) => void; children: ReactNode }) {
  return (
    <details className="est-pliegue" open={abierto} onToggle={alCambiar ? (e) => alCambiar(e.currentTarget.open) : undefined}>
      <summary>
        {titulo}
        {contador !== undefined ? <b>{contador}</b> : null}
        <ChevronRight size={14} strokeWidth={2} aria-hidden />
      </summary>
      <div className="est-pliegue-cuerpo">{children}</div>
    </details>
  );
}

/** Los `-m claude-*` que pa pasó solo a agy porque allá había más cupo libre, contados por modelo de origen y de destino. */
function Sustituciones({ filas }: { filas: Sustitucion[] }) {
  if (!filas.length) return null;
  const cuenta = new Map<string, { de: string; a: string; n: number }>();
  for (const s of filas) {
    const k = `${s.de}\u0000${s.a}`;
    const x = cuenta.get(k);
    if (x) x.n++;
    else cuenta.set(k, { de: s.de, a: s.a, n: 1 });
  }
  const partes = [...cuenta.values()].sort((x, y) => y.n - x.n);
  return (
    <Pliegue titulo={t("est.sustituciones")} contador={filas.length}>
      <section className="pn-sec">
        <h2 className="pn-h">
          {t("est.sustitucionesSub")}
          <Info className="est-h-fin">{t("est.sustitucionesNota")}</Info>
        </h2>
        {partes.map((p) => (
          <div key={`${p.de}→${p.a}`} className="pn-parte est-paso" data-tip={t("est.sustitucion", { de: p.de, a: p.a })}>
            <span className="pn-parte-n">{t("est.sustitucion", { de: nombreLindo(p.de), a: nombreLindo(p.a) })}</span>
            <span className="pn-num">{p.n}</span>
          </div>
        ))}
      </section>
    </Pliegue>
  );
}

/** Cuántos proyectos como mucho; lo demás se junta en "otros". */
const TOPE = 8;

function PorProyecto({ partes, modelos: porModelo }: { partes: ReturnType<typeof resumir>["porProyecto"]; modelos: ReturnType<typeof resumir>["porModelo"] }) {
  const nombreProy = useNombreProyecto();
  const filas = partes.slice(0, TOPE);
  const resto = partes.slice(TOPE);
  if (resto.length) {
    const modelos = { Opus: 0, Sonnet: 0, Fable: 0, otro: 0 };
    for (const p of resto) for (const f of FAMILIAS) modelos[f] += p.modelos[f];
    filas.push({
      nombre: t("est.otros", { n: resto.length }),
      n: resto.reduce((s, p) => s + p.n, 0),
      tokens: resto.reduce((s, p) => s + p.tokens, 0),
      modelos,
    });
  }
  const tope = Math.max(1, ...filas.map((p) => p.tokens));
  const total = porModelo.reduce((s, p) => s + p.tokens, 0);
  const mezcla = (p: (typeof filas)[number]) =>
    FAMILIAS.filter((f) => p.modelos[f] > 0)
      .map((f) => `${familia(f)} ${p.tokens ? pct(p.modelos[f] / p.tokens) : "—"}`)
      .join(" · ");
  return (
    <section className="pn-sec">
      <h2 className="pn-h est-h-leyenda">
        {t("est.porProyecto")}
        <Info>{t("est.porProyectoSub")}</Info>
        <span className="pn-leyenda est-h-fin">
          {porModelo.map((p) => (
            <Tooltip key={p.familia} texto={t("est.porModeloTip", { t: tokens(p.tokens), c: corridas(p.n) })}>
              <span data-m={p.familia} tabIndex={0}>
                {familia(p.familia)} <b>{total ? pct(p.tokens / total) : "—"}</b>
              </span>
            </Tooltip>
          ))}
        </span>
      </h2>
      {filas.length === 0 ? <div className="pn-aviso">{t("est.sinPeriodo")}</div> : null}
      {filas.map((p) => (
        <div key={p.nombre} className="pn-parte">
          <span className="pn-parte-n">{nombreProy(p.nombre)}</span>
          <Tooltip texto={mezcla(p)}>
            <div className="pn-apilada" role="img" aria-label={mezcla(p)} tabIndex={0}>
              <div className="pn-pila pn-pila-m" style={{ width: `${(p.tokens / tope) * 100}%` }}>
                {FAMILIAS.filter((f) => p.modelos[f] > 0).map((f) => (
                  <i key={f} data-m={f} style={{ flexGrow: p.modelos[f] }} />
                ))}
              </div>
            </div>
          </Tooltip>
          <Pastilla icono={Play} role="img" aria-label={corridas(p.n)} className="est-n">
            {p.n}
          </Pastilla>
          <span className="pn-num pn-tok">{tokens(p.tokens)}</span>
        </div>
      ))}
    </section>
  );
}
