// Los mensajes que todavía no salieron (salida.ts), al final de la conversación: el mismo globo propio que van a ser, con cada adjunto
// mostrando que sigue cargando y debajo, en palabras, en qué está. Con todo adentro, el globo de verdad ocupa su lugar sin entrar de nuevo.
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { FileText, Image, ImageOff, TriangleAlert } from "lucide-react";
import { latir } from "../barra/latido";
import { idioma, t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { useSubidas } from "./Adjuntar";
import { avanceDe, medida, type Subida } from "./adjuntar-logica";
import type { Dicho } from "./envios-borrador";
import { claveSubidas, enPuente, yaEnElChat, type Pieza, type PorSalir } from "./salida";
import { salida, type Datos } from "./salida-app";
import { Texto } from "./Texto";
import { VerFotos } from "./VerArchivo";
import "./salida-globos.css";

/** Lo más que espera uno que ya salió a que aparezca el de verdad: pasado eso, está en la cola o en otro lado. */
const PUENTE_MS = 1500;

/**
 * `dichos`: lo que ya está en el chat o en su cola; mientras se confirma, no se dibuja dos veces. `conversacion`: sólo lo que ya se ve en
 * la conversación. Con el chat libre, un mensaje pasa un instante por la cola antes de entrar: hasta entonces se queda donde está.
 */
export function EnSalida({ clave, lista, dichos, conversacion, ocupado }: { clave: string; lista: readonly PorSalir<Datos>[]; dichos: () => readonly Dicho[]; conversacion: () => readonly Dicho[]; ocupado: boolean }) {
  const porSalir = lista.filter((m) => !(m.estado === "mandando" && ((m.datos.volver && !m.datos.volver.previa) || yaEnElChat(m, dichos()))));
  const [, redibujar] = useState(0);
  const saliendo = useRef<readonly PorSalir<Datos>[]>([]);
  const vence = useRef(new Map<string, number>());
  const esperan = ocupado ? [] : saliendo.current.filter((m) => enPuente(m, clave, lista, porSalir, conversacion()) && performance.now() < (vence.current.get(m.id) ?? Infinity));
  const vistos = [...esperan, ...porSalir];
  const marca = useRef<HTMLElement>(null);
  const antes = useRef<readonly string[]>([]);
  // Uno que se va porque entró: el de verdad aparece en su lugar, sin la entrada de un mensaje nuevo (movimiento.ts).
  useLayoutEffect(() => {
    const ids = vistos.map((m) => m.id);
    const conv = marca.current?.parentElement;
    if (conv && antes.current.some((id) => !ids.includes(id))) {
      conv.dataset.releva = "";
      setTimeout(() => delete conv.dataset.releva, 0);
    }
    antes.current = ids;
    saliendo.current = vistos.filter((m) => m.estado === "mandando");
    for (const id of vence.current.keys()) if (!ids.includes(id)) vence.current.delete(id);
    for (const m of esperan) {
      if (vence.current.has(m.id)) continue;
      vence.current.set(m.id, performance.now() + PUENTE_MS);
      setTimeout(() => redibujar((n) => n + 1), PUENTE_MS + 20);
    }
  });
  return (
    <>
      <i ref={marca} className="salida-marca" aria-hidden="true" />
      {vistos.map((m) => (
        <Globo key={m.id} m={m} />
      ))}
    </>
  );
}

/** El aro sobre un adjunto: con `parte` (0 a 1) marca cuánto va y lo dice en número; sin ella, gira. */
function Aro({ parte, quieto, sinNumero }: { parte?: number; quieto?: boolean; sinNumero?: boolean }) {
  const gira = parte === undefined && !quieto;
  useEffect(() => {
    if (gira) latir();
  }, [gira]);
  const largo = 2 * Math.PI * 16;
  return (
    <span className="salida-aro" aria-hidden="true">
      <svg viewBox="0 0 40 40" className={gira ? "gira-arco" : undefined}>
        <circle className="salida-pista" cx="20" cy="20" r="16" />
        <circle className="salida-arco" cx="20" cy="20" r="16" strokeDasharray={largo} strokeDashoffset={largo * (1 - (parte ?? 0.28))} />
      </svg>
      {parte !== undefined && !sinNumero ? <b>{Math.floor(parte * 100)}%</b> : null}
    </span>
  );
}

/** Cómo va una pieza. `null`: ya está, sin nada encima. */
function marcaDe(m: PorSalir<Datos>, p: Pieza, s: Subida | undefined) {
  if (p.perdida || s?.estado === "falla") {
    if (m.estado === "conexion") return <Aro quieto parte={undefined} />;
    return (
      <span className="salida-aro" data-falla="" aria-hidden="true">
        <TriangleAlert size={18} strokeWidth={2.2} />
      </span>
    );
  }
  // En un video que se achica el aro junta las dos etapas; los números los dice la línea de abajo.
  if (!p.listo && s?.estado !== "listo") return <Aro parte={s ? avanceDe(s) : undefined} sinNumero={s?.grande} />;
  // Una foto viaja adentro del mensaje: mientras sale, todavía no llegó.
  return m.estado === "mandando" && p.clase === "foto" ? <Aro /> : null;
}

const CARGANDO = { foto: "salida.cargandoFoto", video: "salida.cargandoVideo", archivo: "salida.cargandoArchivo" } as const;

/** La línea de abajo del globo. */
function dice(m: PorSalir<Datos>, subs: readonly Subida[]): string {
  if (m.estado === "mandando") return t("salida.enviando");
  if (m.estado === "espera") return t("salida.espera");
  if (m.estado === "conexion") return t("salida.conexion");
  if (m.estado === "falla") {
    const perdida = m.piezas.find((p) => p.perdida);
    if (perdida) return t("salida.perdida", { nombre: perdida.nombre });
    return m.motivo ? t("salida.falla", { motivo: m.motivo }) : t("salida.fallaSola");
  }
  const total = m.piezas.length;
  if (total > 1) {
    const n = Math.min(total, 1 + m.piezas.filter((p) => p.listo || subs.some((s) => s.id === p.sub && s.estado === "listo")).length);
    const achicando = subs.find((s) => typeof s.achicando === "number")?.achicando;
    return typeof achicando === "number" ? t("salida.variosAchicando", { n, total, p: Math.floor(achicando * 100) }) : t("salida.cargandoVarios", { n, total });
  }
  const p = m.piezas[0];
  const s = subs.find((x) => x.id === p?.sub);
  if (typeof s?.achicando === "number") return t("adjuntar.achicando", { n: Math.floor(s.achicando * 100) });
  if (s?.achicando === null) return t("adjuntar.turnoVideo");
  // Sin saber cuánto va (una foto que se prepara), ningún número.
  if (!p || s?.hecho === undefined) return t("salida.enviando");
  return t(s.achicado ? "adjuntar.subiendoAvance" : CARGANDO[p.clase], medida(s.hecho, s.total, idioma()));
}

const Globo = memo(function Globo({ m }: { m: PorSalir<Datos> }) {
  useIdioma();
  const subs = useSubidas(claveSubidas(m.id));
  const [grande, setGrande] = useState<{ src: string; desde: HTMLElement } | null>(null);
  const cerrar = useCallback(() => setGrande(null), []);
  // Las vistas que el navegador no pudo dibujar (un archivo roto): sin esto quedan de alto cero, como una raya.
  const [rotas, setRotas] = useState<ReadonlySet<string>>(new Set());
  const faltan = m.piezas.some((p) => p.perdida || (!p.listo && subs.some((s) => s.id === p.sub && s.estado !== "listo")));
  const falla = m.estado === "falla";
  const reintentable = falla && (!!m.falla || subs.some((s) => s.estado === "falla" && s.reintentable));
  // Fotos primero y archivos después, como el mensaje que va a ser.
  const orden = [...m.piezas.filter((p) => p.clase === "foto" && p.vista), ...m.piezas.filter((p) => !(p.clase === "foto" && p.vista))];
  const boton = (texto: string, f: () => void, principal?: boolean) => (
    <button type="button" data-principal={principal ? "" : undefined} onMouseDown={(e) => e.preventDefault()} onClick={f}>
      {texto}
    </button>
  );
  return (
    <>
      <div className="yo salida-globo" data-estado={m.estado} data-salida={m.id}>
        {orden.length ? (
          <div className="minis" data-galeria="aparte">
            {orden.map((p, i) => {
              const s = subs.find((x) => x.id === p.sub);
              const encima = marcaDe(m, p, s);
              // Una foto sin vista (rota, HEIC o perdida al recargar): un recuadro con su nombre.
              if (p.clase === "foto" && (!p.vista || rotas.has(p.vista)))
                return (
                  <div key={i} className="miniatura salida-rota">
                    {p.perdida || s?.estado === "falla" ? <ImageOff size={22} strokeWidth={1.75} aria-hidden="true" /> : (encima ?? <Image size={22} strokeWidth={1.75} aria-hidden="true" />)}
                    <span>{p.nombre}</span>
                  </div>
                );
              return p.clase === "foto" && p.vista ? (
                <button key={i} type="button" className="miniatura salida-mini" data-foto="" data-cargando={encima ? "" : undefined} aria-label={t("adjunto.ver")} onClick={(e) => setGrande({ src: p.vista!, desde: e.currentTarget })}>
                  <img src={p.vista} alt="" decoding="sync" onError={() => setRotas((r) => new Set(r).add(p.vista!))} />
                  {encima}
                </button>
              ) : (
                <div key={i} className="miniatura chip-archivo salida-ficha">
                  <span className="chip-nombre">
                    {encima ?? <FileText size={12} strokeWidth={2} aria-hidden="true" />}
                    <span>{p.nombre}</span>
                  </span>
                </div>
              );
            })}
          </div>
        ) : null}
        {m.texto.trim() ? <Texto texto={m.texto.trim()} propio /> : null}
      </div>
      <div className="salida-pie" data-estado={m.estado} data-salida-pie={m.id}>
        {m.retomado && m.estado === "cargando" ? <p>{t("salida.retomado")}</p> : null}
        <p role={falla ? "alert" : "status"}>
          {falla ? <TriangleAlert size={13} strokeWidth={2.2} aria-hidden="true" /> : null}
          <span>{dice(m, subs)}</span>
        </p>
        {m.sinCopia || subs.some((s) => s.sinCopia) ? <p>{t(!m.sinCopia && subs.every((s) => !s.sinCopia || s.grande) ? "adjunto.sinCopiaVideo" : "salida.sinCopia")}</p> : null}
        {m.estado !== "mandando" ? (
          <div className="salida-acciones">
            {reintentable ? boton(t("adjuntar.reintentar"), () => salida.reintentar(m.id), true) : null}
            {faltan ? boton(t(falla || m.estado === "conexion" ? "salida.sinEso" : "salida.sinFaltan"), () => salida.sinEso(m.id)) : null}
            {boton(t("acciones.cancelar"), () => salida.cancelar(m.id))}
          </div>
        ) : null}
      </div>
      {grande ? <VerFotos src={grande.src} desde={grande.desde} alCerrar={cerrar} /> : null}
    </>
  );
});
