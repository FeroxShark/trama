// El marco de Ajustes: el buscador, las categorías y el contenido. En el celular, la lista y el detalle se ven de a uno.
// Cada categoría (`<Cat>`) queda montada aunque no se vea: los bloques que se guardan con la barra de abajo
// conservan su borrador. Qué hay en cada una y cómo se busca: ajustes-nav.ts.
import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { ArrowLeft, BookOpen, Braces, ChevronRight, Cpu, Download, FolderOpen, Gauge, HardDrive, Lock, Plug, Search, Smartphone, SlidersHorizontal, SquareTerminal, UserRound, X, Palette, type LucideIcon } from "lucide-react";
import { useAngosto, useAtras } from "../angosto";
import { carcasa, carcasaActualiza } from "../carcasa";
import { fondoDisponible } from "../fondo";
import { Selector, type Opcion } from "../hilo/Selector";
import { t, type Clave, type ClaveSola } from "../i18n";
import { useIdioma } from "../i18n/react";
import { MODO } from "../modo";
import {
  buscar,
  categoria,
  deVariante,
  detalleDeAjustes,
  efectiva,
  GRUPOS,
  inicial,
  irA,
  marcasDe,
  pendienteDeMostrar,
  presentesDe,
  suscribir,
  varsDe,
  volverACategorias,
  type CatId,
  type Resultado,
  type Salto,
} from "./ajustes-nav";

const TEXTOS: Record<CatId, { nombre: ClaveSola; que: ClaveSola; icono: LucideIcon }> = {
  cuentas: { nombre: "aj.cat.cuentas", que: "aj.cat.cuentasQue", icono: UserRound },
  modelos: { nombre: "aj.cat.modelos", que: "aj.cat.modelosQue", icono: Cpu },
  cupos: { nombre: "aj.cat.cupos", que: "aj.cat.cuposQue", icono: Gauge },
  locales: { nombre: "aj.cat.locales", que: "aj.cat.localesQue", icono: HardDrive },
  opencode: { nombre: "aj.cat.opencode", que: "aj.cat.opencodeQue", icono: Braces },
  dsh: { nombre: "aj.cat.dsh", que: "aj.cat.dshQue", icono: SquareTerminal },
  conectores: { nombre: "aj.cat.conectores", que: "aj.cat.conectoresQue", icono: Plug },
  celular: { nombre: "aj.cat.celular", que: "aj.cat.celularQue", icono: Smartphone },
  actualizaciones: { nombre: "aj.cat.actualizaciones", que: "aj.cat.actualizacionesQue", icono: Download },
  proyectos: { nombre: "aj.cat.proyectos", que: "aj.cat.proyectosQue", icono: FolderOpen },
  privado: { nombre: "aj.cat.privado", que: "aj.cat.privadoQue", icono: Lock },
  apariencia: { nombre: "aj.cat.apariencia", que: "aj.cat.aparienciaQue", icono: Palette },
  general: { nombre: "aj.cat.general", que: "aj.cat.generalQue", icono: SlidersHorizontal },
  guia: { nombre: "aj.cat.guia", que: "aj.cat.guiaQue", icono: BookOpen },
};

/** «Listo» de Apariencia: en el celular vuelve a la lista de Ajustes; en la computadora cierra el panel. */
export const CerrarApariencia = createContext<(() => void) | null>(null);

const CatCtx = createContext<CatId>("general");

/** Existe en esta máquina: Cuentas sólo en el .exe de Windows; Celular, cuando el acceso es editable (lo dice su sección). */
export function hay(c: CatId, presentes = presentesDe()): boolean {
  if (c === "cuentas") return carcasa() !== null;
  if (c === "celular") return presentes.celular === true;
  return true;
}

/** Una categoría: se esconde (sin desmontarse) si no es la elegida. `orden` reparte, dentro de ella, lo que viene de componentes distintos. */
export function Cat({ id, orden, children }: { id: CatId; orden?: number; children: ReactNode }) {
  const activa = useContext(CatCtx);
  return (
    <div className="aj-cat" data-cat={id} hidden={activa !== id} style={orden ? { order: orden } : undefined}>
      {children}
    </div>
  );
}

const textoMarca = (c: CatId, clave: Clave | null | undefined): string | null => {
  if (!clave) return null;
  const v = varsDe(c);
  return v ? (t as (k: Clave, v: Record<string, string>) => string)(clave, v) : (t as (k: Clave) => string)(clave);
};

/** El buscador: cada palabra tiene que estar en el título, la explicación, los sinónimos o la categoría; elegir un resultado salta a su fila. */
function Buscador({ presentes }: { presentes: ReturnType<typeof presentesDe> }) {
  const angosto = useAngosto();
  const [q, setQ] = useState("");
  const [foco, setFoco] = useState(false);
  const [cursor, setCursor] = useState(0);
  const campo = useRef<HTMLInputElement>(null);
  const lista = useId();
  const res: Resultado[] = q.trim() ? buscar(q, t as (k: ClaveSola) => string, (c) => t(TEXTOS[c].nombre), (c, item) => hay(c, presentes) && (!item.soloWindows || carcasaActualiza !== null) && (!item.soloNavegador || fondoDisponible) && (!item.soloEscritorio || !angosto)) : [];
  const abierto = foco && q.trim() !== "";
  const actual = Math.min(cursor, Math.max(res.length - 1, 0));

  const elegir = (r: Resultado) => {
    irA(r.item.cat, r.item.nombre);
    setQ("");
    setCursor(0);
    campo.current?.blur();
  };
  const tecla = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" && res.length) {
      e.preventDefault();
      setCursor((actual + 1) % res.length);
    } else if (e.key === "ArrowUp" && res.length) {
      e.preventDefault();
      setCursor((actual - 1 + res.length) % res.length);
    } else if (e.key === "Enter" && res[actual]) {
      e.preventDefault();
      elegir(res[actual]);
    } else if (e.key === "Escape") {
      // Con algo escrito, Esc lo borra; sin nada, suelta el campo. El panel se cierra con el próximo Esc.
      e.preventDefault();
      e.stopPropagation();
      if (q) setQ("");
      else campo.current?.blur();
    }
  };

  return (
    <div className="aj-busca" role="search">
      <Search size={16} aria-hidden="true" className="aj-busca-i" />
      <input
        ref={campo}
        className="aj-busca-c"
        type="text"
        role="combobox"
        aria-expanded={abierto}
        aria-controls={lista}
        aria-autocomplete="list"
        aria-activedescendant={abierto && res[actual] ? `${lista}-${actual}` : undefined}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        value={q}
        placeholder={t("aj.buscarPh")}
        aria-label={t("aj.buscar")}
        onChange={(e) => {
          setQ(e.target.value);
          setCursor(0);
        }}
        onFocus={() => setFoco(true)}
        onBlur={() => setFoco(false)}
        onKeyDown={tecla}
      />
      {q ? (
        <button type="button" className="aj-busca-x" aria-label={t("aj.limpiar")} data-tip={t("aj.limpiar")} onMouseDown={(e) => e.preventDefault()} onClick={() => { setQ(""); campo.current?.focus(); }}>
          <X size={14} aria-hidden="true" />
        </button>
      ) : null}
      {abierto ? (
        <ul id={lista} className="aj-res" role="listbox" aria-label={t("aj.resultados")}>
          {res.length ? (
            res.map((r, i) => (
              <li
                key={r.item.nombre}
                id={`${lista}-${i}`}
                role="option"
                aria-selected={i === actual}
                className="aj-res-f"
                onMouseDown={(e) => e.preventDefault()}
                onMouseMove={() => i !== actual && setCursor(i)}
                onClick={() => elegir(r)}
              >
                <span className="aj-res-t">
                  <span className="aj-res-n">{r.titulo}</span>
                  <span className="aj-res-c">{r.cat}</span>
                </span>
                {r.desc ? <span className="aj-res-d">{r.desc}</span> : null}
              </li>
            ))
          ) : (
            <li className="aj-res-vacio" role="status">
              {t("aj.sinResultados", { q: q.trim() })}
            </li>
          )}
        </ul>
      ) : null}
    </div>
  );
}

/** Al saltar desde el buscador (o desde un botón de otra categoría): la fila (`data-opc`) se trae a la vista y se resalta un instante (opacidad, una vez). */
function useResaltar(activa: CatId, salto: Salto | null, cont: RefObject<HTMLDivElement | null>, visible: boolean) {
  useEffect(() => {
    if (!salto || !visible) return;
    const raiz = cont.current;
    if (!raiz) return;
    const el = [...raiz.querySelectorAll<HTMLElement>("[data-opc]")].find((x) => x.dataset.opc === salto.opc && x.offsetParent !== null);
    if (!el) return;
    el.scrollIntoView({ block: "center" });
    // Con `foco` (p. ej. «Poner clave»): el cursor queda en el primer campo de la fila, listo para pegar.
    if (salto.foco) el.querySelector<HTMLElement>("input:not([disabled]), textarea:not([disabled])")?.focus({ preventScroll: true });
    el.setAttribute("data-resalta", "");
    const id = setTimeout(() => el.removeAttribute("data-resalta"), 1400);
    return () => {
      clearTimeout(id);
      el.removeAttribute("data-resalta");
    };
  }, [activa, salto?.n, visible]);
}

export function AjustesMarco({ children, alCerrar }: { children: ReactNode; alCerrar?: () => void }) {
  useIdioma();
  const angosto = useAngosto();
  const pedida = useSyncExternalStore(suscribir, categoria);
  const detalle = useSyncExternalStore(suscribir, detalleDeAjustes);
  const presentes = useSyncExternalStore(suscribir, presentesDe);
  const marcas = useSyncExternalStore(suscribir, marcasDe);
  const salto = useSyncExternalStore(suscribir, pendienteDeMostrar);
  const cont = useRef<HTMLDivElement>(null);
  const lista = useRef<HTMLDivElement>(null);
  const botonAtras = useRef<HTMLButtonElement>(null);
  const desplazamiento = useRef(0);
  const ultimoDetalle = useRef<CatId | null>(null);
  // Las capturas nacen en la categoría de lo que muestran.
  const captura = MODO.captura === "ajustes" || MODO.captura === "ajustes-tema" || MODO.captura === "ajustes-cierre" || MODO.captura === "ajustes-sin-contestar" || MODO.captura === "ajustes-sudo";
  if (captura && pedida === null) {
    inicial(MODO.captura === "ajustes-cierre" ? "cupos" : (deVariante(MODO.variante) ?? (MODO.captura === "ajustes-tema" ? "apariencia" : MODO.captura === "ajustes-sin-contestar" || MODO.captura === "ajustes-sudo" ? "general" : "modelos")));
  }
  const [detalleCaptura, mostrarDetalleCaptura] = useState(captura && MODO.variante !== "cuentas-lista");
  const activa = efectiva((c) => hay(c, presentes));
  const verDetalle = angosto && (detalle === activa || detalleCaptura);
  const verLista = angosto && !verDetalle;
  const cerrarDetalle = useCallback(() => {
    mostrarDetalleCaptura(false);
    volverACategorias();
  }, []);
  const volver = useAtras(verDetalle, cerrarDetalle, "ajustes");
  useLayoutEffect(() => {
    if (verDetalle) {
      ultimoDetalle.current = activa;
      if (cont.current) cont.current.scrollTop = 0;
      if (!salto?.foco) botonAtras.current?.focus({ preventScroll: true });
    } else if (verLista && lista.current) {
      const anterior = ultimoDetalle.current;
      ultimoDetalle.current = null;
      lista.current.scrollTop = desplazamiento.current;
      if (anterior) lista.current.querySelector<HTMLButtonElement>(`.aj-it[data-cat="${anterior}"]`)?.focus({ preventScroll: true });
    }
  }, [activa, verDetalle, verLista]);
  useResaltar(activa, salto, cont, !verLista);

  // Una ventana de escritorio también puede tener un panel angosto si convive con la barra.
  const opciones: Opcion[] = angosto ? [] : GRUPOS.flatMap((g) =>
    g.cats.filter((c) => hay(c, presentes)).map((c) => {
      const m = textoMarca(c, marcas[c]);
      return { id: c, nombre: t(TEXTOS[c].nombre), desc: m ?? t(TEXTOS[c].que), grupo: t(g.titulo), marca: m ? <span className="aj-punto" aria-hidden="true" /> : undefined };
    }),
  );

  return (
    <CatCtx.Provider value={activa}>
      <div className="aj-raiz" data-detalle={verDetalle ? "" : undefined}>
        <div className="aj">
          <div className="aj-lista" ref={lista} hidden={verDetalle} onScroll={(e) => { desplazamiento.current = e.currentTarget.scrollTop; }}>
            <Buscador presentes={presentes} />
            <nav className="aj-nav" aria-label={t("aj.categorias")}>
              {GRUPOS.map((g) => {
                const delGrupo = g.cats.filter((c) => hay(c, presentes));
                if (!delGrupo.length) return null;
                return (
                  <div key={g.id} className="aj-gr" role="group" aria-labelledby={`aj-gr-${g.id}`}>
                    <span className="aj-gr-t" id={`aj-gr-${g.id}`}>
                      {t(g.titulo)}
                    </span>
                    {delGrupo.map((c) => {
                      const { icono: Icono } = TEXTOS[c];
                      const m = textoMarca(c, marcas[c]);
                      return (
                        <button key={c} type="button" className="aj-it" data-cat={c} aria-current={!angosto && c === activa ? "page" : undefined} onClick={() => irA(c)}>
                          <Icono size={16} aria-hidden="true" />
                          <span className="aj-it-x">
                            <span className="aj-it-n">{t(TEXTOS[c].nombre)}</span>
                            {m ? <span className="aj-it-m">{m}</span> : null}
                          </span>
                          {angosto ? <ChevronRight size={16} className="aj-it-ir" aria-hidden="true" /> : null}
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </nav>
          </div>
          {!angosto ? (
            <div className="aj-sel pn-sel pn-abajo">
              <Selector etiqueta={t("aj.categorias")} opciones={opciones} valor={activa} alElegir={(id) => irA(id as CatId)} reserva={[]} />
            </div>
          ) : null}
          {verDetalle ? (
            <button className="aj-volver" ref={botonAtras} type="button" onClick={volver}>
              <ArrowLeft size={18} aria-hidden="true" /> {t("panel.ajustes")}
            </button>
          ) : null}
          <div className="aj-cont" ref={cont} hidden={verLista}>
            <header className="aj-cab">
              <h2 className="aj-t">{t(TEXTOS[activa].nombre)}</h2>
              {/* Modelos ya abre con su propia introducción: repetirla acá sería leer lo mismo dos veces. */}
              {activa === "modelos" ? null : <p className="aj-sub">{t(TEXTOS[activa].que)}</p>}
            </header>
            <CerrarApariencia.Provider value={angosto ? volver : (alCerrar ?? null)}>{children}</CerrarApariencia.Provider>
          </div>
        </div>
      </div>
    </CatCtx.Provider>
  );
}
