// Lo que pasa en cada líder de la app mientras responde y todavía no está en su
// transcript: lo que el usuario le mandó, los mensajes que ya cerró y el texto que
// va llegando (deltas del stream). Vive fuera de la vista: cambiar de hilo y
// volver no pierde la respuesta a medias. Cuando el transcript ya lo tiene
// (`confirmar`), se suelta. Los avisos a la vista se juntan por frame.
// También qué está haciendo (el indicador del chat y de su fila) y los avisos
// en línea del turno (reintentos, límite, errores; src/hilo/avisos.ts).
// Y (B13) su modo de permisos, los pedidos de permiso sin contestar (el plan de
// ExitPlanMode) y los slash commands que dijo la sesión (el menú de "/").
// Y la cola (electron/cola.ts, espejada en src/hilo/cola.ts): lo que el usuario manda con el líder a
// mitad de un turno espera en el main y sale al quedar libre; acá llega lo que salió.
import { useCallback, useSyncExternalStore } from "react";
import type { ComandoClaude, Estilos, EventoLider, HaceLider, Herramienta, Mensaje } from "../datos/contrato";
import { fuente } from "../datos/fuente";
import { main } from "../puente";
import { enElCuadro } from "../cuadro";
import { sinReintento, sumarAviso, type AvisoVisto } from "./avisos";
import type { Compactado } from "./cerebro/prensa-logica.ts";
import { avanzar, mismo, sinNovedades, ultimaLinea, type Paralela, type Paso, type Salida } from "./actividad-logica";
import { medirRitmo } from "./reacciones-logica";
import { lineaDeTiempo, paralelasDe, type LineaTiempo } from "./linea-tiempo";
import { crearEspejo, type AvisoCola, type Encolado } from "./cola";
import { HERRAMIENTA_PREGUNTAS } from "./preguntas-logica";
import { aplicarTrabajo, sinTrabajo, type MemoriaTrabajo } from "./trabajando";

/** El indicador: el mismo objeto mientras no cambie (la fila se suscribe sólo a esto). */
export type Indicador = {
  /** `null`: quieto. */
  hace: HaceLider | null;
  /** Desde cuándo responde (epoch s). */
  desde: number | null;
  /** Tokens de salida del turno, sumando todos sus mensajes. */
  salida: number;
  /** Desde cuándo hace esto que hace (ms): lo que tarda un razonamiento. */
  inicio: number;
  /** Los últimos pasos del turno, el más reciente primero (la tarjeta de src/hilo/Actividad.tsx muestra los dos de atrás). */
  pasos: Paso[];
  /** Cuántos pasos lleva el turno (`pasos` guarda los últimos). */
  pasosN: number;
};

/**
 * Cómo cerró el último turno, para que la tarjeta se pliegue (`listo`, `parado`) o quede abierta con el error (`error`): lo último que hizo,
 * cuánto tardó y lo que contó. Vive hasta que empieza otro turno; un reinicio de la vista lo olvida, como los avisos.
 */
export type FinTurno = {
  estado: "listo" | "parado" | "error";
  /** La última herramienta del turno (si usó alguna). */
  hace: HaceLider | null;
  /** Cuánto duró (s), si se sabe. */
  dura: number | null;
  pasos: Paso[];
  pasosN: number;
  tokens: number;
  salida: Salida | null;
};

export type EnCurso = {
  /** Cuántos mensajes tenía el transcript cuando empezó esta tanda. */
  base: number;
  /**
   * `base` salió de esta vista (mandó el mensaje o leyó el transcript que cubre la tanda). Un turno que ya corría al abrir la ventana
   * (recargada, o lo mandó otra máquina) no lo sabe: ahí `base` vale 0 y no sirve para cortar el transcript.
   */
  baseSabida: boolean;
  /** Lo de esta tanda (`i` desde 0: la vista los corre después del transcript). */
  tanda: Mensaje[];
  /**
   * Dónde empieza en la tanda el turno en curso: lo de antes es de turnos que
   * ya terminaron (un mensaje de la cola salió antes de releer el transcript).
   */
  turno: number;
  /** El texto que va llegando, todavía sin mensaje entero. */
  parcial: string;
  /** El razonamiento que va llegando, todavía sin mensaje entero (se ve plegado: src/hilo/Turno.tsx). */
  pensando: string;
  /**
   * Este líder deja ver su razonamiento (llegó un `pensamiento` o un mensaje con `pensado`): Gemini lo trae, Claude no. Una vez
   * visto no se olvida: la tarjeta y el turno muestran el razonamiento y los comandos en vez de la frase tierna.
   */
  razona: boolean;
  /** Desde cuándo responde (epoch s), o `null`. */
  desde: number | null;
  ocupado: boolean | null;
  ind: Indicador;
  /** Los tokens de salida de los mensajes ya cerrados del turno y los del que corre. */
  tok: { previos: number; actual: number };
  /** Los avisos del último turno (se van al mandar otra cosa). */
  avisos: AvisoVisto[];
  /** Se pidió Parar: el error con que termina el turno no es un error. */
  parando: boolean;
  /** Sube con cada `fin`: la vista relee el transcript. */
  fines: number;
  /** Sube cuando arranca un turno que se mandó desde otro lado: su pedido está sólo en el transcript y la vista lo relee. */
  releer: number;
  /** Sube con cada `puntos`: la foto de «después» de un turno quedó lista y la vista relee los puntos de control. */
  puntos: number;
  /** El modo de permisos que dijo el stream (o el que se pidió, mientras llega); `null`: el de la lista. */
  modo: string | null;
  /** Los pedidos de permiso sin contestar, en orden. */
  pide: Pedido[];
  /** Mensajes de "Mandar ya" que el `claude` todavía no entregó al modelo (esperan a que termine el paso en curso). */
  directos: number;
  /** Cuándo (ms) llegó lo último del turno: salida, tokens, texto o un paso nuevo. De acá sale "Sin novedades". */
  novedad: number;
  /** Cuándo (ms) empezó el mensaje que corre y los tokens por segundo del último que se pudo medir. */
  tokDesde: number;
  ritmo: number | null;
  /** La última línea de lo que devolvió el último comando (`null`: todavía no volvió; se borra al empezar otra herramienta). */
  salida: Salida | null;
  /** Resultados que llegaron para llamadas que ya estaban en el transcript (p. ej. tras recargar la ventana a mitad de turno). */
  resultados: Record<string, NonNullable<Herramienta["resultado"]>>;
  /** Cómo cerró el último turno (`null`: está en curso o todavía no hubo). */
  fin: FinTurno | null;
  /** La última compactación que se vio terminar en esta ventana (`null`: ninguna). */
  compactado: Compactado | null;
  /** Cuándo terminó el último turno (epoch ms), para «Listo, ya está todo» y «hace X». */
  finMs: number | null;
  /** Lo que el modelo escribió y la salida de sus comandos en el turno (se vuelve a `sinTrabajo` en cada turno). */
  trabajo: MemoriaTrabajo;
};

export type Pedido = Omit<Extract<EventoLider, { tipo: "permiso" }>, "tipo">;

const QUIETO: Indicador = { hace: null, desde: null, salida: 0, inicio: 0, pasos: [], pasosN: 0 };
const VACIO: EnCurso = {
  base: 0,
  baseSabida: false,
  tanda: [],
  turno: 0,
  parcial: "",
  pensando: "",
  razona: false,
  desde: null,
  ocupado: null,
  ind: QUIETO,
  tok: { previos: 0, actual: 0 },
  avisos: [],
  parando: false,
  fines: 0,
  releer: 0,
  puntos: 0,
  modo: null,
  pide: [],
  directos: 0,
  novedad: 0,
  tokDesde: 0,
  ritmo: null,
  salida: null,
  resultados: {},
  fin: null,
  compactado: null,
  finMs: null,
  trabajo: sinTrabajo,
};

const estados = new Map<string, EnCurso>();
const oyentes = new Map<string, Set<() => void>>();
const sucios = new Set<string>();

const ahora = () => Math.floor(Date.now() / 1000);

/** Los oyentes de lo que cambió, una vez por cuadro: el del latido si cae pronto (src/cuadro.ts), así el texto que llega no suma cuadros. */
function avisarSucios() {
  const ss = [...sucios];
  sucios.clear();
  for (const s of ss) oyentes.get(s)?.forEach((f) => f());
}

function avisar(sid: string) {
  sucios.add(sid);
  enElCuadro(avisarSucios);
}

function cambiar(sid: string, f: (e: EnCurso) => EnCurso) {
  estados.set(sid, f(estados.get(sid) ?? VACIO));
  avisar(sid);
}

/** El indicador con lo que cambió (el mismo objeto si no cambió nada). */
function conInd(e: EnCurso, c: Partial<Pick<Indicador, "hace" | "desde" | "salida">>): EnCurso {
  const i = { ...e.ind, ...c };
  // Lo que hace y sus pasos van juntos (src/hilo/actividad-logica.ts): un turno nuevo o uno que terminó los borra.
  if (c.hace !== undefined && c.hace !== e.ind.hace) {
    const s = avanzar({ hace: e.ind.hace, inicio: e.ind.inicio, pasos: e.ind.pasos, n: e.ind.pasosN }, c.hace, Date.now());
    i.inicio = s.inicio;
    i.pasos = s.pasos;
    i.pasosN = s.n;
  }
  if (i.hace === e.ind.hace && i.desde === e.ind.desde && i.salida === e.ind.salida && i.pasos === e.ind.pasos && i.pasosN === e.ind.pasosN) return e;
  return { ...e, ind: i.hace === null && i.desde === null && i.salida === 0 ? QUIETO : i };
}

const msj = (e: EnCurso, m: Omit<Mensaje, "i">): Mensaje => ({ ...m, i: e.tanda.length });

/** Cuántas veces cambiaron los pedidos de un líder por el stream: una lista pedida antes de un cambio ya es vieja. */
const vueltasPedidos = new Map<string, number>();
const MUEVE_PEDIDOS = new Set<EventoLider["tipo"]>(["permiso", "permisoFuera", "fin", "salio"]);

/** Cuántas veces cambió cada parte del turno por acá: de una foto pedida antes de un cambio, esa parte ya es vieja. */
type Marcas = { turno: number; hace: number; trabajo: number };
const marcas = new Map<string, Marcas>();
const marcar = (sid: string, que: keyof Marcas) => {
  const m = marcaDe(sid);
  marcas.set(sid, { ...m, [que]: m[que] + 1 });
};
const marcaDe = (sid: string): Marcas => marcas.get(sid) ?? { turno: 0, hace: 0, trabajo: 0 };
const MARCA: Partial<Record<EventoLider["tipo"], keyof Marcas>> = { estado: "turno", fin: "turno", salio: "turno", hace: "hace", escribe: "trabajo", salida: "trabajo" };

/**
 * Por dónde va el turno según el motor (`lider:foto`). Los avisos que no llegaron (se entró a mitad de un turno, se recargó la página,
 * el celular la durmió, se cortó otra máquina) se reponen con esto y de ahí sigue en vivo. Lo que el stream movió mientras la foto
 * viajaba le gana. Un motor viejo no la tiene: queda como estaba.
 */
export async function ponerFoto(sid: string): Promise<void> {
  if (!sid) return;
  const antes = marcaDe(sid);
  const f = await fuente.liderFoto(sid).catch(() => null);
  const ya = marcaDe(sid);
  if (!f || ya.turno !== antes.turno) return;
  cambiar(sid, (e) => {
    if (!f.ocupado) {
      // Terminó mientras no se oía: se cierra como con su `fin`. Quien nunca lo vio trabajar no tiene nada que corregir.
      if (!e.ocupado) return e;
      return conInd({ ...e, ocupado: false, desde: null, parcial: "", pensando: "", parando: false, fines: e.fines + 1, pide: sueltas(e.pide), directos: 0, fin: cierre(e, false), finMs: Date.now(), salida: null }, { hace: null, desde: null });
    }
    const desde = f.desde ?? e.desde ?? ahora();
    const dicho = ya.hace === antes.hace && f.hace ? f.hace : e.ind.hace;
    const hace: HaceLider = dicho && !(e.ind.hace && JSON.stringify(dicho) === JSON.stringify(e.ind.hace)) ? dicho : (e.ind.hace ?? { que: "pidiendo", nombre: null, detalle: null });
    const trabajo = ya.trabajo === antes.trabajo && f.trabajo.length ? f.trabajo.reduce(aplicarTrabajo, sinTrabajo) : e.trabajo;
    // Se había visto quieto y arrancó sin que se oyera: la tanda es de antes, se relee el transcript y va entero.
    const perdido = e.ocupado !== true && e.baseSabida ? { tanda: [], turno: 0, parcial: "", pensando: "", fin: null, finMs: null, releer: e.releer + 1 } : {};
    return conInd({ ...e, ...perdido, ocupado: true, desde, trabajo, novedad: e.novedad || Date.now() }, { hace, desde });
  });
}

function alEvento(sid: string, ev: EventoLider) {
  const marca = MARCA[ev.tipo];
  if (marca) marcar(sid, marca);
  if (MUEVE_PEDIDOS.has(ev.tipo)) vueltasPedidos.set(sid, (vueltasPedidos.get(sid) ?? 0) + 1);
  cambiarPor(sid, ev);
}

/**
 * Los pedidos sin contestar, tal como los tiene el motor (el único que sabe): la lista REEMPLAZA a la de la vista, así una contestada desde
 * otro aparato mientras acá no había conexión se va. Si el stream trajo un cambio mientras la lista viajaba, se la vuelve a pedir: con la
 * vieja, una recién contestada quedaba abierta para siempre. Rechaza si no se pudo leer (queda lo que había).
 */
export async function ponerPedidosAlDia(sid: string): Promise<void> {
  for (let intento = 0; intento < 5; intento++) {
    const vuelta = vueltasPedidos.get(sid) ?? 0;
    const ps = await fuente.liderPendientes(sid);
    if ((vueltasPedidos.get(sid) ?? 0) !== vuelta) continue;
    cambiar(sid, (e) => {
      const nuevos = ps.map(({ tipo: _, ...p }): Pedido => p);
      const quedan = e.pide.flatMap((x) => nuevos.find((p) => p.id === x.id) ?? []);
      const pide = [...quedan, ...nuevos.filter((p) => !quedan.includes(p))];
      return pide.length || e.pide.length ? { ...e, pide } : e;
    });
    return;
  }
}

/** Volvió la conexión con el motor: lo que cambió mientras tanto puede no haber llegado. */
const alVolver = () => {
  for (const sid of rehidratados) void ponerPedidosAlDia(sid).catch(() => {});
  // La foto, sólo de los chats a la vista: los demás la piden al entrar.
  for (const [sid, s] of oyentes) if (s.size) void ponerFoto(sid);
  leerColas();
};

/** Todas las colas, del main. Si no se pudo leer, queda lo que había. */
function leerColas() {
  const desde = espejo.marca();
  void fuente.liderColas().then((cs) => espejo.sincronizar(cs, desde), () => {});
}

/** Cambió la cola de un líder: lo que salió o entró va a la tanda (como lo que se manda a mano); lo que no llegó, vuelve. */
function alCola(a: AvisoCola) {
  if (a.volvio) fallo(a.sid);
  espejo.poner(a);
  // A mitad de un turno: el CLI acaba de tomarlo en un límite de herramienta. Recién ahora deja la bandeja y aparece en la conversación.
  if (a.entro) entroEnTurno(a.sid, a.entro.item.texto, a.entro.item.imagenes, a.entro.item.aviso, a.entro.item.remitente);
  if (!a.salio) return;
  const { item, total, traido } = a.salio;
  // Venía de una terminal: ya es de la app, con el modo que tenía la caja.
  if (traido && item.modo) ponerModo(a.sid, item.modo);
  enviado(a.sid, item.texto, total ?? enCurso(a.sid).base, item.imagenes, item.aviso, item.remitente);
}

/** Lo que hace el turno "vivo" a la vista: si nada de esto llega en 2 min, la tarjeta dice "Sin novedades" (`sinNovedades`). */
const hayNovedad = (e: EnCurso, ev: EventoLider) => {
  if (ev.tipo === "tokens") return (ev.nuevo ? e.tok.previos + e.tok.actual + ev.salida : e.tok.previos + ev.salida) !== e.ind.salida;
  return ev.tipo === "parcial" || ev.tipo === "pensamiento" || ev.tipo === "mensaje" || ev.tipo === "resultado" || ev.tipo === "escribe" || ev.tipo === "salida" || (ev.tipo === "hace" && ev.hace !== e.ind.hace);
};

/**
 * Cierra el turno: guarda lo que la tarjeta necesita para plegarse o quedar abierta con el error (`ind` se borra enseguida). Si no había
 * turno (el proceso se cae con el líder quieto) sólo cuenta el error; un cierre repetido (`salio` después de `fin`) no pisa lo que ya guardó.
 */
/** El turno terminó con error todavía compactando: eso, y sólo eso, es que falló (una marca que se va sola no dice nada). */
const sinCompactar = (e: EnCurso, error: boolean): Compactado | null => (error && e.ind.hace?.que === "compactando" ? { n: (e.compactado?.n ?? 0) + 1, ok: false, antes: null, despues: null } : e.compactado);

function cierre(e: EnCurso, error: boolean): FinTurno | null {
  const estado = error && !e.parando ? "error" : e.parando ? "parado" : "listo";
  if (!e.ind.hace) {
    if (e.fin) return estado === "error" ? { ...e.fin, estado } : e.fin;
    return estado === "error" ? { estado, hace: null, dura: null, pasos: [], pasosN: 0, tokens: 0, salida: null } : null;
  }
  const ultima = e.ind.hace.que === "herramienta" ? e.ind.hace : (e.ind.pasos.find((p) => p.hace.que === "herramienta")?.hace ?? null);
  return { estado, hace: ultima, dura: e.desde !== null ? Math.max(0, ahora() - e.desde) : null, pasos: e.ind.pasos, pasosN: e.ind.pasosN, tokens: e.ind.salida, salida: e.salida };
}

function cambiarPor(sid: string, ev: EventoLider) {
  cambiar(sid, (antes) => {
    const e = hayNovedad(antes, ev) ? { ...antes, novedad: Date.now() } : antes;
    switch (ev.tipo) {
      case "escribe":
      case "salida":
        return { ...e, trabajo: aplicarTrabajo(e.trabajo, ev) };
      case "parcial":
        return { ...e, parcial: e.parcial + ev.texto };
      case "pensamiento":
        return { ...e, pensando: e.pensando + ev.texto, razona: true };
      case "mensaje": {
        // El razonamiento entero reemplaza al que venía llegando (si el mensaje no lo trae, se queda el que llegó).
        const pensado = ev.pensado || e.pensando;
        const razona = e.razona || !!pensado;
        const ult = e.tanda[e.tanda.length - 1];
        // Los resultados que llegaron antes de este mensaje (o por contestar una pregunta al toque) se pegan a su `det`.
        const detEv = ev.det?.map((d) =>
          d.id && !d.resultado && e.resultados[d.id]
            ? {
                ...d,
                resultado:
                  d.nombre === HERRAMIENTA_PREGUNTAS
                    ? e.resultados[d.id]
                    : { texto: e.resultados[d.id].texto, error: e.resultados[d.id].error, ...(e.resultados[d.id].imagenes ? { imagenes: e.resultados[d.id].imagenes } : {}) },
              }
            : d,
        );
        // Los bloques del mismo mensaje van juntos, como en el transcript.
        if (ult?.rol === "assistant" && ev.mid && (ult as Mensaje & { mid?: string }).mid === ev.mid) {
          const junto = {
            ...ult,
            texto: [ult.texto, ev.texto].filter(Boolean).join("\n"),
            ...(pensado || ult.pensado ? { pensado: [ult.pensado, pensado].filter(Boolean).join("\n\n") } : {}),
            herramientas: [...ult.herramientas, ...ev.herramientas],
            ...(ult.det || detEv?.length ? { det: [...(ult.det ?? []), ...(detEv ?? [])] } : {}),
          };
          return { ...e, parcial: "", pensando: "", razona, tanda: [...e.tanda.slice(0, -1), junto], avisos: sinReintento(e.avisos) };
        }
        const m = { ...msj(e, { rol: "assistant", texto: ev.texto, herramientas: ev.herramientas, ts: new Date().toISOString(), modelo: ev.modelo, ...(detEv?.length ? { det: detEv } : {}), ...(pensado ? { pensado } : {}) }), mid: ev.mid };
        return { ...e, parcial: "", pensando: "", razona, tanda: [...e.tanda, m], avisos: sinReintento(e.avisos) };
      }
      case "resultado": {
        // El final de lo que devolvió una herramienta: a su llamada, por id (B19).
        let k = e.tanda.length - 1;
        while (k >= 0 && !e.tanda[k].det?.some((d) => d.id === ev.id)) k--;
        const ts = ev.ts ?? new Date().toISOString();
        // Una pregunta que se contesta por el chat cambia después de contestada su llamada (que puede estar ya en el transcript leído): lo
        // último que dijo el main se guarda aparte y le gana a lo que haya (`pegarResultados`).
        if (ev.chat) {
          const res = { texto: ev.texto, error: ev.error, ts, chat: ev.chat };
          const tanda = k < 0 ? e.tanda : e.tanda.map((x, j) => (j === k ? { ...x, det: x.det!.map((d) => (d.id === ev.id ? { ...d, resultado: res } : d)) } : x));
          return { ...e, tanda, resultados: { ...e.resultados, [ev.id]: res } };
        }
        if (k < 0) {
          // La llamada vive en el transcript ya leído (ventana recargada a mitad de turno): se guarda aparte para pegarla en `mensajesVistos`.
          const res = { texto: ev.texto, error: ev.error, ...(ev.imagenes ? { imagenes: ev.imagenes } : {}), ts };
          return { ...e, resultados: { ...e.resultados, [ev.id]: res } };
        }
        const m = e.tanda[k];
        const det = m.det!.map((d) =>
          d.id === ev.id
            ? {
                ...d,
                resultado: {
                  texto: ev.texto,
                  error: ev.error,
                  ...(ev.imagenes ? { imagenes: ev.imagenes } : {}),
                  ...(d.nombre === HERRAMIENTA_PREGUNTAS ? { ts } : {}),
                },
              }
            : d,
        );
        // La salida de un comando es lo que la tarjeta muestra en una línea; lo que devuelve un Read o un Grep no dice nada ahí.
        const esComando = m.det!.some((d) => d.id === ev.id && d.nombre === "Bash");
        return { ...e, tanda: e.tanda.map((x, j) => (j === k ? { ...m, det } : x)), salida: esComando ? { linea: ultimaLinea(ev.texto), error: ev.error } : e.salida };
      }
      case "hace": {
        // Otra herramienta: lo que devolvió la anterior ya no es de ésta (la misma que se completa, sí sigue).
        const otra = ev.hace?.que === "herramienta" && !(e.ind.hace && mismo(e.ind.hace, ev.hace));
        return conInd({ ...e, salida: otra ? null : e.salida, fin: ev.hace ? null : e.fin }, { hace: ev.hace });
      }
      case "tokens": {
        // `nuevo`: empezó otro mensaje; si no, es el total (acumulado) del que corre.
        const tok = ev.nuevo ? { previos: e.tok.previos + e.tok.actual, actual: ev.salida } : { ...e.tok, actual: ev.salida };
        const medida = ev.nuevo ? { tokDesde: Date.now() } : { ritmo: medirRitmo(e.tokDesde, ev.salida, Date.now()) };
        return conInd({ ...e, tok, ...medida }, { salida: tok.previos + tok.actual });
      }
      case "aviso": {
        const avisos = sumarAviso(e.avisos, ev.aviso);
        if (ev.aviso.clase !== "compacto") return { ...e, avisos };
        const x = { ...e, avisos, compactado: { n: (e.compactado?.n ?? 0) + 1, ok: true, antes: ev.aviso.antes, despues: ev.aviso.despues ?? null } };
        // Ya compactó: hasta el próximo paso, el turno está pidiendo.
        return e.ind.hace?.que === "compactando" ? conInd(x, { hace: { que: "pidiendo", nombre: null, detalle: null } }) : x;
      }
      case "modo":
        return e.modo === ev.modo ? e : { ...e, modo: ev.modo };
      case "permiso": {
        const { tipo: _, ...p } = ev;
        // Un pedido repetido (vista recargada, el main lo reenvía) se queda en su lugar: si pasara al final, la tanda de arriba cambiaría sola.
        return { ...e, pide: e.pide.some((x) => x.id === p.id) ? e.pide.map((x) => (x.id === p.id ? p : x)) : [...e.pide, p] };
      }
      case "permisoFuera":
        return e.pide.some((x) => x.id === ev.id) ? { ...e, pide: e.pide.filter((x) => x.id !== ev.id) } : e;
      case "comandos":
        if (ev.lista.length) (ev.agy ? ponerComandosAgy : ponerComandos)(ev.lista);
        return e;
      case "estilos":
        ponerEstilos(ev.actual, ev.lista);
        return e;
      case "entregado": {
        // El eco: sale el más viejo que todavía espera con ese texto (el mismo orden en que se mandaron).
        const k = e.tanda.findIndex((m) => m.enCola && m.texto.trim() === ev.texto.trim());
        if (k < 0 && !e.directos) return e;
        const tanda = k < 0 ? e.tanda : e.tanda.map((m, j) => (j === k ? { ...m, enCola: undefined } : m));
        return { ...e, tanda, directos: Math.max(0, e.directos - 1) };
      }
      case "puntos":
        return { ...e, puntos: e.puntos + 1 };
      case "fin": {
        // Parar termina el turno con un error que no es error.
        let avisos = sinReintento(e.avisos);
        if (ev.error && !e.parando) avisos = sumarAviso(avisos, { clase: "error", texto: ev.error, codigo: null });
        return conInd({ ...e, compactado: sinCompactar(e, !!ev.error && !e.parando), parcial: "", pensando: "", avisos, parando: false, fines: e.fines + 1, pide: sueltas(e.pide), directos: 0, fin: cierre(e, !!ev.error), finMs: Date.now(), salida: null }, { hace: null });
      }
      case "estado": {
        const desde = ev.ocupado ? (e.desde ?? ahora()) : null;
        // Un turno que arranca (también el que sale solo de la cola o retoma la vista) deja atrás cómo cerró el anterior
        // y muestra «pidiendo» desde el primer instante hasta que llegue el primer paso del stream.
        const hace = ev.ocupado ? (e.ind.hace ?? { que: "pidiendo" as const, nombre: null, detalle: null }) : null;
        const arranca = ev.ocupado && !e.ocupado;
        const x = { ...e, ...(arranca && e.baseSabida ? { releer: e.releer + 1 } : {}), ocupado: ev.ocupado, desde, parando: ev.ocupado && e.parando, ...(arranca ? { fin: null, finMs: null, trabajo: sinTrabajo, novedad: Date.now(), tokDesde: 0, ritmo: null } : {}) };
        return conInd(x, ev.ocupado ? { hace, desde } : { hace: null, desde: null });
      }
      case "salio": {
        let avisos = sinReintento(e.avisos);
        if (ev.error !== null) avisos = sumarAviso(avisos, { clase: "salio", codigo: ev.codigo, texto: ev.error || null });
        return conInd({ ...e, compactado: sinCompactar(e, ev.error !== null && !e.parando), ocupado: false, desde: null, parcial: "", pensando: "", avisos, fines: e.fines + 1, pide: sueltas(e.pide), directos: 0, fin: cierre(e, ev.error !== null), finMs: Date.now(), salida: null }, { hace: null, desde: null });
      }
      default:
        return e;
    }
  });
}

/** Al terminar un turno (o irse el proceso) se van los pedidos que lo frenaban; una pregunta suelta sigue abierta. */
const sueltas = (pide: EnCurso["pide"]) => pide.filter((p) => p.suelta);

/** Pega a las llamadas del transcript los resultados que llegaron por el stream tras recargar a mitad de turno. */
function pegarResultados(ms: Mensaje[], rs: EnCurso["resultados"] | undefined): Mensaje[] {
  if (!rs || !Object.keys(rs).length) return ms;
  let cambio = false;
  const out = ms.map((m) => {
    if (!m.det?.some((d) => d.id && rs[d.id] && (!d.resultado || rs[d.id].chat))) return m;
    cambio = true;
    return {
      ...m,
      det: m.det.map((d) => {
        if (!d.id || !rs[d.id] || (d.resultado && !rs[d.id].chat)) return d;
        const r = rs[d.id];
        return {
          ...d,
          resultado: d.nombre === HERRAMIENTA_PREGUNTAS ? r : { texto: r.texto, error: r.error, ...(r.imagenes ? { imagenes: r.imagenes } : {}) },
        };
      }),
    };
  });
  return cambio ? out : ms;
}

/**
 * Lo que se ve de la conversación: lo del transcript y, detrás, lo que llegó por el stream y
 * todavía no está en él. El texto que va llegando (`parcial`) es un mensaje más del asistente, al
 * final y con el `i` que va a tener el entero: cuando ése llega lo reemplaza en su lugar (mismo
 * turno, misma key), así nunca se ve dos veces ni salta.
 */
export function mensajesVistos(pag: { mensajes: Mensaje[]; total: number } | null, v: Pick<EnCurso, "ocupado" | "base" | "tanda" | "parcial" | "pensando"> & Partial<Pick<EnCurso, "baseSabida" | "resultados">>): Mensaje[] {
  const ms = pag?.mensajes ?? [];
  const total = pag?.total ?? 0;
  const cubierto = !v.ocupado && total >= v.base + v.tanda.length;
  if (cubierto && !v.parcial && !v.pensando) return pegarResultados(ms, v.resultados);
  // Respondiendo, del transcript sólo lo de antes de la tanda: lo demás ya está en ella (si un
  // mensaje de la cola salió antes de releerlo, el transcript puede traer el turno anterior y el nuevo).
  // Un turno que ya corría al abrir la vista no sabe dónde empieza: va todo el transcript leído (es de antes de lo que llega por el
  // stream, porque mientras responde no se relee) y la tanda detrás. Cortarlo en 0 escondía toda la conversación.
  const corta = !!v.ocupado && v.baseSabida !== false;
  let desde = corta ? v.base : total;
  // El turno se mandó desde otro lado (la PC, otro celular, la cola de otra máquina): su pedido está sólo en el transcript.
  if (corta && v.tanda[0]?.rol !== "user") {
    const pedido = ms.findLast((m) => m.i >= v.base && m.rol === "user");
    if (pedido) desde = pedido.i + 1;
  }
  const previos = pegarResultados(corta ? ms.filter((m) => m.i < desde) : ms, v.resultados);
  const extra: Mensaje[] = cubierto ? [] : v.tanda.map((m) => ({ ...m, i: desde + m.i }));
  if (v.parcial || v.pensando)
    extra.push({ i: desde + extra.length, rol: "assistant", texto: v.parcial, herramientas: [], ts: null, modelo: null, ...(v.pensando ? { pensado: v.pensando } : {}) });
  return [...previos, ...extra];
}

let suscripto = false;
/** Los líderes a los que ya se les pidieron los pedidos pendientes (la vista recargada no los vio llegar). */
const rehidratados = new Set<string>();

/** Lo que hay de un líder (siempre el mismo objeto mientras no cambie). */
export const enCurso = (sid: string): EnCurso => estados.get(sid) ?? VACIO;

/** ¿Este líder deja ver su razonamiento? (ya llegó alguno). */
export const razona = (sid: string): boolean => enCurso(sid).razona;

const lineas = new Map<string, { tanda: Mensaje[]; turno: number; res: LineaTiempo[] }>();

/**
 * Los pensamientos ya terminados y las herramientas del turno en curso, en orden (src/hilo/actividad-logica.ts, `lineaDeTiempo`). El mismo
 * arreglo mientras no cambie la tanda: el texto que llega no lo recalcula.
 */
export function lineasDelTurno(sid: string): LineaTiempo[] {
  const e = enCurso(sid);
  const c = lineas.get(sid);
  if (c && c.tanda === e.tanda && c.turno === e.turno) return c.res;
  const res = lineaDeTiempo(e.tanda.slice(e.turno));
  lineas.set(sid, { tanda: e.tanda, turno: e.turno, res });
  return res;
}

const paralelas = new Map<string, { de: LineaTiempo[]; res: Paralela[] }>();

/** Las herramientas del último mensaje del turno y cómo va cada una (`paralelasDe`): el mismo arreglo mientras no cambie la línea de tiempo. */
export function paralelasDelTurno(sid: string): Paralela[] {
  const l = lineasDelTurno(sid);
  const c = paralelas.get(sid);
  if (c && c.de === l) return c.res;
  const res = paralelasDe(l);
  paralelas.set(sid, { de: l, res });
  return res;
}

/** El pensamiento que todavía llega (sin mensaje entero): la tarjeta lo escribe abajo de los terminados. */
export const pensandoAhora = (sid: string): string => enCurso(sid).pensando;

/** El comando entero, con sus renglones, de la última herramienta del turno (`hace` lo trae en una línea): el "Ver todo" de la tarjeta. */
export function comandoCrudo(sid: string): string | null {
  const e = enCurso(sid);
  for (let k = e.tanda.length - 1; k >= e.turno; k--) {
    const d = e.tanda[k].det?.at(-1);
    if (d) return typeof d.entrada?.command === "string" ? d.entrada.command : null;
  }
  return null;
}

/** Desde cuándo (ms) no llega nada de un turno en curso, si ya pasaron los 2 min; `null` si hay novedades, espera al usuario o compacta. */
export function quietoDesde(sid: string): number | null {
  const e = enCurso(sid);
  if (!e.ind.hace || e.ind.hace.que === "compactando" || e.pide.length) return null;
  return sinNovedades(e.novedad, Date.now()) ? e.novedad : null;
}

const NINGUNA: Compactado = { n: 0, ok: true, antes: null, despues: null };
/** Cómo terminó la última compactación de `sid` (`n: 0`: ninguna todavía). `activo`: se la está esperando y hay que escuchar. */
export function useCompactado(sid: string | null, activo: boolean): Compactado {
  const sub = useCallback((fn: () => void) => (sid && activo ? suscribir(sid, fn) : () => {}), [sid, activo]);
  const leer = () => (sid ? enCurso(sid).compactado : null) ?? NINGUNA;
  return useSyncExternalStore(sub, leer, leer);
}

/** Sólo el indicador (para la fila: no repinta con cada delta del texto). */
export const indicador = (sid: string): Indicador => enCurso(sid).ind;

/** Para `useSyncExternalStore`. */
export function suscribir(sid: string, fn: () => void) {
  if (!suscripto) {
    suscripto = true;
    fuente.alEventoLider(alEvento);
    fuente.alColaLider(alCola);
    main?.conexion?.alCambiar((ok) => ok === true && alVolver());
    // Otra máquina que vuelve (su motor se reinició o estuvo sin red) no repite lo que avisó mientras no estaba.
    main?.maquinas?.alCambiar?.(alVolver);
    // Android congela la pestaña: al volver, lo que se ve se pone al día solo (aunque la conexión parezca sana).
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && alVolver());
    leerColas();
  }
  if (sid && !rehidratados.has(sid)) {
    rehidratados.add(sid);
    void ponerPedidosAlDia(sid).catch(() => rehidratados.delete(sid));
  }
  let s = oyentes.get(sid);
  if (!s) oyentes.set(sid, (s = new Set()));
  s.add(fn);
  void ponerFoto(sid);
  return () => void s.delete(fn);
}

/** Empezar a escuchar antes de abrir un chat: los eventos de un líder nuevo llegan antes que su sid. */
export const escuchar = () => suscribir("", () => {});

/**
 * El usuario mandó algo: va a la tanda. `base` es el total del transcript que
 * tiene la vista. Un líder nuevo lo recibe después de sus primeros eventos:
 * va primero.
 */
export function enviado(sid: string, texto: string, base: number, imagenes?: Mensaje["imagenes"], aviso?: true, remitente?: Mensaje["remitente"]) {
  marcar(sid, "turno");
  cambiar(sid, (e) => {
    const yo: Mensaje = { i: 0, rol: "user", texto, herramientas: [], ts: new Date().toISOString(), modelo: null, ...(imagenes?.length ? { imagenes } : {}), ...(aviso ? { aviso } : {}), ...(remitente ? { remitente } : {}) };
    const primero = e.tanda.length === 0 || !e.tanda.some((m) => m.rol === "user");
    const tanda = (primero ? [yo, ...e.tanda] : [...e.tanda, yo]).map((m, i) => ({ ...m, i }));
    const turno = primero ? 0 : tanda.length - 1;
    const desde = e.desde ?? ahora();
    const x = { ...e, base: primero ? base : e.base, baseSabida: primero || e.baseSabida, tanda, turno, avisos: [], tok: { previos: 0, actual: 0 }, ocupado: true, desde, novedad: Date.now(), tokDesde: 0, ritmo: null, salida: null, resultados: Object.fromEntries(Object.entries(e.resultados).filter(([, r]) => r.chat)), fin: null, finMs: null, trabajo: sinTrabajo };
    return conInd(x, { hace: { que: "pidiendo", nombre: null, detalle: null }, desde, salida: 0 });
  });
}

/**
 * Entrega a mitad de turno (la cola, o "Mandar ya"): el usuario mandó algo con un turno en curso. Va al final de la tanda, pero el turno sigue siendo el mismo (no se reinician
 * `turno`, los avisos ni los tokens): el CLI lo entrega en el próximo límite de herramienta y el modelo sigue desde ahí. `directos` cuenta
 * lo que todavía no entró, para el aviso de que espera a la herramienta en curso. Su burbuja dice "en cola" hasta el eco (`entregado`).
 */
export function enviadoDirecto(sid: string, texto: string, imagenes?: Mensaje["imagenes"], aviso?: true) {
  cambiar(sid, (e) => {
    const yo: Mensaje = { i: e.tanda.length, rol: "user", texto, herramientas: [], ts: new Date().toISOString(), modelo: null, enCola: true, ...(imagenes?.length ? { imagenes } : {}), ...(aviso ? { aviso } : {}) };
    return { ...e, tanda: [...e.tanda, yo], directos: e.directos + 1 };
  });
}

/** Lo de la cola que acaba de entrar a mitad del turno: va al final de la tanda, ya entregado. El turno sigue siendo el mismo. */
export function entroEnTurno(sid: string, texto: string, imagenes?: Mensaje["imagenes"], aviso?: true, remitente?: Mensaje["remitente"]) {
  cambiar(sid, (e) => {
    const yo: Mensaje = { i: e.tanda.length, rol: "user", texto, herramientas: [], ts: new Date().toISOString(), modelo: null, ...(imagenes?.length ? { imagenes } : {}), ...(aviso ? { aviso } : {}), ...(remitente ? { remitente } : {}) };
    return { ...e, tanda: [...e.tanda, yo] };
  });
}

/** La entrega a mitad de turno no salió: se saca ese mensaje y el turno sigue como estaba. */
export function falloDirecto(sid: string) {
  cambiar(sid, (e) => {
    const k = e.tanda.map((m) => m.rol).lastIndexOf("user");
    return { ...e, tanda: k < 0 ? e.tanda : e.tanda.filter((_, j) => j !== k).map((m, i) => ({ ...m, i })), directos: Math.max(0, e.directos - 1) };
  });
}

/** El envío falló: se saca lo último que mandó el usuario. */
export function fallo(sid: string) {
  marcar(sid, "turno");
  cambiar(sid, (e) => {
    const k = e.tanda.map((m) => m.rol).lastIndexOf("user");
    return conInd({ ...e, tanda: k < 0 ? e.tanda : e.tanda.slice(0, k), turno: 0, ocupado: false, desde: null }, { hace: null, desde: null });
  });
}

export const parando = (sid: string) => cambiar(sid, (e) => ({ ...e, parando: true }));

/**
 * Dónde sigue el transcript después de los primeros `k` mensajes de la tanda (turnos que ya terminaron). No alcanza con `base + k`: el
 * transcript trae renglones que el stream no dice (lo que contestó un hook Stop al hacer seguir el turno, el cuerpo de una skill, la raya de
 * compactar), y cortar ahí dejaba afuera los últimos mensajes de ese turno hasta que terminara el siguiente. Se busca el último de esos `k`:
 * nunca está antes de su lugar en la tanda, sólo después. `null`: todavía no está en `ms`.
 */
function sigueEn(ms: readonly Mensaje[], base: number, tanda: readonly Mensaje[], k: number): number | null {
  const ult = tanda[k - 1];
  // Lo que mandó la persona puede estar escrito distinto en el transcript (un `/comando`): ahí vale la cuenta.
  if (ult.rol !== "assistant") return base + k;
  const m = ms.find((x) => x.i >= base + k - 1 && x.rol === "assistant" && x.texto.trim() === ult.texto.trim() && x.herramientas.length === ult.herramientas.length);
  return m ? m.i + 1 : null;
}

/** Al pasar de una página parcial a índices reales (subir en un chat grande), corre `base` en la misma medida. Si ya es más
 * grande que `total` (lo que había en la página parcial) viene de la cola del main, que cuenta el archivo entero: no se toca. */
export function correrBase(sid: string, delta: number, total: number) {
  if (!delta) return;
  const e = estados.get(sid);
  if (!e || !e.baseSabida || e.base > total) return;
  cambiar(sid, (x) => ({ ...x, base: Math.max(0, x.base + delta) }));
}

/**
 * El transcript ya tiene `total` mensajes (`ms`, los que se leyeron): si cubre toda la tanda (o `forzar`)
 * y no está respondiendo, se suelta. Respondiendo, se suelta lo de los turnos
 * que ya terminaron (si el transcript lo cubre, o `forzar`); el turno en curso queda.
 */
export function confirmar(sid: string, total: number, forzar = false, ms: readonly Mensaje[] = []) {
  const e = estados.get(sid);
  // Quieto y sin nada suelto: se anota hasta dónde llega, para saber dónde empieza un turno que arranque desde otro lado.
  if (!e?.ocupado && !e?.tanda.length && !Object.keys(e?.resultados ?? {}).length) {
    if (!e || e.base !== total || !e.baseSabida) cambiar(sid, (x) => ({ ...x, base: total, baseSabida: true }));
    return;
  }
  if (!e) return;
  if (e.ocupado) {
    const k = e.turno;
    if (!k || (!forzar && total < e.base + k)) return;
    const base = sigueEn(ms, e.base, e.tanda, k) ?? (forzar ? e.base + k : null);
    if (base === null) return;
    cambiar(sid, (x) => ({ ...x, tanda: x.tanda.slice(k).map((m, i) => ({ ...m, i })), turno: 0, base }));
    return;
  }
  if (!forzar && total < e.base + e.tanda.length) return;
  // Un transcript que no tiene nada (todavía no se escribió, o no se pudo leer) no borra lo que ya se vio.
  if (!total && e.tanda.length) return;
  cambiar(sid, (x) => ({ ...x, tanda: [], turno: 0, parcial: "", pensando: "", base: total, baseSabida: true, resultados: {} }));
}

const espejo = crearEspejo();
/**
 * La cola de cada líder: vive en el main (la ven la ventana y el celular, y un reinicio no la
 * pierde); acá se la lee y se le pide. Rechaza si el envío no sirve.
 */
export const cola = {
  estado: espejo.estado,
  lista: espejo.lista,
  error: espejo.error,
  suscribir: espejo.suscribir,
  cargada: espejo.cargada,
  repasar: espejo.repasar,
  encolar: (sid: string, x: Omit<Encolado, "id">) => fuente.liderEncolar(sid, x),
  elegir: (sid: string, modelo: string, effort: string) => fuente.liderColaSeleccion(sid, modelo, effort),
  quitar: (sid: string, id: number) => fuente.liderColaQuitar(sid, id),
  /** Rechaza si ya salió. */
  editar: (sid: string, id: number, texto: string, sinImagenes?: number[]) => fuente.liderColaEditar(sid, id, texto, sinImagenes),
  ordenar: (sid: string, ids: number[]) => fuente.liderColaOrden(sid, ids),
  retener: (sid: string, si: boolean) => fuente.liderColaRetener(sid, si),
  /** Ahora: reintenta lo que no salió y, con `cortar`, corta lo que está haciendo (el de la app para su turno; el de la terminal se cierra). */
  ya: (sid: string, cortar: boolean) => fuente.liderColaYa(sid, cortar),
};

/** El modo que se pidió (Shift+Tab, /plan): se ve al toque; el stream lo confirma. */
export const ponerModo = (sid: string, modo: string) => cambiar(sid, (e) => (e.modo === modo ? e : { ...e, modo }));

/** Se contestó un pedido: sale de la vista sin esperar al main. */
export const contestado = (sid: string, id: string) => cambiar(sid, (e) => ({ ...e, pide: e.pide.filter((x) => x.id !== id) }));

/**
 * Se contestó (o descartó) una pregunta de AskUserQuestion: saca la tarjeta y anota el resultado en su llamada al instante,
 * para que quede en el hilo sin esperar el eco del CLI (cuando llega el `tool_result` de verdad lo reemplaza en su lugar).
 */
export function contestarPregunta(sid: string, id: string, toolUseId: string | null, resultado: { texto: string; error: boolean }) {
  cambiar(sid, (e) => {
    const pide = e.pide.filter((x) => x.id !== id);
    // Suelta: el main ya dijo cómo quedó, con lo que se había contestado por el chat.
    if (!toolUseId || e.resultados[toolUseId]?.chat) return { ...e, pide };
    const res = { texto: resultado.texto, error: resultado.error, ts: new Date().toISOString() };
    let k = e.tanda.length - 1;
    while (k >= 0 && !e.tanda[k].det?.some((d) => d.id === toolUseId)) k--;
    if (k < 0) return { ...e, pide, resultados: { ...e.resultados, [toolUseId]: res } };
    const m = e.tanda[k];
    const det = m.det!.map((d) => (d.id === toolUseId && !d.resultado ? { ...d, resultado: res } : d));
    return { ...e, pide, tanda: e.tanda.map((x, j) => (j === k ? { ...m, det } : x)) };
  });
}

// Los slash commands de Claude Code (de la última sesión que los dijo; al
// arrancar, los que recordó el main en comandos.json).
let comandos: ComandoClaude[] = [];
let comandosDeAgy: ComandoClaude[] = [];
let pedidos = false;
const oyentesComandos = new Set<() => void>();

function ponerComandos(lista: ComandoClaude[]) {
  // El init trae sólo nombres: las descripciones que ya se saben se quedan.
  const antes = new Map(comandos.map((c) => [c.nombre, c]));
  comandos = lista.map((c) => (c.descripcion || !antes.get(c.nombre) ? c : antes.get(c.nombre)!));
  oyentesComandos.forEach((f) => f());
}

function ponerComandosAgy(lista: ComandoClaude[]) {
  comandosDeAgy = lista;
  oyentesComandos.forEach((f) => f());
}

export const comandosClaude = () => comandos;
export const comandosAgy = () => comandosDeAgy;

export function suscribirComandos(fn: () => void) {
  if (!pedidos) {
    pedidos = true;
    void fuente.liderComandos().then((l) => {
      const claude = l.filter((c) => !c.agy);
      const agy = l.filter((c) => c.agy);
      if (claude.length && !comandos.length) ponerComandos(claude);
      if (agy.length && !comandosDeAgy.length) ponerComandosAgy(agy);
    });
  }
  oyentesComandos.add(fn);
  return () => void oyentesComandos.delete(fn);
}

// Los output styles (`/output-style`): son de la config de `~`, los mismos para todos
// los líderes. Al arrancar, los que recordó el main; después, lo que dice cada sesión.
let estilos: Estilos = { actual: null, lista: [] };
let pedidosEstilos = false;
const oyentesEstilos = new Set<() => void>();

/** El estilo en uso y, si se sabe, la lista; `null` deja lo que había. */
export function ponerEstilos(actual: string | null, lista: string[] | null) {
  const sigue = { actual: actual ?? estilos.actual, lista: lista?.length ? lista : estilos.lista };
  if (sigue.actual === estilos.actual && sigue.lista === estilos.lista) return;
  estilos = sigue;
  oyentesEstilos.forEach((f) => f());
}

export const estilosClaude = () => estilos;

export function suscribirEstilos(fn: () => void) {
  if (!pedidosEstilos) {
    pedidosEstilos = true;
    void fuente.liderEstilos().then((e) => {
      if (!estilos.lista.length) ponerEstilos(estilos.actual ?? e.actual, e.lista);
    });
  }
  oyentesEstilos.add(fn);
  return () => void oyentesEstilos.delete(fn);
}
