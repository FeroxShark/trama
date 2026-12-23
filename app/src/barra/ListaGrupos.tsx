// La lista de chats en carpetas por proyecto. Arriba, «Calientes»: los proyectos con algo que te espera, corre o sigue tibio, con esos chats
// siempre a la vista; abajo, «Demás proyectos». Plegar esconde sólo lo frío, y el encabezado dice si ahí adentro algo murió, te espera o está
// para integrar. La lógica: `grupos-logica.ts`. Arrastrar (el encabezado ordena, un chat sobre otro proyecto se mueve): `arrastre.ts`.
import { memo, useMemo, type ReactNode } from "react";
import { ChevronRight, CircleX, Folder, GitMerge, Hand, Zap } from "lucide-react";
import { GENERAL } from "../datos/contrato";
import { t as tr } from "../i18n";
import { useIdioma } from "../i18n/react";
import { IcCelular } from "../ui/iconos";
import { MarcaModelo } from "../ui/MarcaModelo";
import { pintorEdad } from "../tiempo";
import type { Item, Rama } from "./arbol";
import { CARPETAS } from "./arrastre";
import { Estado, pintorReciente, Queda, Worker, Workers } from "./Calientes";
import type { Caliente } from "./calientes-logica";
import { OTRAS } from "./claude-code";
import { cuentaCorta } from "./cuenta";
import { friasVisibles, ocultoDe, type Grupo } from "./grupos-logica";
import { RenglonLider, RenglonSuelto } from "./ListaPlana";
import type { EntradaPlana } from "./lista-plana-logica";
import { EtiquetaMaquina } from "./Maquina";
import { MarcaProyecto } from "./MarcaProyecto";
import { Reloj } from "./piezas";
import { estiloProyecto } from "./Riel";
import { esTactil } from "../angosto";
import "./lista-grupos.css";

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
};

export function ListaGrupos(p: Props) {
  useIdioma();
  const { vivos, demas, controles } = p;
  const n = vivos.reduce((s, g) => s + g.calientes.length + g.sueltos.length, 0);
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
            {demas.map((g) => (
              <GrupoProyecto key={g.proyecto} g={g} vivo={false} p={p} />
            ))}
          </div>
        </section>
      ) : null}
    </>
  );
}

function GrupoProyecto({ g, vivo, p }: { g: Grupo; vivo: boolean; p: Props }) {
  const nombre = p.nombreDe(g.proyecto);
  const abierto = p.abierto(g.proyecto);
  const frias = friasVisibles(g, abierto, p.activa);
  const resto = g.frias.length - frias.length;
  const pliega = !p.fijo && (g.frias.length > 0 || g.otros > 0);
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
  return (
    <div className="gl-proy" style={estiloProyecto(g.proyecto)} data-proyecto={g.proyecto} data-fuera={g.proyecto === OTRAS ? "" : undefined} data-mueve={mueve ? g.proyecto : undefined} data-grupo={mueve ? CARPETAS : undefined}>
      <h4 className="gl-cab-fila">
        <button
          type="button"
          className="gl-cab"
          data-carpeta={g.proyecto}
          aria-expanded={pliega ? abierto : undefined}
          aria-label={etiqueta}
          data-tip={!esTactil() && senales.length ? senales.map((s) => s.t).join(" · ") : undefined}
          onClick={() => pliega && p.alAlternar(g.proyecto)}
        >
          <MarcaProyecto proyecto={g.proyecto} nombre={nombre} />
          <span className="gl-nom" data-aqui={tr("barra.moverAqui")}>{nombre}</span>
          {senales.map(({ k, I, n, t }, i) => (
            <span key={t} className="gl-senal" data-senal={k}>
              <I size={14} strokeWidth={2} aria-hidden="true" />
              {i === 0 ? <span>{t}</span> : n}
            </span>
          ))}
          {vivo ? <span className="gl-mas">{mas}</span> : (
            <>
              {!senales.length && cuando ? <Reloj className="gl-mas" pintor={cuando} /> : null}
              <span className="gl-n">{cuentaCorta(cuenta)}</span>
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
          {g.sueltos.map(({ item }) => (
            <Worker key={item.h.id} it={item} proyecto={nombre} abierto={p.activa === item.h.id} cursor={p.cursor === item.h.id} alAbrir={p.alAbrirWorker} acciones={p.accionesSuelta} />
          ))}
        </ul>
      ) : null}
      {frias.length ? <ul className="lp-lista">{frias.map((e) => <Frio key={e.clave} e={e} nombre={nombre} p={p} />)}</ul> : null}
      {abierto && g.otros > 0 && !p.fijo ? <div className="gl-otros">{p.otros(g.proyecto)}</div> : null}
    </div>
  );
}

type PropsVivo = { c: Caliente; elegida: boolean; plegada: boolean; mueve: boolean; workerAbierto: string | null; cursor: string | null; alPlegar: (sid: string) => void; alAbrirLider: (id: string) => void; alAbrirWorker: (id: string) => void };

const Vivo = memo(function Vivo({ c, elegida, plegada, mueve, workerAbierto, cursor, alPlegar, alAbrirLider, alAbrirWorker }: PropsVivo) {
  useIdioma();
  const l = c.lider;
  const titulo = l.nombre || tr("lider.sesionJefe");
  const pintor = useMemo(() => (c.estado === "reciente" ? pintorReciente(l.actividad) : null), [c.estado, l.actividad]);
  return (
    <li className="cal-isla" data-estado={c.estado} data-mueve={mueve ? l.id : undefined} data-grupo={mueve ? `caliente:${c.proyecto}` : undefined}>
      <button type="button" className="cal-abrir" data-lider={l.id} aria-current={elegida ? "true" : undefined} onClick={() => alAbrirLider(l.id)}>
        <span className="cal-cuerpo">
          <span className="cal-r1">
            <span className="cal-tit-chat" data-titulo="" title={titulo}>{titulo}</span>
            <Estado estado={c.estado} pintor={pintor} />
          </span>
          <span className="cal-r2">
            {l.modelo?.trim() ? <MarcaModelo modelo={l.modelo} effort={l.effort} tam="compacto" /> : null}
            {l.remota ? (
              <span className="celular" role="img" aria-label={tr("lider.celular")} data-tip={tr("lider.celular")}>
                <IcCelular size={14} strokeWidth={1.8} aria-hidden />
              </span>
            ) : null}
            <EtiquetaMaquina maquina={l.maquina} size={14} />
            <Queda modelo={l.modelo} vence={l.cache_vence} />
          </span>
        </span>
      </button>
      <Workers titulo={titulo} workers={c.workers} plegada={plegada} alPlegar={() => alPlegar(l.id)} workerAbierto={workerAbierto} cursor={cursor} alAbrirWorker={alAbrirWorker} />
    </li>
  );
});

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
      <Workers titulo={l.nombre || tr("lider.sesionJefe")} workers={r.vivas} plegada={p.plegados(r)} alPlegar={() => p.alPlegar(r)} workerAbierto={p.activa} cursor={p.cursor} alAbrirWorker={p.alAbrirWorker} acciones={(it) => p.acciones(e, it)} />
    </li>
  );
}
