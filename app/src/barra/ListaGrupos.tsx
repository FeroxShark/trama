// La lista de chats en carpetas por proyecto. Arriba, «Calientes»: los proyectos con algo que te necesita, terminó, corre o sigue tibio, con esos
// chats siempre a la vista; abajo, «Demás proyectos». Plegar esconde sólo lo frío, y el encabezado dice si ahí adentro algo murió, te necesita o está
// para integrar. La lógica: `grupos-logica.ts`. Arrastrar (el encabezado ordena, un chat sobre otro proyecto se mueve): `arrastre.ts`.
import { memo, useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight, CircleX, Folder, GitMerge, Hand, Zap } from "lucide-react";
import { GENERAL } from "../datos/contrato";
import { t as tr } from "../i18n";
import { useIdioma } from "../i18n/react";
import { IcCelular } from "../ui/iconos";
import { Girando } from "../ui/Girando";
import { MarcaSinSalir } from "./MarcaSinSalir";
import { useCompactando } from "../hilo/compactando";
import { MarcaModelo } from "../ui/MarcaModelo";
import { marcaModelo } from "../ui/marca-modelo";
import { cacheAplica } from "../../electron/cache";
import { pintorEdad } from "../tiempo";
import type { Item, Rama } from "./arbol";
import { CARPETAS } from "./arrastre";
import { Dibujito } from "./Dibujito";
import { dichoDeGesto, FraseChat, LogoChat, useGesto } from "./LogoChat";
import type { GestoChat } from "./gesto-logica";
import { prepararViaje } from "./vuelo-logo";
import { callaCompactando, Estado, pintorEstado, Queda, textoQueda, Worker, Workers } from "./Calientes";
import type { Caliente } from "./calientes-logica";
import { OTRAS } from "./claude-code";
import { cuentaCorta } from "./cuenta";
import { ICONO_ESTADO, PALABRA_ESTADO } from "./Espera";
import { esLaAbierta, friasVisibles, ocultoDe, type Grupo } from "./grupos-logica";
import { RenglonLider, RenglonSuelto } from "./ListaPlana";
import { Fallidos, Iguales, SinTerminar } from "./SinTerminar";
import { juntar } from "./sin-terminar";
import type { EntradaPlana } from "./lista-plana-logica";
import { nombreMaquina, useMaquinas } from "../maquinas";
import { latir } from "./latido";
import { EtiquetaMaquina } from "./Maquina";
import { MarcaProyecto } from "./MarcaProyecto";
import { alTocarProyecto, chatsDelMenu, MenuProyecto, type ChatMenu } from "./MenuProyecto";
import { Reloj, useEnFila } from "./piezas";
import { estiloProyecto } from "./Riel";
import { esTactil, useAngosto } from "../angosto";
import "./lista-grupos.css";

/** Cuántos proyectos sin nada caliente se ven de entrada en la computadora. */
const PROYECTOS_A_LA_VISTA = 5;
/** La clave con la que se recuerda «N proyectos más» (ningún proyecto se llama así). */
const DEMAS = "·demas";

type Props = {
  vivos: readonly Grupo[];
  demas: readonly Grupo[];
  /** El historial, a la derecha del primer título. */
  controles?: ReactNode;
  nombreDe: (proyecto: string) => string;
  abierto: (proyecto: string) => boolean;
  /** Filtrando por el resumen todo va abierto y no se pliega. */
  fijo: boolean;
  alAlternar: (proyecto: string) => void;
  /** Lo abierto a la derecha: `lider:<sid>` o el id de un worker. */
  activa: string | null;
  cursor: string | null;
  calPlegados: ReadonlySet<string>;
  alPlegarCaliente: (sid: string) => void;
  plegados: (r: Rama) => boolean;
  alPlegar: (r: Rama) => void;
  alAbrirLider: (id: string) => void;
  alAbrirWorker: (id: string) => void;
  resueltos: ReadonlySet<string>;
  integrar: ReadonlySet<string>;
  nuevo: (it: Item) => boolean;
  acciones: (e: EntradaPlana, it: Item | null) => ReactNode;
  accionesSuelta: (it: Item) => ReactNode;
  /** Las conversaciones de Claude Code y los archivados del proyecto, al final del grupo abierto. */
  otros: (proyecto: string) => ReactNode;
  arrastra: boolean;
  /** Un chat nuevo en ese proyecto (el «+» de su menú). */
  alNueva: (proyecto: string) => void;
};

export function ListaGrupos(p: Props) {
  useIdioma();
  const { vivos, demas, controles } = p;
  const n = vivos.reduce((s, g) => s + g.calientes.length + g.sueltos.length, 0);
  const angosto = useAngosto();
  // En la computadora, con algo caliente arriba, de «Demás proyectos» se ven los primeros y el resto queda detrás de «N proyectos más».
  // Nunca se esconde uno abierto, el del chat que se mira ni uno que tenga algo que decir (murió, espera, para integrar).
  const topa = !angosto && vivos.length > 0 && !p.fijo && demas.length > PROYECTOS_A_LA_VISTA + 1;
  const todos = topa && p.abierto(DEMAS);
  const visibles = !topa || todos ? demas : demas.filter((g, i) => i < PROYECTOS_A_LA_VISTA || p.abierto(g.proyecto) || g.frias.some((e) => esLaAbierta(e.rama, p.activa)) || Object.values(ocultoDe(g.frias, p)).some(Boolean));
  const escondidos = demas.length - visibles.length;
  return (
    <>
      {vivos.length ? (
        <section className="calientes gl" data-seccion="calientes" aria-label={tr("calientes.aria")}>
          <div className="tit-fila">
            <h3 className="cal-cab" data-tip={tr("calientes.tip")}>
              <Zap className="cal-ico" size={16} strokeWidth={2} aria-hidden="true" />
              <span className="cal-tit">{tr("calientes.titulo")}</span>
              <span className="cal-n">{n}</span>
            </h3>
            {controles}
          </div>
          {vivos.map((g) => (
            <GrupoProyecto key={g.proyecto} g={g} vivo p={p} />
          ))}
        </section>
      ) : null}
      {demas.length ? (
        <section className="lista-plana gl" data-seccion="demas" aria-label={tr(vivos.length ? "grupo.demas" : "grupo.proyectos")}>
          <div className="tit-fila">
            <h3 className="cal-cab">
              <Folder className="cal-ico" size={16} strokeWidth={2} aria-hidden="true" />
              <span className="cal-tit">{tr(vivos.length ? "grupo.demas" : "grupo.proyectos")}</span>
              <span className="cal-n">{demas.length}</span>
            </h3>
            {vivos.length ? null : controles}
          </div>
          <div className="gl-quietos">
            {visibles.map((g) => (
              <GrupoProyecto key={g.proyecto} g={g} vivo={false} p={p} />
            ))}
            {escondidos || todos ? (
              <button type="button" className="gl-masproy" aria-expanded={todos} onClick={() => p.alAlternar(DEMAS)}>
                {todos ? tr("barra.verMenos") : tr(escondidos === 1 ? "grupo.proyMas1" : "grupo.proyMasN", { n: escondidos })}
                <ChevronDown size={13} strokeWidth={2} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </section>
      ) : null}
    </>
  );
}

function GrupoProyecto({ g, vivo, p }: { g: Grupo; vivo: boolean; p: Props }) {
  const angosto = useAngosto();
  const nombre = p.nombreDe(g.proyecto);
  const abierto = p.abierto(g.proyecto);
  const frias = friasVisibles(g, abierto, p.activa);
  const resto = g.frias.length - frias.length;
  const pliega = !p.fijo && (g.frias.length > 0 || g.otros > 0 || !!g.noTerminados);
  const o = ocultoDe(abierto ? [] : g.frias.filter((e) => !frias.includes(e)), p);
  // Lo más urgente con su palabra; lo demás, con ícono y número. El lector de pantalla oye todo.
  const senales = [
    o.murieron ? { k: "fallo", I: CircleX, n: o.murieron, t: tr(o.murieron === 1 ? "grupo.murio1" : "grupo.murioN", { n: o.murieron }) } : null,
    o.fallaron ? { k: "fallo", I: CircleX, n: o.fallaron, t: tr(o.fallaron === 1 ? "grupo.fallo1" : "grupo.falloN", { n: o.fallaron }) } : null,
    o.esperan ? { k: "espera", I: Hand, n: o.esperan, t: tr(o.esperan === 1 ? "grupo.espera1" : "grupo.esperaN", { n: o.esperan }) } : null,
    o.integrar ? { k: "integrar", I: GitMerge, n: o.integrar, t: tr("riel.res.integrar") } : null,
  ].filter((x) => x !== null);
  const reciente = g.frias.reduce((m, e) => Math.max(m, e.reciente), 0);
  const cuando = useMemo(() => (reciente > 0 ? pintorEdad(reciente) : null), [reciente]);
  const cuenta = g.frias.length || g.otros;
  const mas = !pliega ? "" : abierto ? tr("barra.verMenos") : resto > 0 ? tr("grupo.mas", { n: cuentaCorta(resto) }) : g.otros ? tr("grupo.mas", { n: cuentaCorta(g.otros) }) : "";
  const etiqueta = [nombre, ...senales.map((s) => s.t), vivo ? mas : tr(cuenta === 1 ? "grupo.chats1" : "grupo.chatsN", { n: cuenta })].filter(Boolean).join(", ");
  const mueve = p.arrastra && g.proyecto !== GENERAL && g.proyecto !== OTRAS;
  // En la computadora, un proyecto quieto y plegado abre su menú al costado. Desplegado («Ver todos»), tocarlo lo pliega.
  const toque = alTocarProyecto({ vivo, angosto, pliega, abierto });
  const conMenu = toque === "menu";
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const idMenu = useId();
  const cerrarMenu = (volver: boolean) => {
    if (volver) menu?.focus();
    setMenu(null);
  };
  const conElMenu = (hacer: () => void) => {
    cerrarMenu(true);
    hacer();
  };
  return (
    <div className="gl-proy" style={estiloProyecto(g.proyecto)} data-proyecto={g.proyecto} data-fuera={g.proyecto === OTRAS ? "" : undefined} data-mueve={mueve ? g.proyecto : undefined} data-grupo={mueve ? CARPETAS : undefined}>
      <h4 className="gl-cab-fila">
        <button
          type="button"
          className="gl-cab"
          data-carpeta={g.proyecto}
          aria-expanded={conMenu ? !!menu : pliega ? abierto : undefined}
          aria-haspopup={conMenu ? "menu" : undefined}
          aria-controls={conMenu && menu ? idMenu : undefined}
          aria-label={etiqueta}
          data-tip={!esTactil() && !menu && senales.length ? senales.map((s) => s.t).join(" · ") : undefined}
          onClick={(e) => {
            if (conMenu) setMenu(menu ? null : e.currentTarget);
            else if (toque) p.alAlternar(g.proyecto);
          }}
          onContextMenu={() => setMenu(null)}
        >
          <MarcaProyecto proyecto={g.proyecto} nombre={nombre} />
          <span className="gl-nom" data-aqui={tr("barra.moverAqui")}>{nombre}</span>
          {senales.map(({ k, I, n, t }, i) => (
            <span key={t} className="gl-senal" data-senal={k}>
              <I size={14} strokeWidth={2} aria-hidden="true" />
              {i === 0 ? <span data-n={n}>{t}</span> : n}
            </span>
          ))}
          {vivo ? <span className="gl-mas">{mas}</span> : (
            <>
              {!senales.length && cuando ? <Reloj className="gl-mas" pintor={cuando} /> : null}
              {cuenta ? <span className="gl-n">{cuentaCorta(cuenta)}</span> : null}
            </>
          )}
          {pliega ? <ChevronRight className="gl-flecha" size={15} strokeWidth={2} aria-hidden="true" /> : null}
        </button>
      </h4>
      {g.calientes.length ? (
        <ul className="cal-lista">
          {g.calientes.map((c) => (
            <Vivo key={c.lider.id} c={c} elegida={p.activa === `lider:${c.lider.id}`} plegada={p.calPlegados.has(c.lider.id)} mueve={p.arrastra} workerAbierto={p.activa} cursor={p.cursor} alPlegar={p.alPlegarCaliente} alAbrirLider={p.alAbrirLider} alAbrirWorker={p.alAbrirWorker} />
          ))}
        </ul>
      ) : null}
      {g.sueltos.length ? (
        <ul className="cal-wlista gl-sueltos" aria-label={tr("calientes.sinLider")}>
          {juntar(g.sueltos, (s) => s.item).map((j) => {
            const filas = j.de.map(({ item }) => (
              <Worker key={item.h.id} it={item} proyecto={nombre} unRenglon={!angosto && p.activa !== item.h.id} abierto={p.activa === item.h.id} cursor={p.cursor === item.h.id} alAbrir={p.alAbrirWorker} acciones={p.accionesSuelta} />
            ));
            return j.de.length === 1 ? filas : <Iguales key={j.clave} titulo={j.titulo} items={j.de.map((s) => s.item)}>{filas}</Iguales>;
          })}
        </ul>
      ) : null}
      {frias.length || (abierto && (!!g.noTerminados || (g.otros > 0 && !p.fijo))) ? (
        <div className="gl-anteriores">
          {frias.length ? (
            <>
              <h5 className="gl-corte">
                <span>{tr("grupo.anteriores")}</span>
                {abierto ? <span className="gl-corte-n">{frias.length}</span> : null}
              </h5>
              <ul className="lp-lista">{frios(frias, nombre, p)}</ul>
            </>
          ) : null}
          {abierto && (!!g.noTerminados || (g.otros > 0 && !p.fijo)) ? (
            <div className="gl-resto">
              <SinTerminar proyecto={g.proyecto} />
              {g.otros > 0 && !p.fijo ? <div className="gl-otros">{p.otros(g.proyecto)}</div> : null}
            </div>
          ) : null}
        </div>
      ) : null}
      {conMenu && menu ? (
        <MenuProyecto
          id={idMenu}
          ancla={menu}
          nombre={nombre}
          cuenta={cuentaCorta(cuenta)}
          chats={chatsDelMenu(g.frias, p)}
          alCerrar={cerrarMenu}
          alAbrir={(c: ChatMenu) => conElMenu(() => (c.lider ? p.alAbrirLider(c.id) : p.alAbrirWorker(c.id)))}
          alNuevo={g.proyecto === OTRAS ? undefined : () => conElMenu(() => p.alNueva(g.proyecto))}
          alVerTodos={() => conElMenu(() => p.alAlternar(g.proyecto))}
        />
      ) : null}
    </div>
  );
}

type PropsVivo = { c: Caliente; elegida: boolean; plegada: boolean; mueve: boolean; workerAbierto: string | null; cursor: string | null; alPlegar: (sid: string) => void; alAbrirLider: (id: string) => void; alAbrirWorker: (id: string) => void };

const Vivo = memo(function Vivo({ c, elegida, plegada, mueve, workerAbierto, cursor, alPlegar, alAbrirLider, alAbrirWorker }: PropsVivo) {
  useIdioma();
  const angosto = useAngosto();
  const l = c.lider;
  const titulo = l.nombre || tr("lider.sesionJefe");
  const g = useGesto(c);
  const pintor = useMemo(() => pintorEstado(c.estado, l.actividad, l.sigueSolo?.cuando), [c.estado, l.actividad, l.sigueSolo?.cuando]);
  const celu = l.remota ? (
    <span className="celular" role="img" aria-label={tr("lider.celular")} data-tip={tr("lider.celular")}>
      <IcCelular size={14} strokeWidth={1.8} aria-hidden />
    </span>
  ) : null;
  return (
    <li className="cal-isla" data-estado={c.estado} data-mueve={mueve ? l.id : undefined} data-grupo={mueve ? `caliente:${c.proyecto}` : undefined}>
      {angosto ? (
        <button type="button" className="cal-abrir" data-lider={l.id} aria-current={elegida ? "true" : undefined} onClick={(e) => (prepararViaje(e.currentTarget), alAbrirLider(l.id))}>
          <LogoChat sid={l.id} modelo={l.modelo} estado={c.estado} gesto={g.gesto} marca={g.gesto === "quieto" ? null : <Dibujito g={g} />} />
          <span className="cal-cuerpo">
            <span className="cal-r1">
              <span className="cal-tit-chat" data-titulo="" title={titulo}>{titulo}</span>
              {/* Con la frase abajo, «Corriendo» queda para el lector: el logo y la frase ya lo dicen. */}
              {g.frase ? <span className="sr-only"><Estado sid={l.id} estado={c.estado} pintor={pintor} /></span> : <Estado sid={l.id} estado={c.estado} pintor={pintor} />}
            </span>
            <span className="cal-r2">
              <MarcaSinSalir id={l.id} />
              {g.frase ? <FraseChat frase={g.frase} /> : l.modelo?.trim() ? <MarcaModelo modelo={l.modelo} effort={l.effort} tam="compacto" /> : null}
              {celu}
              <EtiquetaMaquina maquina={l.maquina} size={14} />
              <Queda modelo={l.modelo} vence={l.cache_vence} />
            </span>
          </span>
        </button>
      ) : (
        <Renglon c={c} g={g} titulo={titulo} elegida={elegida} pintor={pintor} celu={celu} alAbrir={alAbrirLider} />
      )}
      <Workers titulo={titulo} workers={c.workers} plegada={plegada} alPlegar={() => alPlegar(l.id)} workerAbierto={workerAbierto} cursor={cursor} alAbrirWorker={alAbrirWorker} />
      <Fallidos sid={l.id} />
    </li>
  );
});

/**
 * El chat en la computadora: el logo del modelo (con su dibujito: el gesto mientras trabaja, el ícono del estado si no), el título y, abajo,
 * la frase de lo que hace o la palabra del estado. Dos renglones siempre, así la fila no cambia de alto al pasar de un estado a otro.
 * Con qué modelo y esfuerzo habla va escrito sólo en el abierto; en los demás, en el globo (mouse y teclado) y para el lector de pantalla.
 */
function Renglon({ c, g, titulo, elegida, pintor, celu, alAbrir }: { c: Caliente; g: GestoChat; titulo: string; elegida: boolean; pintor: ReturnType<typeof pintorEstado>; celu: ReactNode; alAbrir: (id: string) => void }) {
  const l = c.lider;
  const maquinas = useMaquinas();
  const corre = c.estado === "corre";
  useEffect(() => {
    if (corre) latir();
  }, [corre]);
  const marca = marcaModelo(l.modelo, l.effort);
  const modelo = marca ? [marca.nombre, marca.esfuerzo].filter(Boolean).join(" · ") : null;
  const palabra = c.estado === "reciente" ? null : PALABRA_ESTADO[c.estado];
  // Compactando: las hojas y la palabra a la vista, como la tarjeta. Si necesita algo, se cortó o terminó, manda eso.
  const compacta = useCompactando(l.id) !== null && !callaCompactando(c.estado);
  // El globo se arma al entrar, así el tiempo que dice es el de ahora.
  const ayuda = () => {
    const queda = l.cache_vence != null && cacheAplica(l.modelo) ? l.cache_vence - Math.floor(Date.now() / 1000) : 0;
    return [
      titulo,
      compacta ? tr("hace.compactando") : c.estado === "sigue" ? pintor!(Date.now() / 1000).texto : palabra ? tr(palabra) : null,
      compacta ? null : dichoDeGesto(g),
      modelo,
      l.maquina ? tr("maquina.de", { maquina: nombreMaquina(maquinas, l.maquina) }) : null,
      queda > 0 ? `${tr("calientes.cache")}: ${textoQueda(queda)}` : null,
    ].filter(Boolean).join("\n");
  };
  const alEntrar = ({ currentTarget }: { currentTarget: HTMLElement }) => {
    currentTarget.dataset.tip = ayuda();
  };
  const Icono = ICONO_ESTADO[c.estado];
  const dibujo = compacta ? null : g.gesto !== "quieto" ? <Dibujito g={g} /> : corre ? <Girando size={11} strokeWidth={2.4} /> : <Icono size={11} strokeWidth={2.4} />;
  const frase = !compacta && g.frase;
  const cuerpo = useEnFila();
  return (
    <button type="button" className="cal-abrir" data-renglon="" data-lider={l.id} aria-current={elegida ? "true" : undefined} data-tip={ayuda()} onPointerEnter={alEntrar} onFocus={alEntrar} onClick={() => alAbrir(l.id)}>
      <LogoChat sid={l.id} modelo={l.modelo} estado={c.estado} gesto={g.gesto} marca={dibujo} />
      <span className="cal-cuerpo" ref={cuerpo}>
        <span className="cal-r1">
          <span className="cal-tit-chat" data-titulo="">{titulo}</span>
          {celu}
          {elegida ? null : <EtiquetaMaquina maquina={l.maquina} size={14} soloOtra />}
          {/* En el abierto va abajo; acá sólo si abajo no entra (lista-grupos.css). */}
          <Queda modelo={l.modelo} vence={l.cache_vence} />
        </span>
        <span className="cal-r2">
          <MarcaSinSalir id={l.id} />
          {compacta ? (
            <span className="cal-est" data-estado="corre" data-compactando>{tr("hace.compactando")}</span>
          ) : frase ? (
            <>
              <span className="sr-only" data-estado={c.estado}>{palabra ? tr(palabra) : null}</span>
              <FraseChat frase={frase} />
            </>
          ) : pintor ? (
            <span className="cal-est" data-estado={c.estado}><Reloj pintor={pintor} /></span>
          ) : palabra ? (
            <span className="cal-est" data-estado={c.estado}>{tr(palabra)}</span>
          ) : null}
          {marca && elegida ? <MarcaModelo modelo={l.modelo} effort={l.effort} tam="compacto" tip={false} /> : null}
          {elegida ? <EtiquetaMaquina maquina={l.maquina} size={13} /> : null}
          {elegida ? <Queda modelo={l.modelo} vence={l.cache_vence} /> : null}
        </span>
        {modelo && !elegida ? <span className="sr-only">{modelo}</span> : null}
      </span>
    </button>
  );
}

/** Los chats fríos; los sueltos con el mismo título van juntos en una fila. */
function frios(frias: readonly EntradaPlana[], nombre: string, p: Props) {
  const una = (e: EntradaPlana) => <Frio key={e.clave} e={e} nombre={nombre} p={p} />;
  const sueltos = juntar(frias.filter((e) => !e.rama.lider && e.rama.vivas[0]), (e) => e.rama.vivas[0]!).filter((j) => j.de.length > 1);
  return frias.map((e) => {
    const j = sueltos.find((x) => x.de.includes(e));
    if (!j) return una(e);
    return j.de[0] === e ? <Iguales key={j.clave} titulo={j.titulo} items={j.de.map((x) => x.rama.vivas[0]!)}>{j.de.map(una)}</Iguales> : null;
  });
}

function Frio({ e, nombre, p }: { e: EntradaPlana; nombre: string; p: Props }) {
  const { rama: r } = e;
  const l = r.lider;
  const integra = [...r.vivas, ...r.viejas].some((it) => p.integrar.has(it.h.id));
  if (!l) {
    const it = r.vivas[0];
    if (!it) return null;
    const sel = p.activa === it.h.id;
    return (
      <li className={sel ? "lp-fila isla-elegida" : "lp-fila"} data-proyecto={e.proyecto} data-fila={it.h.id}>
        <RenglonSuelto it={it} nombre={nombre} elegido={sel} cursor={p.cursor === it.h.id} nuevo={p.nuevo(it)} resueltos={p.resueltos} alAbrir={p.alAbrirWorker} acciones={p.acciones(e, it)} />
      </li>
    );
  }
  return (
    <li className="lp-fila" data-proyecto={e.proyecto} data-mueve={p.arrastra ? l.id : undefined} data-grupo={p.arrastra ? `lider:${e.proyecto}` : undefined}>
      <RenglonLider l={l} nombre={nombre} integrar={integra} elegido={p.activa === r.clave} alAbrir={p.alAbrirLider} acciones={p.acciones(e, null)} />
      <Fallidos sid={l.id} />
      <Workers titulo={l.nombre || tr("lider.sesionJefe")} workers={r.vivas} plegada={p.plegados(r)} alPlegar={() => p.alPlegar(r)} workerAbierto={p.activa} cursor={p.cursor} alAbrirWorker={p.alAbrirWorker} acciones={(it) => p.acciones(e, it)} />
    </li>
  );
}
