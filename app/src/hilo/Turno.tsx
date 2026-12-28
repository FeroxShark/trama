// Piezas de la conversación que comparten la vista de hilo y el chat de un
// líder: el turno (trabajo colapsado + respuesta) y el aviso de cambiar de
// modelo con el caché vivo.
import { Fragment, memo, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react";
import type { Pintor } from "../reloj";
import { cuando, cuandoLargo, duracion } from "../tiempo";
import { useIdioma } from "../i18n/react";
import { nombreModelo } from "./opciones";
import { useTiernos } from "./Tierno";
import { Texto } from "./Texto";
import { t } from "../i18n";
import { partirNotaCompactar } from "./nota-compactar";
import { TarjetaNota } from "./TarjetaNota";
import { acabaDeLlegar, alCambiarRecortar, anotarLlegada, corteDeTexto, huella, recortar } from "./respuesta-larga";
import type { Uso } from "./herramientas";
import { HiloPasos, type FinVisto } from "./HiloPasos";
import { PreguntaEnHilo, useLugaresPregunta } from "./Preguntas";
import { esPreguntaDeHilo, HERRAMIENTA_PREGUNTAS, preguntasDeLlamada, sigueAbierta, type TandaHilo } from "./preguntas-logica";
import { MODO } from "../modo";
import type { Item, Paso } from "./turnos";
import { Pensados } from "./Actividad";

/**
 * El aviso de cambiar de modelo con el caché vivo: una línea, no una
 * confirmación. Se apaga solo cuando vence el caché (lo escribe el reloj).
 */
export const pintorAviso =
  (vence: number, modelo: string, n: number, que: "modelo" | "esfuerzo" | "ya" = "modelo"): Pintor =>
  (a) =>
    a < vence
      ? {
          texto:
            t(que === "esfuerzo" ? "aviso.cambiarEsfuerzo" : que === "ya" ? "aviso.cambiarYa" : "aviso.cambiar", { modelo: nombreModelo(modelo) }) +
            (n ? t("aviso.tokens", { k: Math.max(1, Math.round(n / 1000)) }) : ""),
          en: vence - a,
        }
      : { texto: "", en: Infinity };

/**
 * Cuándo se mandó o terminó un mensaje ("22:41", "ayer 22:41"), chico y
 * apagado; la fecha entera y lo que tardó el turno, en el tooltip. `der`: el
 * del usuario, a la derecha como su globo.
 */
export function Hora({ ts, dura = null, der = false }: { ts: number; dura?: number | null; der?: boolean }) {
  useIdioma();
  const tip = cuandoLargo(ts) + (dura !== null && dura > 0 ? ` · ${t("turno.tardo", { d: duracion(dura) })}` : "");
  return (
    <div className="hora" data-der={der ? "" : undefined}>
      <span className="hora-t" data-tip={tip}>{cuando(ts)}</span>
    </div>
  );
}

type TramoTurno = Extract<Item, { tipo: "turno" }>;

const turnoTienePregunta = (t: TramoTurno) => (t.orden ?? t.pasos).some((p) => p.usos.some((u) => !!preguntasDeLlamada(u.det, "")));

/** La tarjeta de skill queda en su lugar, entre los tramos del mismo turno (una pregunta contestada corta la unión). */
export function trabajoEntreSkills(items: Item[]): Map<string, TramoTurno[] | null> {
  const trabajo = new Map<string, TramoTurno[] | null>();
  let tramos: TramoTurno[] = [];
  let entreSkills = false;
  for (const item of items) {
    if (item.tipo === "turno") {
      const previo = entreSkills ? tramos.at(-1) : undefined;
      if (previo) {
        trabajo.set(previo.key, null);
        trabajo.set(item.key, tramos.slice());
        tramos.push(item);
      } else {
        tramos = [item];
      }
      if (turnoTienePregunta(item)) tramos = [];
      entreSkills = false;
    } else if (item.tipo === "sistema" && item.s.clase === "skill") {
      entreSkills = true;
    } else {
      tramos = [];
      entreSkills = false;
    }
  }
  return trabajo;
}

type PropsTurno = {
  t: TramoTurno;
  vivo: boolean;
  /** Los líderes pasan si el turno está en curso. La vista de un worker omite esta propiedad. */
  enCurso?: boolean;
  /** Trabajo de los tramos anteriores a una tarjeta de skill. `null` lo pasa al último tramo. */
  trabajoPrevio?: TramoTurno[] | null;
  /** De quién es el turno (el id del worker): su frase tierna es la misma que en su fila. */
  semilla?: string;
  /**
   * Un motor que deja ver su razonamiento (Gemini): cada comando dice cómo va (corriendo / ok / error); mientras el turno corre,
   * sus pensamientos y herramientas, en orden, los muestra la tarjeta de abajo y no un bloque acá (el trabajo sigue ahí, cerrado).
   */
  razon?: boolean;
  /** Es el último turno del chat: su repetición se ofrece a la vista, sin abrir la lista. */
  ultimo?: boolean;
  /** Acaba de terminar (un líder de la app): la tarjeta de actividad se plegó a esta línea, con cómo terminó y cuánto tardó. */
  fin?: FinVisto;
};

export type { FinVisto };

/**
 * `turnos()` arma objetos nuevos en cada pasada (con el stream, una por frame):
 * se compara lo que se pinta para que sólo se repinte el turno que cambió.
 */
const igual = ({ t: a, vivo: va, enCurso: ca, razon: ra, fin: fa, trabajoPrevio: ta, ultimo: ua }: PropsTurno, { t: b, vivo: vb, enCurso: cb, razon: rb, fin: fb, trabajoPrevio: tb, ultimo: ub }: PropsTurno) =>
  ua === ub &&
  va === vb &&
  ta === tb &&
  fa?.estado === fb?.estado &&
  fa?.dura === fb?.dura &&
  ca === cb &&
  !ra === !rb &&
  a.key === b.key &&
  a.texto === b.texto &&
  a.cerrados?.length === b.cerrados?.length &&
  a.pensado === b.pensado &&
  a.pensamientos?.length === b.pensamientos?.length &&
  a.desde === b.desde &&
  a.hasta === b.hasta &&
  a.pasos.length === b.pasos.length &&
  a.pasos.at(-1)?.texto === b.pasos.at(-1)?.texto &&
  a.pasos.at(-1)?.usos.length === b.pasos.at(-1)?.usos.length &&
  a.pasos.at(-1)?.usos.at(-1)?.resumen === b.pasos.at(-1)?.usos.at(-1)?.resumen &&
  a.orden?.length === b.orden?.length &&
  a.orden?.at(-1)?.texto === b.orden?.at(-1)?.texto &&
  a.orden?.at(-1)?.usos.length === b.orden?.at(-1)?.usos.length &&
  resultados(a) === resultados(b) &&
  firmaPreguntas(a) === firmaPreguntas(b);

/** Los pensamientos del turno, uno por mensaje (un turno armado a mano trae sólo el texto junto). */
const pensamientosDe = (x: PropsTurno["t"]) => x.pensamientos ?? (x.pensado ? [x.pensado] : []);

/** Cuántas llamadas ya tienen resultado (llegan después que la llamada), más sus imágenes ya cargadas (llegan después que el texto). */
const resultados = (x: PropsTurno["t"]) =>
  x.pasos.reduce((n, p) => n + p.usos.reduce((m, u) => m + (u.det?.resultado ? 1 + (u.det.resultado.imagenes?.filter((i) => !i.pendiente).length ?? 0) : 0), 0), 0);

/** Firma de las AskUserQuestion del turno: detecta cuando pasa de abierta a contestada o llega el eco real del CLI. */
function firmaPreguntas(x: PropsTurno["t"]): string {
  let f = "";
  for (const p of x.orden ?? x.pasos) {
    for (const u of p.usos) {
      if (u.nombre !== HERRAMIENTA_PREGUNTAS) continue;
      const r = u.det?.resultado;
      f += `${u.det?.id ?? ""}:${r ? `${r.error ? "e" : "o"}:${r.ts ?? ""}:${r.texto}${r.chat ? JSON.stringify(r.chat) : ""}` : "-"};`;
    }
  }
  return f;
}

/**
 * El razonamiento del modelo (un líder de la app): uno solo es una línea plegada ("Pensó: …", un clic lo abre); varios, una sola fila
 * plegada ("Pensó · 10") que al abrirse los lista en orden.
 */
function Pensado({ items }: { items: string[] }) {
  useIdioma();
  const abierto = MODO.captura === "lider-pensando" && MODO.variante === "abierto";
  return (
    <div className="tv-pensados">
      <Pensados items={items} abierto={abierto} />
    </div>
  );
}

/** Cuántos textos dijo el modelo en el turno (con el que contesta): más de uno y se ven todos, intercalados con el trabajo. */
const textosDe = (x: PropsTurno["t"]) => x.orden?.reduce((n, p) => n + (p.texto ? 1 : 0), 0) ?? 0;

/**
 * Un turno del worker o del líder. Con un solo texto (el que contesta): el trabajo colapsado ("Trabajó 12 m") y lo que contestó. Con
 * textos entre las herramientas ("Respondió tal cosa, ahora miro X"): cada uno queda en la conversación, en orden, y el trabajo se
 * pliega en un grupo entre texto y texto. Un motor que muestra su razonamiento (`razon`) lleva el trabajo en su tarjeta, pero sus textos
 * intermedios también quedan: Claude con razonamiento visible prende `razon` y antes sólo se veía el último texto del turno.
 */
export const Turno = memo(function Turno(p: PropsTurno) {
  if (p.enCurso !== undefined) return <TurnoLider {...p} />;
  return textosDe(p.t) > 1 ? <Intercalado {...p} /> : <Lineal {...p} />;
}, igual);

/** Un tramo de trabajo y textos entre preguntas (o el turno entero, sin preguntas). */
export type SegmentoTurno = {
  textos: string[];
  pasos: Paso[];
  /** El último texto del tramo vino después de las herramientas (p. ej. una frase antes de preguntar). */
  textoAlFinal: boolean;
};

export type ParteTurno =
  | { tipo: "tramo"; tramo: SegmentoTurno }
  | { tipo: "pregunta"; tanda: TandaHilo }
  | { tipo: "pendiente"; lugar: string };

/**
 * Parte un turno del líder alrededor de cada AskUserQuestion ya resuelta (contestada o descartada): cada tanda queda en su lugar del
 * hilo como conversación, fuera del plegado de herramientas. Una AskUserQuestion todavía abierta arriba de la caja se saca del conteo
 * para que no aparezca como «usó 1 herramienta más».
 */
export function partesDeTurno(turno: TramoTurno, tienePendiente?: (lugar: string) => boolean): ParteTurno[] {
  const fuente: Paso[] = turno.orden ?? [
    ...turno.pasos.map((p): Paso => ({ texto: "", usos: p.usos })),
    ...(turno.cerrados ?? []).map((texto): Paso => ({ texto, usos: [] })),
    ...(turno.texto ? [{ texto: turno.texto, usos: [] }] : []),
  ];
  const partes: ParteTurno[] = [];
  let tramo: SegmentoTurno = { textos: [], pasos: [], textoAlFinal: false };
  let q = 0;
  for (const p of fuente) {
    let textoPaso = p.texto;
    if (textoPaso) {
      tramo.textos.push(textoPaso);
      tramo.textoAlFinal = true;
    }
    let usos: Uso[] = [];
    for (const u of p.usos) {
      if (esPreguntaDeHilo(u.det)) {
        const tanda = preguntasDeLlamada(u.det, `${turno.key}-q${q++}`);
        const lugar = u.det?.id ? `llamada:${u.det.id}` : "";
        const pendiente = !!u.det && sigueAbierta(u.det) && !!lugar && !!tienePendiente?.(lugar);
        if (tanda || pendiente) {
          if (usos.length) {
            tramo.pasos.push({ texto: textoPaso, usos });
            textoPaso = "";
            usos = [];
            tramo.textoAlFinal = false;
          }
          if (tramo.textos.length || tramo.pasos.length) partes.push({ tipo: "tramo", tramo });
          // De una misma tanda puede haber contestadas y abiertas: primero las que ya están, debajo la tarjeta de las que faltan.
          if (tanda) partes.push({ tipo: "pregunta", tanda });
          if (pendiente) partes.push({ tipo: "pendiente", lugar });
          tramo = { textos: [], pasos: [], textoAlFinal: false };
        }
        continue;
      }
      usos.push(u);
    }
    if (usos.length) {
      tramo.pasos.push({ texto: textoPaso, usos });
      tramo.textoAlFinal = false;
    }
  }
  partes.push({ tipo: "tramo", tramo });
  return partes;
}

/** El chat conserva los textos intermedios, deja cada pregunta contestada en su lugar y pliega las herramientas de cada tramo en una línea. */
function TurnoLider({ t: turno, vivo, enCurso, semilla, razon = false, fin, trabajoPrevio, ultimo: esElUltimo = false }: PropsTurno) {
  useIdioma();
  const lugares = useLugaresPregunta();
  const tierno = useTiernos();
  const basePartes = partesDeTurno(turno, (lugar) => lugares.has(lugar));
  const pasosPrevios = trabajoPrevio ? trabajoPrevio.flatMap((tramo) => tramo.pasos.filter((p) => p.usos.length)) : [];
  // Si el turno empezó preguntando justo después de una skill, el trabajo de antes de la skill va antes de la pregunta.
  const partes: ParteTurno[] =
    pasosPrevios.length && basePartes[0]?.tipo !== "tramo"
      ? [{ tipo: "tramo", tramo: { textos: [], pasos: [], textoAlFinal: false } }, ...basePartes]
      : basePartes;
  const pens = trabajoPrevio ? [...trabajoPrevio.flatMap(pensamientosDe), ...pensamientosDe(turno)] : pensamientosDe(turno);
  const desde = trabajoPrevio?.[0]?.desde ?? turno.desde;
  const dura = fin?.dura ?? (desde !== null && turno.hasta !== null ? turno.hasta - desde : null);
  const estado = razon ? (enCurso ? "vivo" : "fin") : undefined;
  const abrirPensando = MODO.captura === "lider-pensando" && MODO.variante === "abierto";
  const ultimo = partes.length - 1;
  const ultimoParte = partes[ultimo];
  const ultimoTramo = ultimoParte.tipo === "tramo" ? ultimoParte.tramo : { textos: [], pasos: [], textoAlFinal: false };
  const ultimoPasos = ultimo === 0 && pasosPrevios.length ? [...pasosPrevios, ...ultimoTramo.pasos] : ultimoTramo.pasos;
  // Con una pregunta al final y sin nada después, la respuesta ya lleva su hora a la derecha: no se repite una suelta a la izquierda.
  const hayCierre = ultimoTramo.textos.length > 0 || ultimoPasos.length > 0 || pens.length > 0;
  return (
    <>
      {partes.map((parte, idx) => {
        if (parte.tipo === "pregunta") return <PreguntaEnHilo key={parte.tanda.id} tanda={parte.tanda} />;
        if (parte.tipo === "pendiente") return <Fragment key={parte.lugar}>{lugares.get(parte.lugar)}</Fragment>;
        const esUltimo = idx === ultimo;
        const pasosBase = idx === 0 && pasosPrevios.length ? [...pasosPrevios, ...parte.tramo.pasos] : parte.tramo.pasos;
        const textos = parte.tramo.textos;
        const intercalado = textos.length > 1;
        if (!esUltimo) {
          // Trabajo previo a una pregunta: ya terminó antes de preguntar, así que se muestra siempre, también con el turno en marcha.
          const trabajo =
            trabajoPrevio !== null && pasosBase.length > 0 ? (
              <HiloPasos pasos={pasosBase} corre={false} semilla={semilla ?? turno.key} clave={`${turno.key}:${idx}`} estado={estado} sinTextos={intercalado || !!trabajoPrevio} />
            ) : null;
          if (parte.tramo.textoAlFinal && textos.length > 0) {
            return (
              <Fragment key={`t${idx}`}>
                {textos.slice(0, -1).map((texto, i) => <CuerpoTexto key={i} texto={texto} vivo={false} turnoKey={turno.key} intermedio="" />)}
                {trabajo}
                <CuerpoTexto key={textos.length - 1} texto={textos[textos.length - 1]} vivo={false} turnoKey={turno.key} intermedio="" />
              </Fragment>
            );
          }
          return (
            <Fragment key={`t${idx}`}>
              {textos.map((texto, i) => <CuerpoTexto key={i} texto={texto} vivo={false} turnoKey={turno.key} intermedio="" />)}
              {trabajo}
            </Fragment>
          );
        }
        // Mientras corre, el hilo está aunque todavía no haya terminado nada: así el primer paso entra animado. Con varios textos, el
        // hilo de un turno terminado es una sola línea antes de la respuesta; mientras corre queda donde va a quedar.
        const pensTramo = enCurso && !vivo ? [] : pens;
        const mostrarTrabajo = trabajoPrevio !== null && (vivo || !!enCurso || pasosBase.length > 0 || pens.length > 0);
        const trabajo = mostrarTrabajo ? (
          <HiloPasos
            key="trabajo"
            pasos={pasosBase}
            pens={pensTramo}
            corre={!!enCurso || vivo}
            vivo={vivo}
            desde={desde}
            dura={enCurso ? null : dura}
            semilla={semilla ?? turno.key}
            tierno={tierno}
            clave={`${turno.key}:${idx}`}
            fin={enCurso ? undefined : fin}
            estado={estado}
            sinTextos={intercalado || !!trabajoPrevio}
            abrirInicial={abrirPensando}
            repetir={enCurso || vivo ? undefined : { pasos: [...pasosPrevios, ...(turno.orden ?? turno.pasos)], respuesta: turno.texto, modelo: turno.modelo, ultimo: esElUltimo }}
          />
        ) : null;
        const ultTxt = textos.length - 1;
        const textoFinal = ultTxt >= 0 ? textos[ultTxt] : null;
        const textoVivo = !!enCurso && (!intercalado || !turno.orden?.at(-1)?.usos.length);
        const despues = (!!enCurso || vivo) && !parte.tramo.textoAlFinal;
        const respuesta = textoFinal ? <CuerpoTexto key={ultTxt} texto={textoFinal} vivo={textoVivo} turnoKey={turno.key} final /> : null;
        return (
          <Fragment key={`t${idx}`}>
            {textos.slice(0, ultTxt).map((texto, i) => <CuerpoTexto key={i} texto={texto} vivo={false} turnoKey={turno.key} intermedio="" />)}
            {despues ? [respuesta, trabajo] : [trabajo, respuesta]}
          </Fragment>
        );
      })}
      {!enCurso && turno.hasta !== null && hayCierre ? <Hora ts={turno.hasta} dura={dura} /> : null}
    </>
  );
}

/** Un turno con un solo texto: el trabajo colapsado ("Trabajó 12 m") y lo que contestó. */
function Lineal({ t: turno, vivo, enCurso = false, semilla, razon = false, fin, ultimo = false }: PropsTurno) {
  useIdioma();
  const tierno = useTiernos() && !razon;
  const corre = (vivo || enCurso) && turno.desde !== null;
  // Con el turno corriendo el tiempo es el de la tarjeta, no el del último mensaje.
  const dura = !enCurso && turno.desde !== null && turno.hasta !== null ? turno.hasta - turno.desde : null;
  const hayTrabajo = turno.pasos.length > 0 || corre;
  const pens = pensamientosDe(turno);
  const hayPens = pens.length > 0 && !(razon && enCurso);
  // Varios pensamientos de un turno que ya terminó y tuvo trabajo: su fila va adentro del trabajo, para que el turno sea una sola línea.
  const pensDentro = hayPens && pens.length > 1 && turno.pasos.length > 0 && !vivo;
  const hilo = hayTrabajo ? (
    <HiloPasos
      pasos={turno.pasos}
      pens={pensDentro ? pens : undefined}
      corre={corre}
      vivo={vivo}
      porOrden
      desde={turno.desde}
      dura={dura}
      semilla={semilla ?? turno.key}
      tierno={tierno}
      clave={turno.key}
      fin={fin}
      estado={razon ? (enCurso ? "vivo" : "fin") : undefined}
      repetir={enCurso || vivo ? undefined : { pasos: turno.pasos, respuesta: turno.texto, modelo: turno.modelo, ultimo }}
    />
  ) : null;
  return (
    <>
      {hayPens && !pensDentro ? <Pensado items={pens} /> : null}
      {hilo}
      {/* Lo que el modelo dijo al cerrar antes de que un hook lo hiciera seguir (B145): mensajes propios, no un renglón del trabajo plegado. */}
      {turno.cerrados?.map((c, k) => <CuerpoTexto key={k} texto={c} vivo={false} turnoKey={turno.key} intermedio="" />)}
      {turno.texto ? <CuerpoTexto texto={turno.texto} vivo={enCurso} turnoKey={turno.key} /> : null}
      {/* Terminado: a qué hora contestó (el último mensaje del turno). */}
      {!vivo && !enCurso && turno.hasta !== null && (turno.texto || hayTrabajo) ? <Hora ts={turno.hasta} dura={dura} /> : null}
    </>
  );
}

/**
 * La respuesta final de un líder. Se ve entera; con el recorte prendido en Ajustes, la larga va con «Ver todo» y la que llegó a la vista de la persona sigue entera hasta que
 * el chat se vuelva a abrir: recortarla al terminar le correría lo que está leyendo.
 */
function RespuestaFinal({ texto, vivo }: { texto: string; vivo: boolean }) {
  const prendido = useSyncExternalStore(alCambiarRecortar, recortar);
  const llego = useRef(false);
  llego.current ||= vivo || acabaDeLlegar(texto);
  useLayoutEffect(() => {
    if (vivo) anotarLlegada(texto);
  }, [vivo, texto]);
  const corte = useMemo(() => (vivo || !prendido ? null : corteDeTexto(texto)), [texto, vivo, prendido]);
  return (
    <div className="el" data-larga={corte && llego.current ? huella(texto) : undefined}>
      <Texto texto={texto} vivo={vivo} corte={llego.current ? null : corte} />
    </div>
  );
}

/** Un texto del modelo; si trae la nota para compactar, va plegada en su tarjeta y no pegada a la respuesta. */
export function CuerpoTexto({
  texto,
  vivo,
  turnoKey,
  intermedio,
  final = false,
}: {
  texto: string;
  vivo: boolean;
  turnoKey: string;
  intermedio?: "";
  /** Es la respuesta final de un líder: si es muy larga, se recorta. */
  final?: boolean;
}) {
  const partida = partirNotaCompactar(texto, { vivo });
  if (!partida) {
    return final ? (
      <RespuestaFinal texto={texto} vivo={vivo} />
    ) : (
      <div className="el" data-intermedio={intermedio}>
        <Texto texto={texto} vivo={vivo} />
      </div>
    );
  }
  return (
    <>
      {partida.antes && final ? (
        <RespuestaFinal texto={partida.antes} vivo={false} />
      ) : partida.antes ? (
        <div className="el" data-intermedio={intermedio}>
          <Texto texto={partida.antes} vivo={false} />
        </div>
      ) : null}
      <TarjetaNota nota={partida} turnoKey={turnoKey} />
      {partida.despues ? <CuerpoTexto texto={partida.despues} vivo={vivo} turnoKey={turnoKey} intermedio={intermedio} final={final} /> : null}
    </>
  );
}

/**
 * Un turno con textos entre las herramientas, como en Claude Code: cada texto del modelo queda en la conversación (durante el turno y
 * después), en orden, y las herramientas de entre uno y otro, plegadas en su grupo. Cada texto y cada grupo es hijo directo de la
 * conversación: la lista larga no pinta ni mide lo que no se ve (`content-visibility`, src/index.css).
 */
function Intercalado({ t: turno, vivo, enCurso = false, semilla, razon = false, fin, ultimo: esElUltimo = false }: PropsTurno) {
  useIdioma();
  const orden = turno.orden as Paso[];
  const tierno = useTiernos() && !razon;
  // Un motor que muestra su razonamiento: mientras corre, los pensamientos los lleva la tarjeta de abajo (como en `Lineal`).
  const estado = razon ? (enCurso ? "vivo" : "fin") : undefined;
  const dura = turno.desde !== null && turno.hasta !== null ? turno.hasta - turno.desde : null;
  const pens = razon && enCurso ? [] : pensamientosDe(turno);
  const sem = semilla ?? turno.key;
  const ultimo = orden.length - 1;
  // La tarjeta se pliega sobre el último grupo de herramientas del turno.
  const ultimoGrupo = orden.map((p) => p.usos.length > 0).lastIndexOf(true);
  return (
    <>
      {pens.length ? <Pensado items={pens} /> : null}
      {orden.map((p, i) => (
        <Fragment key={i}>
          {p.texto ? (
            <CuerpoTexto
              texto={p.texto}
              vivo={enCurso && i === ultimo && !p.usos.length}
              turnoKey={turno.key}
              intermedio={i < ultimo || p.usos.length ? "" : undefined}
            />
          ) : null}
          {p.usos.length ? (
            <HiloPasos
              pasos={[{ texto: "", usos: p.usos }]}
              corre={i === ultimo && (vivo || enCurso)}
              vivo={vivo && i === ultimo}
              porOrden
              desde={turno.desde}
              semilla={sem}
              tierno={tierno}
              clave={`${turno.key}:${i}`}
              fin={i === ultimoGrupo ? fin : undefined}
              estado={estado}
              repetir={i === ultimoGrupo && !enCurso && !vivo ? { pasos: orden, respuesta: turno.texto, modelo: turno.modelo, ultimo: esElUltimo } : undefined}
            />
          ) : null}
        </Fragment>
      ))}
      {/* Terminó de escribir y todavía no usó nada: igual se ve que sigue trabajando. */}
      {vivo && !orden[ultimo]?.usos.length ? <HiloPasos pasos={[]} corre vivo desde={turno.desde} semilla={sem} tierno={tierno} clave={`${turno.key}:fin`} /> : null}
      {!vivo && !enCurso && turno.hasta !== null ? <Hora ts={turno.hasta} dura={dura} /> : null}
    </>
  );
}
