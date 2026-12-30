// Lo que escribe un worker o un líder, pintado sin librería de markdown: el
// parseo es de markdown.ts (párrafos, listas, bloques ```, títulos, citas, tablas
// y lo de adentro de un renglón) y el resaltado de los bloques, de resaltar.ts;
// los saltos de línea se respetan por CSS.
import {
  createContext,
  Fragment,
  memo,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Check, Copy, FolderOpen, FolderX } from "lucide-react";
import { copiarConAviso } from "../copiar";
import { cifrasDe, cifrasDelMensaje, margenNumeros } from "./markdown";
import { fuente } from "../datos/fuente";
import {
  resultadoCarpeta,
  type ResultadoCarpeta,
} from "../datos/carpeta-abrir";
import { detalleDe, reportar } from "../errores";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { esVentana } from "../puente";
import type { Plataforma } from "../../electron/rutas";
import { esComodin, nombreDe, rutaImagen } from "../../electron/imagen-ruta";
import { ImagenInsertada, ImagenLocal, VerImagenLocal } from "./Imagenes";
import { Medio } from "./Medio";
import { rutaMedio } from "../../electron/medio-ruta";
import { mencionesDeMedio, type Menciones } from "./medio-menciones";
import { CarpetaDelChat, MaquinaDelChat, TextoVivo } from "./maquina-chat";
import {
  ArchivoEnLinea,
  TarjetasRuta,
  plataformaActual,
  plataformaDeChat,
  CopiarRuta,
} from "./TarjetaRuta";
import { partirProsa, rutaDeCodigo, type RutaMencionada } from "./rutas-mencionadas";
import { tipoDeArchivo } from "../../electron/archivo-ruta";
import { esNombreSuelto, partirNombres, planDeNombres, resolverNombres, rutaDeNombre, ultimaCarpeta, type Resueltos } from "./nombres-sueltos";
import {
  bloques,
  carpetaRelativa,
  esRuta,
  rutaCarpeta,
  sueltas,
  textoPlano,
  trozos,
  type Bloque,
  type Lista,
  type Trozo,
} from "./markdown";
import { rutaEnCwd } from "./worker-datos";
import { useTablaJusta } from "./tabla-justa";
import { resaltar } from "./resaltar";
import { huella, partir, type Corte } from "./respuesta-larga";
import { VerTodo } from "./VerTodo";

// Un enlace sale de la app: en la ventana lo abre el navegador del sistema (el main, que sólo
// deja pasar http(s) y mailto: `electron/enlace.ts`); en el celular, una pestaña nueva. Mientras
// llega (`url` vacía) ya se ve como enlace, sin destino.
function Enlace({
  x,
  children,
}: {
  x: Extract<Trozo, { tipo: "link" }>;
  children: ReactNode;
}) {
  return x.url ? (
    <a href={x.url} target="_blank" rel="noopener noreferrer" data-tip={x.url}>
      {children}
    </a>
  ) : (
    <a>{children}</a>
  );
}

/** `![alt](src)`: un data: de imagen trae los bytes; una URL de la red no se baja (sale como enlace); lo demás es un archivo de esta máquina. */
const DATA_IMAGEN =
  /^data:(image\/(?:png|jpeg|gif|webp));base64,([A-Za-z0-9+/]+={0,2})$/;
function Imagen({ x }: { x: Extract<Trozo, { tipo: "img" }> }) {
  const d = DATA_IMAGEN.exec(x.url);
  if (d)
    return <ImagenInsertada img={{ tipo: d[1], datos: d[2] }} alt={x.texto} />;
  if (/^https?:\/\//i.test(x.url))
    return (
      <Enlace x={{ tipo: "link", texto: x.texto || x.url, url: x.url }}>
        {x.texto || x.url}
      </Enlace>
    );
  // El mismo formato con un audio o un video: se reproduce ahí.
  if (rutaMedio(x.url)) return <Medio ruta={rutaMedio(x.url)!.ruta} alt={x.texto} />;
  // Lo que no apunta a una imagen (`vec![0](x)`) o es un patrón (`ciclo_*.png`) es texto, como antes: sin aviso de "no disponible".
  if (esComodin(x.url) || !/\.(?:png|jpe?g|gif|webp|bmp)$/i.test(x.url))
    return <>{`![${x.texto}](${x.url})`}</>;
  return <ImagenLocal ruta={x.url} alt={x.texto} />;
}

export { CarpetaDelChat };

function usePlataformaChat(): Plataforma {
  return plataformaDeChat(useContext(CarpetaDelChat), useContext(MaquinaDelChat));
}

/**
 * Una carpeta nombrada en un mensaje: un clic la abre en el explorador de archivos. Si no se pudo (no existe, o es un archivo), lo dice
 * el ícono y el aviso. Una relativa se resuelve con la carpeta del chat; sin ella queda como texto, igual que antes.
 */
function Carpeta({ texto }: { texto: string }) {
  useIdioma();
  const base = useContext(CarpetaDelChat);
  const absoluta = rutaCarpeta(texto);
  const rel = absoluta ? null : carpetaRelativa(texto);
  const ruta = absoluta ?? (rel ? rutaEnCwd(rel, base) : null);
  const [res, setRes] = useState<ResultadoCarpeta | null>(null);
  const fallo = res !== null && res !== "abierta";
  const clave =
    res === "app"
      ? "archivo.carpetaReiniciar"
      : res === "no-carpeta"
        ? "archivo.carpetaNoAbrio"
        : "archivo.carpetaAbrir";
  const dice = t(clave, { ruta: ruta ?? texto });
  const Ico = fallo ? FolderX : FolderOpen;
  if (!ruta) return <code data-ruta="">{texto}</code>;
  return (
    <span className="ruta-linea">
      <button
        type="button"
        className="ruta-carpeta"
        data-fallo={fallo ? "" : undefined}
        aria-label={dice}
        data-tip={dice}
        onClick={() =>
          void resultadoCarpeta(
            () => fuente.carpetaAbrir(ruta),
            (e) => reportar("carpeta", detalleDe(e)),
          ).then(setRes)
        }
      >
        <code data-ruta="">{absoluta ?? texto}</code>
        <Ico size={12} strokeWidth={2} aria-hidden="true" />
      </button>
      <CopiarRuta ruta={ruta} />
    </span>
  );
}

/**
 * Los nombres sueltos del mensaje (`a.wav`) que el main confirmó que existen en una carpeta que el mismo mensaje nombra o en la del
 * chat. Vacío hasta que el main contesta; sin él, el nombre queda como texto.
 */
const SIN_NOMBRES: Resueltos = { porNombre: new Map(), existen: new Set() };
const NombresResueltos = createContext<Resueltos>(SIN_NOMBRES);
/** Los audios y videos que un agente nombró como ruta (medio-menciones.ts); `null` en lo que escribió la persona: ahí la ruta queda igual. */
const MediosNombrados = createContext<Menciones | null>(null);

/** Los reproductores que van debajo de un renglón. */
function Medios({ de }: { de: object }) {
  return useContext(MediosNombrados)?.get(de)?.map((m) => <Medio key={m.ruta} ruta={m.ruta} alt={m.alt} bajo />);
}

/** La carpeta nombrada último antes de donde se está pintando: decide entre dos archivos del mismo nombre. */
const CarpetaCercana = createContext<string | null>(null);

/** Pregunta al main cuáles de los nombres sueltos de `texto` existen (una sola vez por mensaje terminado). */
function useNombresResueltos(texto: string, vivo: boolean): Resueltos {
  const cwd = useContext(CarpetaDelChat);
  const maquina = useContext(MaquinaDelChat);
  const plat = plataformaActual();
  const plan = useMemo(() => (vivo || maquina ? null : planDeNombres(texto, cwd, plat)), [texto, cwd, maquina, plat, vivo]);
  const [res, setRes] = useState<Resueltos>(SIN_NOMBRES);
  useEffect(() => {
    if (!plan?.rutas.length) {
      setRes(SIN_NOMBRES);
      return;
    }
    let vigente = true;
    void fuente.archivoExisten(plan.rutas).then((tipos) => {
      if (!vigente) return;
      const porRuta = new Map(plan.rutas.map((r, i) => [r, tipos[i] ?? null] as const));
      setRes(resolverNombres(plan, porRuta, plat));
    });
    return () => {
      vigente = false;
    };
  }, [plan, plat]);
  return res;
}

/** Un nombre suelto: tocable (visor, «Mostrar en la carpeta», «Copiar la ruta») si el main lo encontró; si no, el texto de siempre. */
function NombreSuelto({ nombre, codigo }: { nombre: string; codigo: boolean }) {
  const ruta = rutaDeNombre(nombre, useContext(CarpetaCercana), useContext(NombresResueltos), plataformaActual());
  if (!ruta) return codigo ? <code data-ruta="">{nombre}</code> : <>{nombre}</>;
  return <ArchivoEnLinea item={{ tipo: /\.html?$/i.test(ruta) ? "html" : "archivo", ruta }} texto={nombre} />;
}

/**
 * Lo que se puede tocar fuera de la ventana (el celular): sólo lo que muestra el visor. Las carpetas y lo que abre un programa de la
 * PC quedan como texto, y un `.html` se ve como texto (no hay navegador del sistema a quien pasárselo).
 */
function paraElVisor(r: RutaMencionada): RutaMencionada | null {
  if (esVentana()) return r;
  return r.tipo === "carpeta" || tipoDeArchivo(r.ruta).tipo === "otro" ? null : { tipo: "archivo", ruta: r.ruta };
}

/** Un `.html` o un archivo mostrable (no imagen: esas tienen su botón de ver) nombrado en código en línea. */
function archivoDeCodigo(texto: string, plat: Plataforma) {
  const r = rutaDeCodigo(texto, plat);
  return r &&
    r.tipo !== "carpeta" &&
    !(r.tipo === "archivo" && rutaImagen(texto))
    ? paraElVisor(r)
    : null;
}

function enLinea(
  texto: string,
  op: { vivo?: boolean; enlaces?: boolean; plat?: Plataforma; medios?: boolean } = {},
): ReactNode[] {
  const plat = op.plat ?? plataformaActual();
  const adentro = (s: string) => enLinea(s, { enlaces: op.enlaces, plat, medios: op.medios });
  return trozos(texto, op).map((x, i) =>
    // Un audio o video nombrado por su ruta: el nombre corto (el reproductor va debajo del renglón).
    x.tipo === "code" && op.medios && rutaMedio(x.texto) ? (
      <code key={i} data-ruta="" data-tip={rutaMedio(x.texto)!.ruta}>
        {nombreDe(rutaMedio(x.texto)!.ruta)}
      </code>
    ) :
    x.tipo === "code" &&
    op.enlaces !== false &&
    esVentana() &&
    (rutaCarpeta(x.texto) || carpetaRelativa(x.texto)) ? (
      <Carpeta key={i} texto={x.texto} />
    ) : x.tipo === "code" &&
      op.enlaces !== false &&
      archivoDeCodigo(x.texto, plat) ? (
      <ArchivoEnLinea
        key={i}
        item={archivoDeCodigo(x.texto, plat)!}
        texto={x.texto}
      />
    ) : x.tipo === "code" && op.enlaces !== false && esNombreSuelto(x.texto) ? (
      <NombreSuelto key={i} nombre={x.texto} codigo />
    ) : x.tipo === "code" ? (
      <Fragment key={i}>
        <code data-ruta={esRuta(x.texto) ? "" : undefined}>{x.texto}</code>
        {rutaImagen(x.texto) ? <VerImagenLocal ruta={x.texto} /> : null}
      </Fragment>
    ) : x.tipo === "img" ? (
      <Imagen key={i} x={x} />
    ) : x.tipo === "b" ? (
      <b key={i}>{adentro(x.texto)}</b>
    ) : x.tipo === "i" ? (
      <em key={i}>{adentro(x.texto)}</em>
    ) : x.tipo === "s" ? (
      <s key={i}>{adentro(x.texto)}</s>
    ) : x.tipo === "link" ? (
      <Enlace key={i} x={x}>
        {x.texto === x.url ? x.texto : enLinea(x.texto, { enlaces: false, plat })}
      </Enlace>
    ) : op.enlaces !== false ? (
      <Fragment key={i}>{prosa(x.texto, plat)}</Fragment>
    ) : (
      x.texto
    ),
  );
}

/** Las rutas que la prosa nombra sin comillas invertidas también se tocan donde están. */
function prosa(texto: string, plat: Plataforma = plataformaActual()): ReactNode[] {
  return partirProsa(texto, plat).map((p, j) =>
    typeof p === "string" ? (
      <Fragment key={j}>
        {partirNombres(p).map((n, k) =>
          typeof n === "string" ? n : <NombreSuelto key={k} nombre={n.nombre} codigo={false} />,
        )}
      </Fragment>
    ) : !paraElVisor(p) ? (
      <Fragment key={j}>{p.ruta}</Fragment>
    ) : p.tipo === "carpeta" ? (
      <Carpeta key={j} texto={p.ruta} />
    ) : (
      <ArchivoEnLinea key={j} item={paraElVisor(p)!} texto={p.ruta} />
    ),
  );
}

/** Copiar un bloque: el ícono pasa a un tilde un momento (un solo timeout, nada que quede corriendo). */
function Copiar({ texto }: { texto: string }) {
  useIdioma();
  const [hecho, setHecho] = useState(false);
  const reloj = useRef(0);
  useEffect(() => () => clearTimeout(reloj.current), []);
  const alCopiar = () =>
    void copiarConAviso(texto).then((ok) => {
      if (!ok) return;
      setHecho(true);
      clearTimeout(reloj.current);
      reloj.current = window.setTimeout(() => setHecho(false), 1500);
    });
  const dice = t(hecho ? "codigo.copiado" : "codigo.copiar");
  return (
    <button
      type="button"
      className="codigo-c"
      data-hecho={hecho ? "" : undefined}
      aria-label={dice}
      data-tip={dice}
      onClick={alCopiar}
    >
      {hecho ? (
        <Check size={12} strokeWidth={2.2} />
      ) : (
        <Copy size={12} strokeWidth={2} />
      )}
    </button>
  );
}

/** Un bloque ```: resaltado según su lenguaje, con scroll de costado propio y su botón de copiar. */
const Codigo = memo(function Codigo({
  texto,
  lang,
}: {
  texto: string;
  lang: string;
}) {
  const toks = useMemo(() => resaltar(texto, lang), [texto, lang]);
  return (
    <div className="codigo">
      <div className="codigo-h">
        <span>{lang}</span>
        <Copiar texto={texto} />
      </div>
      <pre>
        {toks.map((x, i) =>
          x.c ? (
            <span key={i} data-c={x.c}>
              {x.t}
            </span>
          ) : (
            x.t
          ),
        )}
      </pre>
    </div>
  );
});

function Items({ l, vivo, plat, cifras = 0 }: { l: Lista; vivo: boolean; plat: Plataforma; cifras?: number }) {
  const L = l.tipo;
  let cercana = useContext(CarpetaCercana);
  const medios = useContext(MediosNombrados) !== null;
  return (
    <L start={l.desde} {...(L === "ol" ? margenNumeros(Math.max(cifras, cifrasDe(l))) : {})}>
      {l.items.map((x, k) => {
        const ultimo = vivo && k === l.items.length - 1;
        cercana = ultimaCarpeta([{ tipo: "p", texto: x.texto }], plat) ?? cercana;
        return (
          <li
            key={k}
            data-casilla={
              x.hecho === undefined ? undefined : x.hecho ? "x" : ""
            }
          >
            <CarpetaCercana.Provider value={cercana}>
            {enLinea(x.texto, { vivo: ultimo && !x.sub && !x.bloques, plat, medios })}
            <Medios de={x} />
            {x.bloques?.map((b, j) => (
              <Pieza
                key={j}
                b={b}
                vivo={ultimo && !x.sub && j === x.bloques!.length - 1}
              />
            ))}
            {x.sub ? <Items l={x.sub} vivo={ultimo} plat={plat} /> : null}
            </CarpetaCercana.Provider>
          </li>
        );
      })}
    </L>
  );
}

function Tabla({ b, vivo }: { b: Extract<Bloque, { tipo: "tabla" }>; vivo: boolean }) {
  const plat = usePlataformaChat();
  const medios = useContext(MediosNombrados) !== null;
  const caja = useRef<HTMLDivElement>(null);
  useTablaJusta(caja);
  const al = (k: number) => b.alinea[k] ?? undefined;
  return (
    <div ref={caja} className="tabla">
      <table>
        <thead>
          <tr>
            {b.cabeza.map((c, k) => (
              <th key={k} data-al={al(k)}>
                {enLinea(c, {
                  vivo: vivo && !b.filas.length && k === b.cabeza.length - 1,
                  plat,
                  medios,
                })}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {b.filas.map((f, j) => (
            <tr key={j}>
              {f.map((c, k) => (
                <td key={k} data-al={al(k)} data-titulo={textoPlano(b.cabeza[k] ?? "")}>
                  {enLinea(c, { plat, medios })}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <Medios de={b} />
    </div>
  );
}

/** `cifras`: las del número más largo entre las listas del mensaje (`cifrasDelMensaje`); sólo la lleva lo que está suelto en él. */
type PropsBloque = { b: Bloque; vivo: boolean; cifras?: number };

/**
 * `bloques()` arma objetos nuevos en cada pasada (con el stream, una cada 50 ms): se compara lo
 * que se pinta, así mientras llega el texto sólo se repinta el último bloque.
 */
const igual = (a: PropsBloque, b: PropsBloque) =>
  a.vivo === b.vivo &&
  a.cifras === b.cifras &&
  a.b.tipo === b.b.tipo &&
  JSON.stringify(a.b) === JSON.stringify(b.b);

const Pieza = memo(function Pieza({ b, vivo, cifras }: PropsBloque) {
  const plat = usePlataformaChat();
  const medios = useContext(MediosNombrados) !== null;
  if (b.tipo === "p")
    return (
      <>
        <p>{enLinea(b.texto, { vivo, plat, medios })}</p>
        <Medios de={b} />
      </>
    );
  if (b.tipo === "pre") return <Codigo texto={b.texto} lang={b.lang} />;
  if (b.tipo === "h")
    return (
      <>
        <h4 data-n={Math.min(b.nivel, 4)}>{enLinea(b.texto, { vivo, plat, medios })}</h4>
        <Medios de={b} />
      </>
    );
  if (b.tipo === "hr") return <hr />;
  if (b.tipo === "cita")
    return (
      <blockquote>
        {/* En una cita no van reproductores: la ruta queda entera. */}
        <MediosNombrados.Provider value={null}>
          {b.bloques.map((x, i) => (
            <Pieza key={i} b={x} vivo={vivo && i === b.bloques.length - 1} />
          ))}
        </MediosNombrados.Provider>
      </blockquote>
    );
  if (b.tipo === "term")
    return (
      <div className="term">
        {b.lineas.map((r, k) => (
          <Fragment key={k}>
            {k ? "\n" : null}
            {r.prompt ? (
              <span className="term-c">
                <span className="term-p">{r.prompt}</span>
                {r.texto ? ` ${r.texto}` : null}
              </span>
            ) : (
              sueltas(r.texto).map((x, i) =>
                x.tipo === "link" ? (
                  <Enlace key={i} x={x}>
                    {x.texto}
                  </Enlace>
                ) : (
                  x.texto
                ),
              )
            )}
          </Fragment>
        ))}
      </div>
    );
  if (b.tipo === "tabla") return <Tabla b={b} vivo={vivo} />;
  return <Items l={b} vivo={vivo} plat={plat} cifras={cifras} />;
}, igual);

type Props = {
  texto: string;
  /** Está llegando (el stream de un líder): lo que quedó a medias no cambia de forma al completarse. */
  vivo?: boolean;
  /** Lo escribió el usuario: lo que pegó de una terminal se ve como terminal. */
  propio?: boolean;
  /** Una respuesta larga: hasta dónde se ve sin tocar «Ver todo» (`corteDe`). */
  corte?: Corte | null;
};

/** Memo: mientras un líder escribe, sólo se repinta el último texto (un render por frame) y, de él, el último bloque. */
/** Un renglón con el formato en línea del chat (negrita, código, rutas tocables) para lo que no es un mensaje: la pregunta de un líder. */
export function EnLinea({ texto }: { texto: string }) {
  const plat = usePlataformaChat();
  return <>{enLinea(texto, { plat })}</>;
}

export const Texto = memo(function Texto({
  texto,
  vivo = false,
  propio = false,
  corte = null,
}: Props) {
  const bs = useMemo(
    () => bloques(texto, { vivo, terminal: propio }),
    [texto, vivo, propio],
  );
  const cifras = useMemo(() => cifrasDelMensaje(bs), [bs]);
  const nombrados = useMemo(() => (propio ? null : mencionesDeMedio(bs)), [bs, propio]);
  const nombres = useNombresResueltos(texto, vivo || propio);
  const plat = usePlataformaChat();
  // La carpeta vigente al empezar cada bloque (y adentro de él, salvo en las listas, que la llevan ítem por ítem).
  const cercanas = useMemo(() => {
    const out = new Map<Bloque, string | null>();
    if (!nombres.existen.size) return out;
    let c: string | null = null;
    for (const b of bs) {
      const despues: string | null = ultimaCarpeta([b], plat) ?? c;
      out.set(b, b.tipo === "ol" || b.tipo === "ul" ? c : despues);
      c = despues;
    }
    return out;
  }, [bs, nombres, plat]);
  const pintar = (l: Bloque[]) =>
    l.map((b, i) => (
      <CarpetaCercana.Provider key={i} value={cercanas.get(b) ?? null}>
        <Pieza b={b} vivo={vivo && i === l.length - 1} cifras={b.tipo === "ol" ? cifras : undefined} />
      </CarpetaCercana.Provider>
    ));
  const partes = corte ? partir(bs, corte) : null;
  return (
    <NombresResueltos.Provider value={nombres}>
    <TextoVivo.Provider value={vivo}>
    <MediosNombrados.Provider value={nombrados}>
      {pintar(partes ? partes.visibles : bs)}
      {partes ? <VerTodo clave={huella(texto)}>{pintar(partes.resto)}</VerTodo> : null}
      {!propio && !vivo ? <TarjetasRuta texto={texto} /> : null}
    </MediosNombrados.Provider>
    </TextoVivo.Provider>
    </NombresResueltos.Provider>
  );
});
