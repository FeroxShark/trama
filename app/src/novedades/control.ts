// Cuándo se abre «Qué cambió» y desde dónde. Va en el arranque: las escenas y la pantalla se bajan aparte, sólo si hacen falta.
import type { ComponentType } from "react";
import { parsearCambios, compararVersiones } from "../../electron/novedades-cambios";
import { fuente } from "../datos/fuente";
import { fotoAdjuntos } from "../hilo/adjuntos";
import { hayGrabacion } from "../hilo/hoja-celular-logica";
import { MODO } from "../modo";
import { abrirAjustes } from "../paneles/ajustes-nav";
import { mirarPagina, queMostrar, seAbreSola, type Tanda } from "./logica";
import type { PropsQueCambio, Salida } from "./QueCambio";
import type { Escena } from "./tipos";

export type Desde = "sola" | "pastilla" | "ajustes";
type Pendiente = { tanda: Tanda; version: string };
export type EstadoQueCambio = {
  /** Sin ver: la pastilla dice «Qué cambió». */
  pendiente: Pendiente | null;
  /** La pantalla abierta. */
  abierta: { tanda: Tanda; version: string | null; desde: Desde; Pantalla: ComponentType<PropsQueCambio> } | null;
  /** Ya se salió de ella en esta sesión: la pastilla se va. */
  vista: boolean;
  /** Cambia con cada salida que merece el aviso «se vuelve a ver en Ajustes». 0: sin aviso. */
  aviso: number;
};

const INICIAL: EstadoQueCambio = { pendiente: null, abierta: null, vista: false, aviso: 0 };
let actual = INICIAL;
let avisos = 0;
const oyentes = new Set<() => void>();
function poner(p: Partial<EstadoQueCambio>) {
  actual = { ...actual, ...p };
  for (const f of oyentes) f();
}
export const estadoQueCambio = () => actual;
export function suscribirQueCambio(f: () => void) {
  oyentes.add(f);
  return () => void oyentes.delete(f);
}

// Quien ya escribió algo no quiere que una pantalla le saque el foco.
let escribio = false;
if (typeof addEventListener === "function") addEventListener("input", () => (escribio = true), { capture: true, once: true });

/** Las escenas del build; los tests ponen las suyas. */
let cargarEscenas = async (): Promise<readonly Escena[]> => (await import("./escenas")).ESCENAS;
const cargarPantalla = async () => (await import("./QueCambio")).default;

let preparo: Promise<void> | null = null;
/** Lee la marca y, si hay versiones sin ver con escenas, deja la tanda pendiente. Una vez por carga. */
export function prepararQueCambio(): Promise<void> {
  return (preparo ??= (async () => {
    const n = await fuente.novedades();
    if (!n.actual || n.queCambio === n.actual) return;
    const tanda = queMostrar(await cargarEscenas(), parsearCambios(n.texto), n.queCambio, n.actual);
    if (tanda.escenas.length) poner({ pendiente: { tanda, version: n.actual } });
  })().catch(() => {}));
}

async function abrir(tanda: Tanda, version: string | null, desde: Desde) {
  const Pantalla = await cargarPantalla();
  poner({ abierta: { tanda, version, desde, Pantalla } });
}

/** Lo que se deja para que las cajas, los diálogos y el dictado recuperados estén a la vista antes de decidir. */
const ASENTAR_MS = 800;
let entro = false;
/** La tapaba la pantalla de actualizar del celular: se vuelve a intentar al salir de ella. */
let trasActualizar: (() => boolean) | null = null;
/** Al entrar, con la lista y los chats ya cargados: se abre sola una vez, salvo que estorbe. */
export async function entrarQueCambio(pide: () => boolean, asentar = ASENTAR_MS) {
  if (entro) return;
  entro = true;
  await prepararQueCambio();
  const p = actual.pendiente;
  if (!p) return;
  // La captura fuerza el estado: sus datos de ejemplo traen chats que esperan respuesta.
  if (MODO.captura !== "que-cambio") {
    await new Promise((r) => setTimeout(r, asentar));
    const pagina = mirarPagina(document);
    const estorbos = { ...pagina, escribio, pide: pide(), borrador: pagina.borrador || fotoAdjuntos().length > 0, dictando: pagina.dictando || hayGrabacion() };
    if (actual.abierta || actual.vista) return;
    if (!seAbreSola(estorbos)) {
      // Después de actualizar desde el celular siempre está el «Listo» encima: sin esto, ahí no se abriría nunca sola.
      if (document.querySelector(".ac")) trasActualizar = pide;
      return;
    }
  }
  await abrir(p.tanda, p.version, "sola").catch(() => {});
}

/** Se cerró la pantalla de actualizar. Si fue lo que tapó «Qué cambió», se intenta otra vez, con los mismos cuidados. */
export function despuesDeActualizar(asentar?: number) {
  const pide = trasActualizar;
  if (!pide) return;
  trasActualizar = null;
  entro = false;
  void entrarQueCambio(pide, asentar);
}

/** La pastilla. */
export function abrirPendiente() {
  const p = actual.pendiente;
  if (p) void abrir(p.tanda, p.version, "pastilla").catch(() => {});
}

/** Las últimas que haya, vistas o no: el renglón de Ajustes. */
async function ultimas() {
  const [n, escenas] = await Promise.all([fuente.novedades(), cargarEscenas()]);
  // En un build sin publicar las escenas son más nuevas que la versión instalada: acá se ven igual.
  const hasta = escenas.reduce((v, e) => (compararVersiones(e.version, v) > 0 ? e.version : v), n.actual ?? "0.0.0");
  return { tanda: queMostrar(escenas, parsearCambios(n.texto), null, hasta), version: n.actual };
}
export const hayQueVer = () => ultimas().then((u) => u.tanda.escenas.length > 0).catch(() => false);
export async function verQueCambio() {
  const u = await ultimas();
  if (u.tanda.escenas.length) await abrir(u.tanda, u.version, "ajustes");
}

let alChat: (() => void) | null = null;
/** La barra dice cómo se vuelve a un chat. */
export function alPedirChat(f: () => void) {
  alChat = f;
  return () => {
    if (alChat === f) alChat = null;
  };
}

/** Salir de cualquier forma la da por vista (y con ella la pastilla de novedades). */
export function salirQueCambio(salida: Salida) {
  const a = actual.abierta;
  if (!a) return;
  if (a.version) {
    fuente.cerrarNovedades(a.version, "queCambio");
    fuente.cerrarNovedades(a.version);
  }
  poner({ abierta: null, pendiente: null, vista: true, aviso: a.desde === "ajustes" ? 0 : ++avisos });
  if (salida === "apariencia") abrirAjustes("apariencia");
  else if (salida === "uso") abrirAjustes("cupos");
  else if (salida === "modelos") abrirAjustes("modelos");
  else if (salida === "historial") abrirAjustes("actualizaciones");
  else if (salida === "chat") alChat?.();
}

export const sacarAviso = () => poner({ aviso: 0 });

/** Para los tests: como al arrancar, con estas escenas. */
export function reiniciarQueCambio(escenas?: readonly Escena[]) {
  actual = INICIAL;
  preparo = null;
  entro = false;
  trasActualizar = null;
  escribio = false;
  if (escenas) cargarEscenas = async () => escenas;
}
