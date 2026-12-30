// «Mientras dormías»: al volver después de horas sin usar Trama, una pila de tarjetas cuenta qué chats trabajaron y pregunta de a una lo que
// quedó esperando. Cerrada con preguntas sin contestar deja una pastilla. Nada de esto contesta ni esconde una pregunta: todas siguen en
// sus lugares de siempre, y el resumen sale de lo que la app ya sabe. Lo puro, en logica.ts.
import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Check, Moon, X } from "lucide-react";
import { useAtrasHoja, useAngosto } from "../../angosto";
import { empresaDe } from "../../barra/LogoChat";
import type { Hilo, Lider } from "../../datos/contrato";
import { desdeDormias } from "../../datos/fixtures-dormias";
import { fuente } from "../../datos/fuente";
import { fuenteTablero } from "../../datos/fuenteTablero";
import { leerSesion } from "../../datos/sesion";
import { useFoco } from "../../foco";
import { t, type Clave } from "../../i18n";
import { useIdioma } from "../../i18n/react";
import { MODO } from "../../modo";
import { inicioMision, preguntasDeMision } from "../../paneles/mision-logica";
import { BORRADOR_LIDER, leerBorrador } from "../borradores";
import { hayAdjuntando, hayGrabacion } from "../hoja-celular-logica";
import { Logo } from "../Logos";
import { abiertasDelChat, tandasPendientes } from "../preguntas-logica";
import { useTableroDejado } from "../tablero-dejado-fuente";
import { enCurso, ponerPedidosAlDia, suscribir } from "../vivo";
import { fueDeNoche, guardadoValido, siguiente, trabajaron, vigente, type Fila, type Guardado, type Quedo } from "./logica";
import { Pregunta } from "./Pregunta";
import { useVolver } from "./volver";
import "./dormias-estilos.css";

type Props = {
  lideres: readonly Lider[];
  hilos: readonly Hilo[];
  /** Ya llegaron los chats y los workers. */
  listos: boolean;
  /** El chat que se mira, si hay uno. */
  sidActivo: string | null;
  slugs: Record<string, string>;
  /** Se está compartiendo algo desde otra app. */
  compartiendo: boolean;
  alAbrirChat: (sid: string) => void;
  /** Le avisa al líder que se contestó algo del tablero. */
  alAvisar: (sid: string, texto: string) => Promise<unknown>;
};

type Pila = Guardado & { filas: Fila[] };
type Vuelta = { desde: number; hasta: number; sid: string | null; escribia: boolean };

const CLAVE = "trama:dormias";
/** Antes de esto no se sabe si entró por un aviso; después de lo otro, la persona ya está en otra cosa. */
const ASENTAR_MS = 800;
const TARDE_MS = 8000;
const LISTO_MS = 1600;
const QUEDO = { pregunta: "dormias.pregunta", espera: "dormias.espera", corto: "dormias.corto", sigue: "dormias.sigue", solo: "dormias.solo", termino: "dormias.termino" } as const satisfies Record<Quedo, Clave>;
const ahoraS = () => Math.floor(Date.now() / 1000);
const deClave = (sid: string, clave: string) => `${sid}|${clave}`;

/** ¿Está escribiendo, dictando, adjuntando o con algo delante? Ahí las tarjetas no suben: queda la pastilla. */
function ocupado(sid: string | null): boolean {
  const e = document.activeElement as HTMLElement | null;
  const escrito = e instanceof HTMLTextAreaElement || e instanceof HTMLInputElement ? e.value : e?.isContentEditable ? (e.textContent ?? "") : "";
  if (escrito.trim() || hayAdjuntando() || hayGrabacion()) return true;
  if (leerBorrador(sid ? `lider:${sid}` : BORRADOR_LIDER).texto.trim()) return true;
  return [...document.querySelectorAll('dialog[open], [role="dialog"][aria-modal="true"]')].some((d) => d.getClientRects().length > 0);
}

function leerGuardado(): Pila | null {
  if (MODO.datosFijos) return null;
  try {
    const g = guardadoValido(JSON.parse(localStorage.getItem(CLAVE) ?? "null"), ahoraS());
    return g ? { ...g, filas: [] } : null;
  } catch {
    return null;
  }
}

function guardar({ desde, hasta, preguntas }: Guardado) {
  if (MODO.datosFijos) return;
  try {
    localStorage.setItem(CLAVE, JSON.stringify({ desde, hasta, preguntas }));
  } catch {
    // Sin storage: la pastilla dura lo que la ventana.
  }
}

/** Los pedidos de esos chats, al día: cambia cuando alguno se contesta acá o en otro lado. */
function usePedidos(sids: readonly string[]) {
  const clave = sids.join("\n");
  const oir = useCallback((f: () => void) => {
    const sueltas = (clave ? clave.split("\n") : []).map((sid) => suscribir(sid, f));
    return () => sueltas.forEach((s) => s());
  }, [clave]);
  const fotos = useRef<{ clave: string; pide: unknown[] } | null>(null);
  return useSyncExternalStore(oir, () => {
    const pide = sids.map((sid) => enCurso(sid).pide);
    const antes = fotos.current;
    if (antes && antes.clave === clave && pide.every((p, k) => p === antes.pide[k])) return antes;
    return (fotos.current = { clave, pide });
  });
}

/** Junta las preguntas abiertas de esos chats: las del modelo y las del tablero, con la cuenta de «Misión». */
async function juntar(chats: readonly Lider[], hilos: readonly Hilo[], slugs: Record<string, string>, desde: number): Promise<Guardado["preguntas"]> {
  const tablero = await fuenteTablero.leer().catch(() => null);
  const vistas = new Set<string>();
  const porChat = await Promise.all(
    chats.map(async (l) => {
      const [sesion] = await Promise.all([leerSesion(l.id).catch(() => null), ponerPedidosAlDia(l.id).catch(() => {})]);
      const pide = enCurso(l.id).pide;
      const corridas = hilos.filter((h) => h.jefe_id === l.id);
      const suyas = sesion ? preguntasDeMision(tablero, { sesion, corridas, slugs, desde: Math.min(desde, inicioMision(sesion, ahoraS())), maquina: l.maquina, pide }).suyas : [];
      return { sid: l.id, tarjetas: abiertasDelChat(l.origen === "app" ? tandasPendientes(pide) : [], suyas) };
    }),
  );
  return porChat.flatMap(({ sid, tarjetas }) =>
    tarjetas.flatMap((x) => {
      // La misma pregunta del tablero puede ser de dos chats del mismo proyecto: se hace una vez.
      if (x.item && vistas.has(x.clave)) return [];
      vistas.add(x.clave);
      return [{ sid, clave: x.clave }];
    }),
  );
}

export const Dormias = memo(function Dormias({ lideres, hilos, listos, sidActivo, slugs, compartiendo, alAbrirChat, alAvisar }: Props) {
  useIdioma();
  const [vuelta, setVuelta] = useState<Vuelta | null>(() => (MODO.captura === "dormias" ? { desde: desdeDormias(), hasta: ahoraS(), sid: null, escribia: false } : null));
  const [pila, setPila] = useState<Pila | null>(leerGuardado);
  const [abierta, setAbierta] = useState(false);
  const [paso, setPaso] = useState<"resumen" | "preguntas">("resumen");
  const [actual, setActual] = useState<string | null>(null);
  const pasadas = useRef(new Set<string>());
  const avisoEn = useRef(0);
  const ahora = useRef({ lideres, hilos, sidActivo, slugs, compartiendo });
  ahora.current = { lideres, hilos, sidActivo, slugs, compartiendo };

  useVolver(useCallback((desde: number) => {
    const { sidActivo: sid } = ahora.current;
    setVuelta({ desde, hasta: ahoraS(), sid, escribia: ocupado(sid) });
  }, []));

  // Entró tocando un aviso: va a ese chat y nada se le pone encima.
  useEffect(() => fuente.alAbrirEspera(() => {
    avisoEn.current = Date.now();
    setAbierta(false);
  }), []);

  // Volvió: con los chats ya a la vista se arma la pila, y sólo sube si algo pasó y la persona no está en otra cosa.
  useEffect(() => {
    if (!vuelta || !listos) return;
    let vivo = true;
    const empezo = Date.now();
    const reloj = setTimeout(() => {
      const { lideres: ls, hilos: hs, slugs: sl } = ahora.current;
      const filas = trabajaron(ls, hs, vuelta.desde);
      if (!filas.length) return void setVuelta(null);
      const ids = new Set(filas.map((f) => f.sid));
      void juntar(ls.filter((l) => ids.has(l.id) || l.pide || l.espera?.motivo === "pide"), hs, sl, vuelta.desde).then((preguntas) => {
        if (!vivo) return;
        const nueva: Pila = { desde: vuelta.desde, hasta: vuelta.hasta, filas, preguntas };
        const no = vuelta.escribia || ahora.current.compartiendo || ahora.current.sidActivo !== vuelta.sid || ocupado(ahora.current.sidActivo) || Date.now() - avisoEn.current < TARDE_MS || Date.now() - empezo > TARDE_MS;
        pasadas.current = new Set();
        setActual(null);
        setPaso("resumen");
        setPila(nueva);
        setAbierta(MODO.captura === "dormias" ? !MODO.variante?.includes("pastilla") : !no);
        guardar(nueva);
        setVuelta(null);
      });
    }, MODO.datosFijos ? 0 : ASENTAR_MS);
    return () => {
      vivo = false;
      clearTimeout(reloj);
    };
  }, [vuelta, listos]);

  const sids = useMemo(() => [...new Set(pila?.preguntas.map((p) => p.sid) ?? [])], [pila]);
  const pedidos = usePedidos(sids);
  const tablero = useTableroDejado(sids.length > 0);
  /** Por chat, todas sus abiertas; de la pila, las que siguen abiertas. */
  const porChat = useMemo(() => {
    const dueno = tablero?.columnas["espera-dueno"] ?? [];
    return new Map(sids.map((sid) => {
      const claves = new Set(pila!.preguntas.filter((p) => p.sid === sid).map((p) => p.clave));
      const tandas = tandasPendientes(enCurso(sid).pide);
      // Del tablero, sólo las de esta pila; del modelo, todas: una tanda se manda entera.
      const abiertas = abiertasDelChat(tandas, dueno).filter((x) => x.origen === "modelo" || claves.has(x.clave));
      return [sid, { tandas, abiertas }] as const;
    }));
  }, [sids, pila, pedidos, tablero]);
  const orden = useMemo(() => pila?.preguntas.map((p) => deClave(p.sid, p.clave)) ?? [], [pila]);
  const abiertas = useMemo(
    () => new Set((pila?.preguntas ?? []).filter((p) => porChat.get(p.sid)?.abiertas.some((x) => x.clave === p.clave)).map((p) => deClave(p.sid, p.clave))),
    [pila, porChat],
  );
  const enVista = paso === "preguntas" ? vigente(orden, abiertas, pasadas.current, actual) : null;
  useEffect(() => {
    if (paso === "preguntas" && enVista !== actual && enVista !== null) setActual(enVista);
  }, [paso, enVista, actual]);
  const terminada = abierta && paso === "preguntas" && enVista === null;

  const cerrar = useCallback(() => setAbierta(false), []);
  useEffect(() => {
    if (!terminada) return;
    const reloj = setTimeout(cerrar, LISTO_MS);
    return () => clearTimeout(reloj);
  }, [terminada, cerrar]);

  if (!pila) return null;
  const faltan = abiertas.size;
  if (!abierta) {
    if (!faltan) return null;
    return createPortal(
      <button type="button" className="dm-pastilla" data-dormias-pastilla onClick={() => (setPaso("preguntas"), setAbierta(true))}>
        <Moon size={16} strokeWidth={2} aria-hidden="true" />
        {t(faltan === 1 ? "dormias.falta1" : "dormias.faltanN", { n: faltan })}
      </button>,
      document.body,
    );
  }

  const pregunta = enVista ? pila.preguntas[orden.indexOf(enVista)] : undefined;
  const chat = pregunta ? porChat.get(pregunta.sid) : undefined;
  return createPortal(
    <Mazo alCerrar={cerrar} atras={paso === "resumen" ? Math.min(2, faltan) : Math.min(2, Math.max(0, faltan - 1))} clave={paso === "resumen" ? "resumen" : (enVista ?? "listo")}>
      {paso === "resumen" ? (
        <Resumen
          pila={pila}
          faltan={faltan}
          alElegir={() => (faltan ? setPaso("preguntas") : cerrar())}
          alAbrir={(sid) => {
            alAbrirChat(sid);
            cerrar();
          }}
          alCerrar={cerrar}
        />
      ) : pregunta && chat ? (
        <>
          <header className="dm-cab">
            <Quien l={lideres.find((l) => l.id === pregunta.sid)} />
            <span className="dm-n">{t("pregunta.tanda", { n: orden.indexOf(enVista!) + 1, total: orden.length })}</span>
            <Cruz alCerrar={cerrar} />
          </header>
          <div className="dm-cuerpo">
            <Pregunta
              sid={pregunta.sid}
              tandas={chat.tandas}
              abiertas={chat.abiertas}
              clave={pregunta.clave}
              alMandar={(texto) => void alAvisar(pregunta.sid, texto)}
              seguir={() => {
                pasadas.current.add(enVista!);
                setActual(siguiente(orden, abiertas, pasadas.current, enVista));
              }}
            />
          </div>
        </>
      ) : (
        <div className="dm-listo" role="status">
          <Cruz alCerrar={cerrar} />
          <span className="dm-hecho">
            <Check size={40} strokeWidth={2.4} aria-hidden="true" />
          </span>
          <h2>{t("dormias.listo")}</h2>
          <p>{t("dormias.siguen")}</p>
        </div>
      )}
    </Mazo>,
    document.body,
  );
});

/** El velo, las tarjetas de atrás y la de adelante: se cierra con Escape, con Atrás del celular o tocando afuera. */
function Mazo({ children, alCerrar, atras, clave }: { children: React.ReactNode; alCerrar: () => void; atras: number; clave: string }) {
  const raiz = useRef<HTMLDivElement>(null);
  const angosto = useAngosto();
  const quieto = useReducedMotion() || MODO.quieto;
  useAtrasHoja(angosto, alCerrar, "dormias");
  // Con una foto en grande encima, Escape es del visor.
  useFoco(raiz, { alCerrar, enfocar: "raiz", ignorar: ".visor-img" });
  return (
    <div className="dm" data-dormias>
      <div className="dm-velo" onClick={alCerrar} />
      <div ref={raiz} className="dm-mazo" role="dialog" aria-modal="true" aria-label={t("dormias.nombre")} tabIndex={-1}>
        {Array.from({ length: atras }, (_, k) => (
          <div key={k} className="dm-atras" data-k={k + 1} aria-hidden="true" />
        ))}
        <AnimatePresence initial={false}>
          <motion.section
            key={clave}
            className="dm-tarjeta"
            data-que={clave === "resumen" || clave === "listo" ? clave : "pregunta"}
            initial={quieto ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, x: 0, y: 0, rotate: 0 }}
            exit={quieto ? { opacity: 0, zIndex: 3 } : { opacity: 0, x: "-70%", rotate: -6, zIndex: 3, pointerEvents: "none" }}
            transition={{ duration: quieto ? 0.12 : 0.22, ease: [0.2, 0, 0, 1] }}
          >
            {children}
          </motion.section>
        </AnimatePresence>
      </div>
    </div>
  );
}

function Cruz({ alCerrar }: { alCerrar: () => void }) {
  return (
    <button type="button" className="dm-x" aria-label={t("dormias.cerrar")} data-tip={t("dormias.cerrar")} onClick={alCerrar}>
      <X size={18} strokeWidth={2} aria-hidden="true" />
    </button>
  );
}

function LogoDe({ modelo }: { modelo: string | null }) {
  return (
    <span className="dm-logo" aria-hidden="true">
      <Logo empresa={empresaDe(modelo)} modelo={modelo ?? undefined} />
    </span>
  );
}

function Quien({ l }: { l: Lider | undefined }) {
  return (
    <span className="dm-quien">
      <LogoDe modelo={l?.modelo ?? null} />
      <span>{l?.nombre || t("lider.sesionJefe")}</span>
    </span>
  );
}

function Resumen({ pila, faltan, alElegir, alAbrir, alCerrar }: { pila: Pila; faltan: number; alElegir: () => void; alAbrir: (sid: string) => void; alCerrar: () => void }) {
  const noche = MODO.captura === "dormias" ? !MODO.variante?.includes("tarde") : fueDeNoche(pila.desde, pila.hasta);
  const n = pila.filas.length;
  const conPregunta = new Set(pila.preguntas.map((p) => p.sid));
  return (
    <>
      <header className="dm-tapa">
        <Moon className="dm-luna" size={36} strokeWidth={1.8} aria-hidden="true" />
        <div>
          <h2>{t(noche ? "dormias.titulo" : "dormias.tituloDia")}</h2>
          <p>{t(n === 1 ? "dormias.trabajo1" : "dormias.trabajaronN", { n })}</p>
        </div>
        <Cruz alCerrar={alCerrar} />
      </header>
      <ul className="dm-filas">
        {pila.filas.map((f) => {
          const quedo: Quedo = conPregunta.has(f.sid) ? "pregunta" : f.quedo;
          return (
            <li key={f.sid}>
              <button type="button" className="dm-fila" data-quedo={quedo} onClick={() => alAbrir(f.sid)}>
                <LogoDe modelo={f.modelo} />
                <span className="dm-fila-n">{f.nombre || t("lider.sesionJefe")}</span>
                <span className="dm-fila-q">{t(QUEDO[quedo])}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <button type="button" className="dm-boton" onClick={alElegir}>
        {faltan ? t("dormias.paraElegir", { n: faltan }) : t("dormias.listo")}
      </button>
    </>
  );
}
