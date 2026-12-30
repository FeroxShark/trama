// El riel de la barra (tablero #2964, variante «filas y columnas»). Ancho: la marca, el resumen «Te necesita · Corriendo · Para integrar»
// (tocar uno filtra), los proyectos en tres grupos con su estado en palabras, el uso de cada motor y los íconos de los paneles. Angosto:
// las mismas filas hechas fichas, con anillo y marca (× falló, ? te necesita, cuántos corren). Es un solo árbol en los dos modos: el
// cambio (botón o Ctrl+B) lo anima el CSS (`riel-lista.css`) sin rearmar nada. Una pestaña del color del proyecto, del lado del borde,
// dice cuál se está filtrando y cuál se está mirando. Con `contenido` (columna única) el riel ancho es el marco: cabecera, resumen en una
// fila, ese contenido, uso y pie.
import { useEffect, useRef, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import { ChevronsLeft, ChevronsRight, CircleX, CircleQuestionMark, Folders, GitMerge, Hand, Home, LayoutGrid, PanelLeft, type LucideIcon } from "lucide-react";
import { GENERAL } from "../datos/contrato";
import { MODO } from "../modo";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { pintorDura, pintorEdad } from "../tiempo";
import { Girando } from "../ui/Girando";
import { OTRAS } from "./claude-code";
import { cuentaCorta } from "./cuenta";
import { useMenuAvisos } from "./AvisosRiel";
import { AvisoCelu } from "./AvisoCelu";
import "./actualizar-celu.css";
import { carcasa, carcasaActualiza } from "../carcasa";
import { descartar, useIconos, useMonogramas } from "./Logo";
import { monogramaDe, tonoRiel } from "./logo-logica";
import { Marca } from "./Marca";
import { MarcaTejida } from "./MarcaTejida";
import { MiniTejido } from "./MiniTejido";
import { hilosDe, hilosWindows } from "./tejido";
import { useTejido } from "./tejido-estado";
import { nombreCarpeta } from "./arbol";
import { latir } from "./latido";
import { Reloj } from "./piezas";
import { useTitulos } from "./titulos";
import { ariaProyecto, GRUPOS_RIEL, grupoDe, RESUMENES, type FichaProyecto, type GrupoRiel, type ModoRiel, type Resumen } from "./riel-lista-logica";

type Props = {
  fichas: readonly FichaProyecto[];
  /** El proyecto que filtra la lista; `null`: todos. */
  filtro: string | null;
  /** El proyecto de lo que está abierto a la derecha. */
  viendo: string | null;
  alFiltrar: (proyecto: string | null) => void;
  alOcultar: () => void;
  /** Clic derecho en un proyecto. */
  alMenu: (proyecto: string, e: MouseEvent<HTMLButtonElement>) => void;
  modo: ModoRiel;
  /** Achicar o agrandar; sin esto (celular) el riel queda angosto y sin botón. */
  alModo?: () => void;
  cuentas: Record<Resumen, number>;
  /** El resumen que está filtrando. */
  ver: Resumen | null;
  alVer: (v: Resumen) => void;
  /** «Todos»: sin filtro de proyecto ni de resumen. */
  alTodos: () => void;
  /** Los avisos (`AvisosRiel`): actualización, novedades, la otra máquina y lo demás. */
  avisos?: ReactNode;
  /** El uso de los motores. */
  cupos: ReactNode;
  /** Los íconos de los paneles. */
  pie: ReactNode;
  /**
   * Con esto y el riel ancho, el riel es el marco de la columna única: en lugar de «Todos» y las fichas va este contenido (que se
   * desplaza solo: la zona no recorta, para no cortar sus desplegables) y el resumen va en una fila. Angosto no lo usa: los monogramas.
   */
  contenido?: ReactNode;
  /** En el celular, las fichas y el pie enmarcan la lista de ancho completo. */
  celular?: boolean;
  /** Sólo en el marco: los controles del panel de Chats, en la cabecera. */
  controles?: ReactNode;
  /** En el marco y en el celular: el buscador con el «+», al lado de la marca (arriba de todo). */
  buscar?: ReactNode;
  /** En el marco y en el celular: el historial de chats, al final del renglón de los contadores. */
  historial?: ReactNode;
};

/** El color de un proyecto, el mismo en su ficha del riel y en su encabezado de la lista. */
export const estiloProyecto = (proyecto: string): CSSProperties => ({ "--h": tonoRiel(proyecto) }) as CSSProperties;

const ICONO: Record<Exclude<Resumen, "corriendo">, LucideIcon> = { necesita: Hand, integrar: GitMerge };
const CLAVE_RESUMEN = { necesita: "riel.res.necesita", corriendo: "riel.res.corriendo", integrar: "riel.res.integrar" } as const;
const CLAVE_GRUPO = { necesita: "riel.res.necesita", corriendo: "riel.res.corriendo", quieto: "riel.grupo.quieto" } as const;

export function Riel({ fichas, filtro, viendo, alFiltrar, alMenu, alOcultar, modo, alModo, cuentas, ver, alVer, alTodos, avisos, cupos, pie, contenido, controles, celular, buscar, historial }: Props) {
  useIdioma();
  const titulos = useTitulos();
  const iconos = useIconos();
  // Los mismos monogramas que la cabecera de cada carpeta (sin repetir, de todo el registry).
  const mapa = useMonogramas();
  const hayVivo = fichas.some((f) => f.corriendo > 0);
  useEffect(() => {
    if (hayVivo) latir();
  }, [hayVivo]);
  const angosto = modo === "angosto";
  const marco = !angosto && contenido !== undefined;
  const arriba = useRef<HTMLDivElement>(null);
  // Actualizando: la marca se teje, un hilo por paso (tejido.ts). En el celular queda la de siempre.
  const tejido = useTejido();
  const hilos = celular ? null : (hilosDe(tejido.act, tejido.ultimo) ?? hilosWindows(tejido.windows));
  const menu = useMenuAvisos(arriba, angosto);
  // Angosto y con avisos, el logo abre su menú (que también ofrece ocultar la barra).
  const conMenu = angosto && menu.hay;
  const etiquetaLogo = conMenu ? t("riel.av.ver") : t("riel.ocultar");
  const visibles = ver ? fichas.filter((f) => f.cumple[ver]) : fichas;
  const nombreDe = (p: string) => (p === OTRAS ? t("barra.otrasCarpetas") : nombreCarpeta(p, MODO.usuario, t("barra.home"), titulos[p]));

  const fila = (f: FichaProyecto, grupo: GrupoRiel) => {
    const nombre = nombreDe(f.proyecto);
    const src = iconos?.[f.proyecto];
    // El estado en palabras: con el grupo «Te necesita» hace falta decir si además falló.
    const detalle =
      f.estado === "fallo"
        ? [t("riel.estado.fallo"), f.detalle].filter(Boolean).join(" · ")
        : f.estado === "pide"
          ? f.detalle || t("riel.estado.pide")
          : f.estado === "corre"
            ? f.corriendo > 1
              ? t("riel.estado.corriendoN", { n: f.corriendo })
              : f.detalle || t("riel.estado.corre")
            : "";
    const palabra = f.estado === "fallo" ? t("riel.falla", { nombre }) : f.estado === "pide" ? t("riel.pide", { nombre }) : f.estado === "corre" ? t("riel.vivo", { nombre }) : t("riel.quieto", { nombre });
    const Glifo = f.estado === "fallo" ? CircleX : f.estado === "pide" ? CircleQuestionMark : null;
    return (
      <button
        key={f.proyecto}
        type="button"
        className="riel-p"
        style={estiloProyecto(f.proyecto)}
        data-proy={f.proyecto}
        data-estado={f.estado}
        data-quieto={grupo === "quieto" ? "" : undefined}
        data-apagado={f.apagado ? "" : undefined}
        data-viendo={viendo === f.proyecto ? "" : undefined}
        aria-pressed={filtro === f.proyecto}
        aria-label={ariaProyecto(palabra, f, detalle)}
        data-tip={angosto ? (detalle ? `${nombre}\n${detalle}` : nombre) : undefined}
        onClick={() => alFiltrar(filtro === f.proyecto ? null : f.proyecto)}
        onContextMenu={(e) => alMenu(f.proyecto, e)}
      >
        <span className="riel-ficha" aria-hidden="true">
          {f.proyecto === OTRAS ? (
            <Folders strokeWidth={2} />
          ) : f.proyecto === GENERAL ? (
            <Home strokeWidth={2} />
          ) : src ? (
            <img className="pr-img" src={src} alt="" draggable={false} onError={() => descartar(f.proyecto)} />
          ) : (
            monogramaDe(mapa, f.proyecto, titulos[f.proyecto]).toLowerCase()
          )}
          {f.estado !== "quieto" ? (
            <span className="riel-mk" data-at={f.estado}>
              {f.estado === "fallo" ? "×" : f.estado === "pide" ? "?" : f.corriendo || ""}
            </span>
          ) : null}
          {f.corriendo > 0 ? (
            <span className="riel-punto">
              <span className="onda" />
            </span>
          ) : null}
        </span>
        <span className="riel-tx" aria-hidden="true">
          <span className="riel-n">{nombre}</span>
          {detalle ? (
            <span className="riel-s">
              {Glifo ? <Glifo strokeWidth={2} /> : null}
              <span>{detalle}</span>
              {f.estado !== "pide" && f.desde > 0 ? (
                <Reloj className="riel-s-t" pintor={f.estado === "corre" ? pintorDura(f.desde, "· ") : pintorEdad(f.desde, "· ")} />
              ) : null}
            </span>
          ) : null}
        </span>
        {f.estado === "quieto" && f.desde > 0 ? <Reloj className="riel-d" aria-hidden="true" pintor={pintorEdad(f.desde)} /> : null}
      </button>
    );
  };

  const etiquetaModo = angosto ? t("riel.agrandar") : t("riel.achicar");
  const proyectos = (
    <>
      <button type="button" className="riel-todos" aria-pressed={filtro === null && ver === null} aria-label={t("riel.todoTip")} onClick={alTodos}>
        <LayoutGrid strokeWidth={1.8} aria-hidden="true" />
        <span className="riel-todos-l">{t("riel.todosProyectos")}</span>
        <span className="riel-todos-n">{cuentaCorta(fichas.length)}</span>
        <span className="riel-todos-c">{t("riel.todo")}</span>
      </button>
      <nav className="riel-proys" aria-label={t("riel.aria")} data-guia="riel">
        {GRUPOS_RIEL.map((g) => {
          const de = visibles.filter((f) => grupoDe(f.estado) === g);
          return de.length ? (
            <div key={g} className="riel-grupo" data-grupo-riel={g}>
              <h2 className="riel-g">{t(CLAVE_GRUPO[g])}</h2>
              {de.map((f) => fila(f, g))}
            </div>
          ) : null;
        })}
      </nav>
    </>
  );
  // Arriba de todo, el buscador y el «+» (en el marco y en el celular); los contadores van un renglón más abajo, después de los proyectos.
  const conCabeza = celular || marco;
  const resumen = (
    <div className="riel-res" role="group" aria-label={t("riel.res.aria")}>
      {RESUMENES.map((r) => {
        const Icono = r === "corriendo" ? null : ICONO[r];
        const n = cuentas[r];
        const nombre = t(CLAVE_RESUMEN[r]);
        return (
          <button
            key={r}
            type="button"
            className="riel-r"
            data-res={r}
            data-cero={n === 0 ? "" : undefined}
            aria-pressed={ver === r}
            // Sin nada no filtra (quedaría la lista vacía), pero si era el filtro puesto se puede quitar.
            aria-disabled={n === 0 && ver !== r ? true : undefined}
            aria-label={`${nombre}: ${n}`}
            data-tip={angosto || marco ? `${nombre}: ${n}` : undefined}
            onClick={() => (n > 0 || ver === r) && alVer(r)}
          >
            {Icono ? <Icono strokeWidth={2} aria-hidden="true" /> : <Girando activo={n > 0} strokeWidth={2} />}
            {/* En la cabecera la palabra es corta, para que entren los tres y el historial; el nombre entero sigue para el lector y el globo. */}
            <span className="riel-r-t">{conCabeza && r === "integrar" ? t("riel.res.integrarCorto") : nombre}</span>
            <b>{cuentaCorta(n)}</b>
          </button>
        );
      })}
      {conCabeza ? historial : null}
    </div>
  );
  return (
    <div className="riel" data-celular={celular ? "" : undefined} data-modo={modo} data-marco={marco ? "" : undefined} data-cabeza={conCabeza ? "" : undefined}>
      <div ref={arriba} className="riel-arriba" data-menu={menu.abierto ? "" : undefined}>
        <div className="riel-cab">
          <button
            type="button"
            className="riel-logo"
            aria-label={etiquetaLogo}
            data-tip={menu.abierto ? undefined : etiquetaLogo}
            data-avisos={conMenu ? "" : undefined}
            aria-expanded={conMenu ? menu.abierto : undefined}
            onClick={conMenu ? menu.alternar : alOcultar}
          >
            {hilos ? <MarcaTejida hilos={hilos} className="riel-marca" /> : <Marca className="riel-marca" />}
            <PanelLeft className="riel-ocultar" size={18} strokeWidth={1.8} aria-hidden="true" />
          </button>
          {conCabeza ? buscar : null}
          {alModo ? (
            <button type="button" className="riel-modo" aria-label={etiquetaModo} aria-keyshortcuts="Control+B" data-tip={`${etiquetaModo} · Ctrl+B`} onClick={alModo}>
              {angosto ? <ChevronsRight strokeWidth={1.8} aria-hidden="true" /> : <ChevronsLeft strokeWidth={1.8} aria-hidden="true" />}
            </button>
          ) : null}
          {marco ? controles : null}
        </div>
        {celular && !carcasa() && !carcasaActualiza ? <AvisoCelu /> : null}
        {angosto && !celular ? <MiniTejido alTocar={menu.alternar} /> : null}
        <div className="riel-avisos" role="group" aria-label={t("riel.av.menu")}>
          {avisos}
          {conMenu ? (
            <button
              type="button"
              className="ra-ocultar"
              onClick={() => {
                menu.cerrar();
                alOcultar();
              }}
            >
              <PanelLeft size={14} strokeWidth={1.8} aria-hidden="true" />
              {t("riel.ocultar")}
            </button>
          ) : null}
        </div>
      </div>
      {celular ? (
        <>
          <div className="riel-tira-proyectos">{proyectos}</div>
          {resumen}
          <div className="riel-cont">{contenido}</div>
          <div className="riel-nav-celular">{cupos}{pie}</div>
        </>
      ) : (
        <>
          {resumen}
          {marco ? (
            <div className="riel-cont" data-guia="riel">
              {contenido}
            </div>
          ) : (
            proyectos
          )}
          {cupos}
          {pie}
        </>
      )}
    </div>
  );
}
