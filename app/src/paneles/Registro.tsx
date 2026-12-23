// «Registro»: qué se fue cambiando en cada proyecto y cuánto (electron/registro-cambios.ts; las cuentas, en registro-vista.ts).
// Una fila por proyecto con el número de la semana y una columna por día, todas con la misma escala. Sólo existe con el panel abierto:
// se suscribe al montarse y se suelta al cerrar.
import { ChevronRight, Flame, LoaderCircle, Minus, TrendingUp, TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import type { CambiosProyecto, EstadoProyecto, ProyectoRegistro, Registro as Datos } from "../../electron/registro-contrato";
import { useAngosto } from "../angosto";
import { fuenteRegistro } from "../datos/registro";
import { locale, t } from "../i18n";
import { mensaje } from "../puente";
import { latir } from "../barra/latido";
import { ErrorCarga } from "./ErrorCarga";
import { Vacio } from "./Vacio";
import {
  alto, aLaVista, comparacion, diaDeColumna, diasDe, ordenEstable, parteUso, QUIETOS_A_LA_VISTA, RANGOS, renglones, repartir, reparto, tope,
  type Rango, type Renglon,
} from "./registro-vista";
import { alPedirRegistro, hallarPedido, pedidoAtendido, proyectoPedido } from "./registro-pedido";
import "./registro-pantalla.css";

/** El chat que lanzó un cambio: su título (null: la barra no lo tiene, no se muestra nada) y abrirlo (devuelve por qué no, o null). */
export type ChatsRegistro = { titulo(id: string): string | null; abrir(id: string): Promise<string | null> };

const CUANTOS = 60;
// Como el boceto: cuatro en la compu y tres en el celular, así la fila abierta no tapa las otras.
const RENGLONES = 4;
const RENGLONES_CEL = 3;

// Lo que se recuerda entre aperturas del panel: se vuelve a ver en el acto y donde se había dejado.
let ultimo: Datos | null = null;
let recordado: { rango: Rango; abierta: string | null; todas: boolean } = { rango: 30, abierta: null, todas: false };

const numero = (n: number) => n.toLocaleString(locale());
const cambios = (n: number) => t(n === 1 ? "reg.cambios1" : "reg.cambiosN", { n: numero(n) });
const diaMes = (f: Date) => t("est.diaMes", { d: f.getDate(), m: f.getMonth() + 1 });
const uso = (parte: number) => {
  const p = parteUso(parte);
  return t("reg.pct", { n: String(p) });
};

const ESTADO: Record<EstadoProyecto, { icono: typeof Flame; clave: "reg.caliente" | "reg.movimiento" | "reg.tranquilo" }> = {
  caliente: { icono: Flame, clave: "reg.caliente" },
  movimiento: { icono: TrendingUp, clave: "reg.movimiento" },
  tranquilo: { icono: Minus, clave: "reg.tranquilo" },
};

/** `inicial`: para dibujarla ya con datos (pruebas). */
export function Registro({ chats, inicial }: { chats: ChatsRegistro; inicial?: Datos }) {
  const [datos, setDatos] = useState<Datos | null>(inicial ?? ultimo);
  const [error, setError] = useState<string | null>(null);
  const [intento, setIntento] = useState(0);
  const [vista, setVista] = useState(recordado);
  const { rango, abierta, todas } = vista;
  const cambiar = useCallback((x: Partial<typeof recordado>) => setVista((v) => (recordado = { ...v, ...x })), []);
  const orden = useRef<string[]>([]);

  useEffect(() => {
    let vivo = true;
    // Dos avisos seguidos: sólo vale la respuesta del último pedido.
    let pedido = 0;
    const leer = () => {
      const mio = ++pedido;
      fuenteRegistro.leer().then(
        (r) => {
          if (!vivo || mio !== pedido) return;
          if (r.version !== 1) return setError(t("error.version", { que: t("panel.registro"), v: r.version, conozco: 1 }));
          setError(null);
          setDatos((ultimo = r));
        },
        (e) => vivo && mio === pedido && setError(mensaje(e)),
      );
    };
    leer();
    const soltar = fuenteRegistro.alCambio(leer);
    return () => {
      vivo = false;
      soltar();
    };
  }, [intento]);

  // «Ver en el Registro» desde un chat: ese proyecto, desplegado, a la vista y con el foco.
  const pedido = useSyncExternalStore(alPedirRegistro, proyectoPedido, proyectoPedido);
  const [ir, setIr] = useState<string | null>(null);
  useEffect(() => {
    if (!pedido || !datos) return;
    const p = hallarPedido(datos.proyectos, pedido);
    pedidoAtendido();
    if (!p) return;
    cambiar({ abierta: p.slug });
    setIr(p.slug);
  }, [pedido, datos, cambiar]);
  const llegado = useCallback(() => setIr(null), []);

  const actualizando = !!datos?.actualizando;
  useEffect(() => (actualizando ? latir() : undefined), [actualizando]);

  const reintentar = () => {
    setError(null);
    setIntento((n) => n + 1);
  };
  if (!datos) return error ? <ErrorCarga error={error} alReintentar={reintentar} /> : <Cargando />;
  if (!datos.proyectos.length && !datos.rotos.length) return <Vacio titulo={t("reg.vacioT")} texto={t("reg.vacioP")} />;

  const { filas: conCambios, quietos } = repartir(datos.proyectos, abierta);
  const filas = ordenEstable(conCambios, orden.current, abierta);
  orden.current = filas.map((p) => p.slug);
  const { vistas, resto } = aLaVista(filas, todas, abierta);
  const max = tope(datos.proyectos, rango);
  const { total7, anterior7 } = datos.total;
  const c = comparacion(total7, anterior7);
  const nuevos = datos.proyectos.filter((p) => p.nuevo).map((p) => p.nombre);

  return (
    <div className="rg" data-rango={rango}>
      <div className="rg-cab">
        <p className="rg-total">
          <b>{cambios(total7)}</b> {t("reg.en7")}
          {c.como === "sinAntes" ? null : <>, {c.como === "igual" ? t("reg.igual") : t(c.como === "mas" ? "reg.mas" : "reg.menos", { n: c.pct })}</>}
        </p>
        <span className="rg-act" role="status">
          {actualizando ? (
            <>
              <LoaderCircle size={14} className="gira-arco" aria-hidden />
              {t("reg.actualizando")}
            </>
          ) : null}
        </span>
        <div className="pn-seg rg-seg" role="group" aria-label={t("reg.periodo")}>
          {RANGOS.map((d) => (
            <button key={d} type="button" aria-pressed={rango === d} onClick={() => cambiar({ rango: d })}>
              {t("est.dias", { n: d })}
            </button>
          ))}
        </div>
      </div>

      {error ? <ErrorCarga error={error} alReintentar={reintentar} /> : null}
      {nuevos.length ? (
        <p className="rg-nuevos">
          {t("reg.nuevos")} <b>{new Intl.ListFormat(locale()).format(nuevos)}</b>
        </p>
      ) : null}

      <div className="rg-cuerpo">
        <section className="rg-tabla" aria-label={t("reg.porProyecto")}>
          {filas.length ? (
            <>
              <Ejes hoy={datos.hoy} rango={rango} />
              <ul className="rg-filas">
                {vistas.map((p) => (
                  <Fila key={p.slug} p={p} rango={rango} max={max} hoy={datos.hoy} generado={datos.generado} chats={chats}
                    abierta={abierta === p.slug} ir={ir === p.slug} alLlegar={llegado} alTocar={() => cambiar({ abierta: abierta === p.slug ? null : p.slug })} />
                ))}
              </ul>
              {resto.length ? (
                <button type="button" className="rg-resto" onClick={() => cambiar({ todas: true })} aria-expanded="false">
                  {resto.map((p) => (
                    <span key={p.slug}>
                      {p.nombre} <b>{numero(p.total7)}</b>
                    </span>
                  ))}
                  <span className="rg-resto-ver">{t("reg.verTodos")}</span>
                </button>
              ) : todas && filas.length > vistas.length - 1 && filas.length > 9 ? (
                <button type="button" className="rg-enlace rg-menos" onClick={() => cambiar({ todas: false })} aria-expanded="true">
                  {t("reg.verMenos")}
                </button>
              ) : null}
              <p className="rg-nota">{t("reg.escala", { n: numero(max) })}</p>
            </>
          ) : (
            <Vacio titulo={t("reg.quietaT")} texto={t("reg.quietaP")} />
          )}
          {datos.rotos.length ? (
            <p className="rg-aviso">
              <TriangleAlert size={14} aria-hidden />
              <span>{t("reg.rotos", { nombres: datos.rotos.join(", ") })}</span>
            </p>
          ) : null}
          {datos.sinGit.length ? <p className="rg-nota">{t("reg.sinGit", { nombres: datos.sinGit.join(", ") })}</p> : null}
        </section>
        <Lado datos={datos} quietos={quietos} />
      </div>
    </div>
  );
}

/** Las fechas de arriba de las columnas. Es un dibujo: cada fila ya dice sus números en su nombre accesible. */
function Ejes({ hoy, rango }: { hoy: string; rango: Rango }) {
  const marcas: { col: number; ancho: number; texto: string; fin?: boolean }[] =
    rango === 7
      ? Array.from({ length: 7 }, (_, i) => ({ col: i + 1, ancho: 1, texto: i === 6 ? t("reg.hoy") : diaMes(diaDeColumna(hoy, i, 7)) }))
      : [
          ...[0, 7, 14].map((i) => ({ col: i + 1, ancho: 5, texto: diaMes(diaDeColumna(hoy, i, 30)) })),
          { col: 24, ancho: 4, texto: diaMes(diaDeColumna(hoy, 23, 30)) },
          { col: 28, ancho: 3, texto: t("reg.hoy"), fin: true },
        ];
  return (
    <div className="rg-ejes" aria-hidden="true">
      <span className="rg-e-nombre">{t("reg.proyecto")}</span>
      <span className="rg-e-cant">{t("reg.col7")}</span>
      <span className="rg-fechas" style={{ "--n": rango } as CSSProperties}>
        {rango === 30 ? <span className="rg-semana">{t("reg.estaSemana")}</span> : null}
        {marcas.map((m) => (
          <span key={m.col} className="rg-marca" data-fin={m.fin || rango === 7 ? "" : undefined} style={{ gridColumn: `${m.col} / span ${m.ancho}` }}>
            {m.texto}
          </span>
        ))}
      </span>
      <span className="rg-e-uso">{t("reg.uso")}</span>
    </div>
  );
}

function Columnas({ p, rango, max, hoy }: { p: ProyectoRegistro; rango: Rango; max: number; hoy: string }) {
  return (
    <span className="rg-dias" style={{ "--n": rango } as CSSProperties} aria-hidden="true">
      {diasDe(p.dias, rango).map((n, i) => (
        <span key={i} className="rg-col" data-semana={i >= rango - 7 ? "" : undefined} data-cero={n ? undefined : ""}
          data-tip={`${diaMes(diaDeColumna(hoy, i, rango))}: ${cambios(n)}`}>
          <span style={n ? { height: `${alto(n, max)}%` } : undefined} />
        </span>
      ))}
    </span>
  );
}

type PropsFila = { p: ProyectoRegistro; rango: Rango; max: number; hoy: string; generado: number; chats: ChatsRegistro; abierta: boolean; ir: boolean; alLlegar: () => void; alTocar: () => void };

function Fila({ p, rango, max, hoy, generado, chats, abierta, ir, alLlegar, alTocar }: PropsFila) {
  const id = useId();
  const boton = useRef<HTMLButtonElement>(null);
  const { icono: Icono, clave } = ESTADO[p.estado];
  // Abrir otra fila cierra la de arriba y corre todo: la tocada se queda donde estaba el dedo.
  const antes = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (antes.current === null || !boton.current) return;
    const caja = boton.current.closest(".pn");
    if (caja) caja.scrollTop += boton.current.getBoundingClientRect().top - antes.current;
    antes.current = null;
  }, [abierta]);
  useEffect(() => {
    if (!ir) return;
    // Un cuadro después: el panel primero toma el foco al montarse.
    const cuadro = requestAnimationFrame(() => {
      // Sólo se corre si no quedó arriba: en la compu suele entrar entera donde está.
      const y = boton.current?.getBoundingClientRect().top ?? 0;
      if (y < 0 || y > window.innerHeight * 0.4) boton.current?.scrollIntoView({ block: "start" });
      boton.current?.focus({ preventScroll: true });
      alLlegar();
    });
    return () => cancelAnimationFrame(cuadro);
  }, [ir, alLlegar]);
  const aria = [p.nombre, t(clave), p.nuevo ? t("reg.nuevo") : "", t("reg.ariaSemana", { c: cambios(p.total7) }), t("reg.ariaMes", { c: cambios(p.total30) }), t("reg.ariaUso", { p: uso(p.uso7.parte) })]
    .filter(Boolean)
    .join(", ");
  return (
    <li className="rg-item" data-estado={p.estado} data-abierta={abierta ? "" : undefined}>
      <button ref={boton} type="button" className="rg-fila" aria-expanded={abierta} aria-controls={abierta ? id : undefined} aria-label={aria}
        onClick={() => {
          antes.current = boton.current!.getBoundingClientRect().top;
          alTocar();
        }}>
        <span className="rg-quien">
          <span className="rg-nombre">
            <b>{p.nombre}</b>
            {p.nuevo ? <span className="rg-nuevo">{t("reg.nuevo")}</span> : null}
          </span>
          <span className="rg-estado">
            <Icono size={13} strokeWidth={2} aria-hidden />
            {t(clave)}
          </span>
          <span className="rg-uso-cel">{t("reg.usoCorto", { p: uso(p.uso7.parte) })}</span>
        </span>
        <span className="rg-cant">
          <b>{numero(p.total7)}</b>
          <small>{t("reg.en30", { n: numero(p.total30) })}</small>
        </span>
        <Columnas p={p} rango={rango} max={max} hoy={hoy} />
        <span className="rg-uso" data-tip={t("reg.usoTip")}>
          {uso(p.uso7.parte)}
        </span>
      </button>
      {abierta ? <Detalle id={id} p={p} generado={generado} chats={chats} /> : null}
    </li>
  );
}

type PropsDetalle = { id: string; p: ProyectoRegistro; generado: number; chats: ChatsRegistro; inicial?: CambiosProyecto };

/** La fila abierta. `inicial`: para dibujarla ya con sus cambios (pruebas). */
export function Detalle({ id, p, generado, chats, inicial }: PropsDetalle) {
  const [c, setC] = useState<CambiosProyecto | null>(inicial ?? null);
  const [error, setError] = useState<string | null>(null);
  const [intento, setIntento] = useState(0);
  const [todo, setTodo] = useState(false);
  const [noAbrio, setNoAbrio] = useState<string | null>(null);
  // Al refrescarse el registro se vuelven a pedir, sin vaciar lo que se está leyendo.
  useEffect(() => {
    let vivo = true;
    fuenteRegistro.cambios(p.nombre, CUANTOS).then(
      (r) => {
        if (!vivo) return;
        setError(null);
        setC(r ?? { proyecto: p.nombre, cambios: [] });
      },
      (e) => vivo && setError(mensaje(e)),
    );
    return () => {
      vivo = false;
    };
  }, [p.nombre, generado, intento]);

  const todos = c ? renglones(c.cambios) : [];
  const corte = useAngosto() ? RENGLONES_CEL : RENGLONES;
  const vistos = todo ? todos : todos.slice(0, corte);
  const tipos = reparto(p.tipos7);
  const abrir = (chat: string) => {
    setNoAbrio(null);
    void chats.abrir(chat).then(setNoAbrio);
  };
  return (
    <div className="rg-detalle" id={id}>
      <ul className="rg-tipos" aria-label={t("reg.porTipo")} hidden={!tipos.length}>
        <li className="rg-tipos-t">{t("reg.estaSemanaDos")}</li>
        {tipos.map(({ tipo, n }) => (
          <li key={tipo} className="rg-tipo" data-tipo={tipo}>
            {t(`reg.tipo.${tipo}`)} <b>{numero(n)}</b>
          </li>
        ))}
      </ul>
      {error ? (
        <ErrorCarga error={error} alReintentar={() => setIntento((n) => n + 1)} />
      ) : !c ? (
        <p className="rg-nota rg-leyendo" role="status">
          {t("reg.leyendo")}
        </p>
      ) : todos.length === 0 ? (
        <p className="rg-nota rg-leyendo">{t("reg.sinCambios")}</p>
      ) : (
        <ul className="rg-cambios" aria-label={t("reg.ultimos")}>
          {vistos.map((r) => (
            <Cambio key={r.clave} r={r} titulo={r.chat ? (chats.titulo(r.chat.id) ?? fuenteRegistro.titulos?.()[r.chat.id] ?? null) : null} alAbrir={abrir} />
          ))}
        </ul>
      )}
      {noAbrio ? (
        <p className="rg-aviso" role="alert">
          <TriangleAlert size={14} aria-hidden />
          <span>{noAbrio}</span>
        </p>
      ) : null}
      {todos.length > corte ? (
        <button type="button" className="rg-enlace" aria-expanded={todo} onClick={() => setTodo(!todo)}>
          {todo ? t("reg.verMenos") : t("reg.verMas", { n: todos.length - corte })}
        </button>
      ) : null}
    </div>
  );
}

function Cambio({ r, titulo, alAbrir }: { r: Renglon; titulo: string | null; alAbrir: (chat: string) => void }) {
  return (
    <li className="rg-cambio">
      <span className="rg-fecha">{diaMes(new Date(r.ts))}</span>
      <span className="rg-tipo" data-tipo={r.tipo ?? "sinTipo"}>
        {t(`reg.tipo.${r.tipo ?? "sinTipo"}`)}
      </span>
      <span className="rg-texto">
        {r.texto}
        {r.mas ? <span className="rg-mas"> {t("reg.yOtros", { n: r.mas })}</span> : null}
      </span>
      {titulo && r.chat ? (
        <button type="button" className="rg-enlace rg-chat" aria-label={t("reg.abrirChat", { titulo })} onClick={() => alAbrir(r.chat!.id)}>
          <span>{titulo}</span>
          <ChevronRight size={13} aria-hidden />
        </button>
      ) : null}
    </li>
  );
}

function Lado({ datos, quietos }: { datos: Datos; quietos: ProyectoRegistro[] }) {
  const [todos, setTodos] = useState(false);
  const { server, configuracion, paquetes, sueltos } = datos.fuera;
  const lugares = (l: { nombre: string; total7: number }[]) => l.filter((x) => x.total7 > 0).map((x) => `${x.nombre} ${numero(x.total7)}`).join(", ") || undefined;
  return (
    <aside className="rg-lado">
      {quietos.length ? (
        <section>
          <h2>{t("reg.quietos")}</h2>
          <ul>
            {(todos ? quietos : quietos.slice(0, QUIETOS_A_LA_VISTA)).map((p) => (
              <li key={p.slug}>
                <span>{p.nombre}</span>
                <span className="rg-dato">{t(p.diasSinTocar === 1 ? "reg.dia1" : "reg.diaN", { n: numero(p.diasSinTocar ?? 0) })}</span>
              </li>
            ))}
          </ul>
          {quietos.length > QUIETOS_A_LA_VISTA ? (
            <button type="button" className="rg-enlace" aria-expanded={todos} onClick={() => setTodos(!todos)}>
              {todos ? t("reg.verMenos") : t("reg.verMas", { n: quietos.length - QUIETOS_A_LA_VISTA })}
            </button>
          ) : null}
        </section>
      ) : null}
      <section>
        <h2>{t("reg.fuera")}</h2>
        <dl>
          <div data-tip={lugares(server.lugares)}>
            <dt>{t("reg.server")}</dt>
            <dd>{cambios(server.total7)}</dd>
          </div>
          <div data-tip={lugares(configuracion.lugares)}>
            <dt>{t("reg.configuracion")}</dt>
            <dd>{cambios(configuracion.total7)}</dd>
          </div>
          {paquetes ? (
            <div>
              <dt>{t("reg.programas")}</dt>
              <dd>
                {t(paquetes.puestos7 === 1 ? "reg.puestos1" : "reg.puestosN", { n: numero(paquetes.puestos7) })}
                <br />
                {t(paquetes.sacados7 === 1 ? "reg.sacados1" : "reg.sacadosN", { n: numero(paquetes.sacados7) })}
              </dd>
            </div>
          ) : null}
          <div>
            <dt>{t("reg.sueltos")}</dt>
            <dd>{t("reg.delUso", { p: uso(sueltos.uso7.parte) })}</dd>
          </div>
        </dl>
        {paquetes ? null : <p className="rg-nota">{t("reg.sinPacman")}</p>}
        <p className="rg-nota">{t("reg.fueraNota")}</p>
      </section>
    </aside>
  );
}

/** El hueco mientras se leen los repos por primera vez: aparece a los 150 ms (si llega antes, no parpadea). */
function Cargando() {
  const [ver, setVer] = useState(false);
  useEffect(() => {
    const id = window.setTimeout(() => setVer(true), 150);
    return () => window.clearTimeout(id);
  }, []);
  return (
    <div className="rg rg-cargando" role="status" aria-busy="true" data-visible={ver ? "" : undefined}>
      {ver ? (
        <>
          <p className="rg-nota">{t("reg.leyendoRepos")}</p>
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="rg-hueco" aria-hidden="true" />
          ))}
        </>
      ) : null}
    </div>
  );
}
