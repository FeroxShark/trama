// El panel «Tus suscripciones», sin React: de las columnas de la tira (suscripciones-tira.ts) y los renglones de cada motor
// (cupos-riel-logica.ts) a una fila por suscripción con sus ventanas, si alcanza a este ritmo, sus límites de adentro y sus otras cuentas.
// «Alcanza» sale de la cuenta que Trama ya hacía con la semana (`estadoAnillo`); las 5 horas no se proyectan. Nada se inventa: lo que no
// informa uso lo dice. No hay casos por proveedor: lo propio de cada uno está en datos/proveedores.ts.
// Puro: lo prueba `tests/panel-suscripciones.test.ts`.
import { diaSemana, locale, t } from "../i18n/index.ts";
import type { Reinicios } from "../datos/contrato.ts";
import { entradaDe, marcaDe } from "../datos/proveedores.ts";
import { cuandoFuturo } from "../tiempo.ts";
import { AMBAR_DESDE, estadoAnillo, nivelCupo, nombreVentanaRiel, type BloqueRiel, type FilaVentana, type LineaRiel } from "./cupos-riel-logica.ts";
import { cifraTira, type SuscripcionTira } from "./suscripciones-tira.ts";

/** `bien`, `justa` (queda poco o no llega), `agotada`, `sin` (sin lectura) o `libre` (sin tope publicado). Va siempre con su palabra; el ícono lo pone la vista. */
export type TonoPanel = "bien" | "justa" | "agotada" | "sin" | "libre";

export type MedidorPanel = FilaVentana & { nivel?: "ambar" | "rojo"; ts: number };
export type RenglonPanel = { clave: string; nombre: string; texto: string; tono: TonoPanel; cuenta?: { proveedor: string; id: string } };

export type FilaPanel = {
  proveedor: string;
  nombre: string;
  /** El número de la fila cerrada, el mismo de la tira; `null`: no hay porcentaje. */
  cifra: string | null;
  /** De qué grupo son las ventanas grandes («Gemini»), sólo si la suscripción trae otros. */
  principal: string | null;
  medidores: MedidorPanel[];
  /** El renglón de abajo del nombre; `tono` puede ser `agotada` por un límite de adentro aunque la suscripción siga. */
  corto: { texto: string; tono: TonoPanel };
  /** La frase del ritmo, con la fila abierta. */
  largo: { texto: string; tono: TonoPanel } | null;
  adentro: RenglonPanel[];
  /** El proveedor llenó el cupo antes de hora: un renglón por regalo vigente. */
  regalos: RenglonPanel[];
  /** Reinicios guardados, con la frase de abajo (`null`: no se sabe por qué no se pueden canjear). */
  guardados: { renglon: RenglonPanel; nota: string | null }[];
  otras: RenglonPanel[];
  /** La cuenta que se está mostrando, para «En uso» / «Usar en nuevos». */
  cuenta: { proveedor: string; id: string };
};

const SEMANA_S = 7 * 24 * 3600;
const DIA_S = 24 * 3600;

/** «hoy», «mañana», «el domingo» o, a más de una semana, «el 2 nov». */
export function diaDicho(epoch: number, ahora: number): string {
  const medianoche = (s: number) => new Date(s * 1000).setHours(0, 0, 0, 0) / 1000;
  const dias = Math.round((medianoche(epoch) - medianoche(ahora)) / DIA_S);
  if (dias <= 0) return t("susc.hoy");
  if (dias === 1) return t("susc.manana");
  const f = new Date(epoch * 1000);
  return t("susc.elDia", { dia: dias < 7 ? diaSemana(f, true) : f.toLocaleDateString(locale(), { day: "numeric", month: "short" }).replace(/\./g, "").replace(/ de /g, " ") });
}

const sinCupoHasta = (hasta: number | null, ahora: number) =>
  hasta ? t("riel.sinCupoVuelve", { vuelve: t("cu.w.vuelve", { cuando: cuandoFuturo(hasta, ahora) }) }) : t("cupos.sinCupo");

/** Hasta cuándo dura un regalo, con el día entero: «hoy, 19:30», «mañana, 19:30» o «el sábado 26, 19:30». */
export function hastaDicho(epoch: number, ahora: number): string {
  const f = new Date(epoch * 1000);
  const corto = diaDicho(epoch, ahora);
  const dia = corto === t("susc.hoy") || corto === t("susc.manana") ? corto : t("susc.elDiaNum", { dia: diaSemana(f, true), n: f.getDate() });
  return t("susc.usaloHasta", { dia, hora: [f.getHours(), f.getMinutes()].map((n) => String(n).padStart(2, "0")).join(":") });
}

/** Los regalos vigentes y los reinicios guardados de los renglones de una suscripción. Con más de uno, cada nombre dice de qué grupo es. */
export function reiniciosPanel(proveedor: string, lineas: readonly (Reinicios & { clave: string; nombre: string })[], ahora: number): Pick<FilaPanel, "regalos" | "guardados"> {
  const quien = marcaDe(proveedor);
  const conRegalo = lineas.filter((l) => l.regalo && l.regalo.vence > ahora);
  const conGuardados = lineas.filter((l) => l.guardados);
  const nombrar = (base: string, l: { nombre: string }, cuantos: number) => (cuantos > 1 ? `${base} (${l.nombre})` : base);
  return {
    regalos: conRegalo.map((l): RenglonPanel => ({ clave: l.clave, nombre: nombrar(t("susc.regaloDe", { quien }), l, conRegalo.length), texto: hastaDicho(l.regalo!.vence, ahora), tono: "bien" })),
    guardados: conGuardados.map((l) => {
      const g = l.guardados!;
      const nota = g.canjeables > 0 ? t("susc.canjear") : g.motivo === "poco-uso" ? t("susc.pocoUso") : g.motivo === "solo-titular" ? t("susc.soloTitular") : null;
      const texto = g.quedan === 1 ? t("susc.queda1") : t("susc.quedanN", { n: g.quedan });
      return { renglon: { clave: l.clave, nombre: nombrar(t("susc.guardados"), l, conGuardados.length), texto, tono: "bien" }, nota };
    }),
  };
}

/** Lo que dice debajo de una ventana: cuándo vuelve, con la advertencia si queda poco o se acabó. Con 0 % no hay nada que esperar: «sin usar». */
export function notaVentana(v: FilaVentana, ahora: number): string {
  if (v.noAplica) return t("cu.w.noAplicaCorto");
  if (v.pct === null) return t("riel.sinDato");
  if (v.pct >= 100) return sinCupoHasta(v.hasta, ahora);
  if (v.pct <= 0) return t("susc.sinUsar");
  const vuelve = v.hasta ? t("cu.w.vuelve", { cuando: cuandoFuturo(v.hasta, ahora) }) : null;
  if (v.pct >= AMBAR_DESDE) return vuelve ? t("riel.quedaPoco", { vuelve }) : t("cupos.pocoCupo");
  return vuelve ?? t("cupos.sinHora");
}

/** Un límite de adentro o una cuenta más en un renglón de letra chica: cuánto se usó de cada ventana y cuándo vuelve, sin barra. */
export function renglonDe(l: LineaRiel, ahora: number): RenglonPanel {
  const base = { clave: l.clave, nombre: l.nombre, ...(l.cuenta ? { cuenta: l.cuenta } : null) };
  const ventanas = l.ventanas ?? [];
  const llenas = ventanas.filter((v) => (v.pct ?? 0) >= 100);
  if (l.estado === "lleno" || l.estado === "marcado" || llenas.length)
    return { ...base, texto: sinCupoHasta(l.vuelve ?? (Math.max(0, ...llenas.map((v) => v.hasta)) || null), ahora), tono: "agotada" };
  const medidas = ventanas.filter((v) => v.pct !== null);
  if (medidas.length) {
    const peor = medidas.reduce((a, b) => (b.pct! > a.pct! ? b : a));
    const usado = medidas.length === 1 && peor.clave === "7d" ? t("susc.deSuSemana", { pct: Math.round(peor.pct!) }) : medidas.map((v) => t("susc.ventanaPct", { ventana: v.nombre, pct: Math.round(v.pct!) })).join(", ");
    const vuelve = peor.pct! > 0 && peor.hasta ? t("cu.w.vuelve", { cuando: cuandoFuturo(peor.hasta, ahora) }) : null;
    const poco = peor.pct! >= AMBAR_DESDE;
    return { ...base, texto: [usado, poco ? t("cupos.pocoCupo") : null, vuelve].filter(Boolean).join(", "), tono: poco ? "justa" : "bien" };
  }
  if (l.gratis) return { ...base, texto: `${t("riel.gratis")}, ${t("riel.sinLimiteConocido")}`, tono: "libre" };
  if (l.pedidos !== undefined) return { ...base, texto: t("riel.pedidos", { n: l.pedidos.toLocaleString() }), tono: "libre" };
  return { ...base, texto: l.sinLimite ? t("riel.sinLimite") : t("susc.sinLectura").toLowerCase(), tono: "sin" };
}

/** Si alcanza: el renglón corto y la frase larga, de las ventanas generales. */
export function alcanza(m: SuscripcionTira, medidores: readonly MedidorPanel[], ahora: number, pedidos?: number): Pick<FilaPanel, "corto" | "largo"> {
  const uno = (tono: TonoPanel, corto: string, largo: string | null) => ({ corto: { texto: corto, tono }, largo: largo ? { texto: largo, tono } : null });
  if (!m.manda) {
    if (m.libre) return uno("libre", t("susc.gratis"), pedidos ? t("susc.gratisPedidos", { n: pedidos.toLocaleString() }) : t("susc.gratisQue"));
    return entradaDe(m.proveedor).noInforma ? uno("sin", t("susc.noInforma"), t("susc.noInformaQue")) : uno("sin", t("susc.sinLectura"), t("susc.sinLecturaQue"));
  }
  const conPct = medidores.filter((v) => v.pct !== null);
  const sem = conPct.find((v) => v.clave === "7d");
  const llenas = conPct.filter((v) => v.pct! >= 100);
  if (llenas.length || m.aviso === "rojo") {
    const hasta = Math.max(0, m.sinCupo[0]?.hasta ?? 0, ...llenas.map((v) => v.hasta)) || null;
    const queda = sem && sem.pct! < 100 && llenas.length ? t("susc.quedaSemana", { pct: Math.round(100 - sem.pct!) }) : null;
    return uno("agotada", capital(sinCupoHasta(hasta, ahora)), queda);
  }
  const corta = conPct.find((v) => v !== sem && v.pct! >= AMBAR_DESDE);
  if (!sem || !sem.hasta) {
    const v = corta ?? sem ?? conPct[0]!;
    return uno((v.pct ?? 0) >= AMBAR_DESDE ? "justa" : "bien", capital(`${v.nombre}: ${notaVentana(v, ahora)}`), null);
  }
  const dia = diaDicho(sem.hasta, ahora);
  if (sem.pct === 0) return uno("bien", t("susc.sinUsarSemana"), t("susc.entera"));
  const { seAcabaEn, esperado } = estadoAnillo(sem, ahora, true);
  if (seAcabaEn !== null)
    return uno("justa", t("susc.noLlega", { dia: diaDicho(ahora + seAcabaEn, ahora) }), t("susc.noLlegaQue", { cuando: cuandoFuturo(ahora + seAcabaEn, ahora), vuelve: cuandoFuturo(sem.hasta, ahora) }));
  const pasado = (ahora - (sem.hasta - SEMANA_S)) / SEMANA_S;
  const sobra = Math.round(100 - sem.pct! / (esperado ?? 1));
  // Recién empezada la semana, «a este ritmo» no dice nada todavía.
  const largo = pasado < 0.1 ? t("susc.recien") : sobra > 2 ? t("susc.sobra", { dia, pct: sobra }) : t("susc.justo", { dia });
  if (corta) return uno("justa", t("susc.pocas5h", { vuelve: notaVentana({ ...corta, pct: 1 }, ahora) }), largo);
  if (sem.pct! >= AMBAR_DESDE) return uno("justa", t("susc.quedaPoco", { dia }), largo);
  return uno("bien", t("susc.alcanza", { dia }), largo);
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Sin la `:` del final con que la tira nombra a una suscripción sin grupos. */
const claveLinea = (c: string) => c.replace(/:$/, "");

/**
 * Las filas del panel, en el orden de la tira. `modelos` y `otrasClaude`: los límites por modelo y las demás cuentas de Claude (llegan aparte de
 * `bloques`, que son los otros motores). `cuentaClaude`: la que muestra la tira.
 */
export function filasPanel(
  tira: readonly SuscripcionTira[],
  bloques: readonly BloqueRiel[],
  claude: Reinicios & { cuenta: string; modelos: readonly LineaRiel[]; otras: readonly LineaRiel[] },
  ahora: number,
): FilaPanel[] {
  return tira.map((m) => {
    const lineas = bloques.find((b) => b.proveedor === m.proveedor)?.lineas ?? [];
    const esDe = (l: LineaRiel) => l.clave === m.id || l.clave.startsWith(`${m.id}:`);
    const propias = lineas.filter(esDe);
    const general = propias.find((l) => l.clave === claveLinea(m.col.clave));
    const ventanas: (FilaVentana & { ts: number })[] =
      m.proveedor === "claude"
        ? ([["5h", m.col.h5], ["7d", m.col.sem]] as const).flatMap(([id, v]) => (v ? [{ clave: id, nombre: nombreVentanaRiel(id, true), pct: v.pct, hasta: v.hasta, ts: v.ts }] : []))
        : (general?.ventanas ?? []).map((v) => ({ ...v, ts: m.manda?.ts ?? 0 }));
    const medidores = (m.manda ? ventanas : []).map((v): MedidorPanel => {
      const nivel = nivelCupo(v.pct) ?? (v.clave === "7d" && estadoAnillo(v, ahora, true).seAcabaEn !== null ? "ambar" : undefined);
      return { ...v, ...(nivel ? { nivel } : null) };
    });
    const adentro = (m.proveedor === "claude" ? claude.modelos : propias.filter((l) => l !== general)).map((l) => {
      const { cuenta: _, ...r } = renglonDe(l, ahora);
      return r;
    });
    const otras = (m.proveedor === "claude" ? claude.otras : lineas.filter((l) => !esDe(l))).map((l) => renglonDe(l, ahora));
    const { corto, largo } = alcanza(m, medidores, ahora, general?.pedidos);
    const llenos = adentro.filter((x) => x.tono === "agotada").map((x) => x.nombre);
    return {
      proveedor: m.proveedor,
      nombre: m.largo,
      cifra: m.manda ? cifraTira(m) : null,
      principal: adentro.length && m.proveedor !== "claude" && general && medidores.length ? general.nombre : null,
      medidores,
      corto: llenos.length && corto.tono !== "agotada" ? { texto: t("susc.adentroSin", { nombres: llenos.join(", ") }), tono: "agotada" } : corto,
      largo,
      adentro,
      ...reiniciosPanel(m.proveedor, m.proveedor === "claude" ? [{ ...claude, clave: "claude", nombre: m.nombre }] : propias, ahora),
      otras,
      cuenta: { proveedor: m.proveedor, id: m.proveedor === "claude" ? claude.cuenta : (general?.cuenta?.id ?? propias[0]?.cuenta?.id ?? m.id) },
    };
  });
}
