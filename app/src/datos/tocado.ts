// Lo que el usuario tocó en el tablero nuevo y todavía no mandó (src/datos/pendientes.ts, `Respuestas`). Vive
// afuera del componente porque el panel se vuelve a montar cada vez que se abre, y en el main
// (`$HILOS_STATE/pendientes.json`, electron/pendientes.ts) para sobrevivir a un reinicio. Puede haber otra pantalla
// a la vez (el celular): se manda sólo lo que cambió, con su antigüedad, y se vuelve a leer cuando el main avisa.
// Cada cambio se guarda con un respiro (no por tecla) y al cerrar la ventana. En capturas y bench es sólo memoria.
import { useSyncExternalStore } from "react";
import { MODO } from "../modo";
import { main } from "../puente";
import type { ItemId } from "./tablero";
import { OTRA, desdeDisco, podar, preguntaContestada, pruebaContestada, vacias, type ProyectoPend, type RespPregunta, type RespPrueba, type Respuestas } from "./pendientes";

export { desdeDisco };

const GUARDAR_MS = 300;
const LADOS = ["q", "p"] as const;
type Lado = (typeof LADOS)[number];
/** Una respuesta que cambió acá (`valor: null`, se borró) y cuándo. */
type Cambio = { lado: Lado; id: string; valor: RespPregunta | RespPrueba | null; en: number };
type Mapa = Record<string, RespPregunta | RespPrueba>;

let estado: Respuestas = vacias();
let pedido = false;
let timer: ReturnType<typeof setTimeout> | undefined;
/** Lo que falta mandar y lo que está viajando, por `q:<id>` / `p:<id>`: manda sobre lo que se lea mientras tanto. */
let porMandar = new Map<string, Cambio>();
let viajando: Map<string, Cambio> | null = null;
/** Cuándo se tocó cada respuesta (reloj de esta pantalla); sin dato, es de antes de que se anotara. */
const horas = new Map<string, number>();
let lecturas = 0;
const oyentes = new Set<() => void>();
const enDisco = !MODO.fixtures && !!main;

const avisar = () => oyentes.forEach((f) => f());

/** Sólo lo contestado se guarda: una pregunta sin opción o una "otra" vacía no. */
const contestada = (lado: Lado, x: RespPregunta | RespPrueba | undefined) =>
  x && (lado === "q" ? preguntaContestada(x as RespPregunta) : pruebaContestada(x as RespPrueba)) ? x : null;

/** Pone lo nuevo y anota qué cambió, con la hora `en`. */
function poner(r: Respuestas, en = Date.now()) {
  const antes = estado;
  estado = r;
  for (const lado of LADOS) {
    const a = antes[lado] as Mapa;
    const b = r[lado] as Mapa;
    for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (a[id] === b[id]) continue;
      const valor = contestada(lado, b[id]);
      // Un borrador sin contestar (ni ahora ni antes) no sale de esta pantalla.
      if (!valor && !contestada(lado, a[id])) continue;
      porMandar.set(`${lado}:${id}`, { lado, id, valor, en });
      horas.set(`${lado}:${id}`, en);
    }
  }
  avisar();
  if (enDisco && porMandar.size) programar();
}

function programar() {
  clearTimeout(timer);
  timer = setTimeout(() => guardar(), GUARDAR_MS);
}

/** Lo que viaja: cada cambio con su antigüedad (`hace`), que no depende de que los relojes coincidan. */
function mensaje(lote: Map<string, Cambio>) {
  const q: Record<string, object> = {};
  const p: Record<string, object> = {};
  const ahora = Date.now();
  for (const c of lote.values()) (c.lado === "q" ? q : p)[c.id] = { ...(c.valor ?? (c.lado === "q" ? { op: null } : { res: null })), hace: Math.max(0, ahora - c.en) };
  return { cambios: true, q, p };
}

/** De a un envío por vez, para que lleguen en orden; `yaMismo` (al cerrar) no espera al anterior. */
function guardar(yaMismo = false) {
  clearTimeout(timer);
  if (!porMandar.size || !main || (viajando && !yaMismo)) return;
  const lote = porMandar;
  porMandar = new Map();
  viajando = new Map([...(viajando ?? []), ...lote]);
  void main.pendientes.guardar(mensaje(lote)).then(
    () => {
      viajando = null;
      if (porMandar.size) programar();
      // Lo que se mandó pudo perder contra algo más nuevo de otra pantalla: se mira cómo quedó.
      if ([...lote.values()].some((c) => c.valor)) releer();
    },
    () => {
      viajando = null;
      // Vuelve a la fila (sin pisar lo que se tocó después); se reintenta con el próximo cambio o lectura.
      porMandar = new Map([...lote, ...porMandar]);
    },
  );
}

/** Lo leído del main, con lo que todavía no llegó allá encima y los borradores de esta pantalla. */
function aplicar(x: unknown) {
  const nuevo = desdeDisco(x);
  const crudo = (x ?? {}) as Partial<Record<Lado, Record<string, { hace?: unknown }>>>;
  const ahora = Date.now();
  horas.clear();
  for (const lado of LADOS)
    for (const id of Object.keys(nuevo[lado])) {
      const hace = crudo[lado]?.[id]?.hace;
      if (typeof hace === "number") horas.set(`${lado}:${id}`, ahora - hace);
    }
  for (const c of [...(viajando?.values() ?? []), ...porMandar.values()]) {
    const m = nuevo[c.lado] as Mapa;
    if (c.valor) m[c.id] = c.valor;
    else delete m[c.id];
    horas.set(`${c.lado}:${c.id}`, c.en);
  }
  let cambio = false;
  for (const lado of LADOS) {
    const a = estado[lado] as Mapa;
    const b = nuevo[lado] as Mapa;
    for (const [id, v] of Object.entries(a)) if (!(id in b) && !contestada(lado, v)) b[id] = v;
    const ids = Object.keys(b);
    cambio ||= ids.length !== Object.keys(a).length || ids.some((id) => JSON.stringify(a[id]) !== JSON.stringify(b[id]));
  }
  if (!cambio) return;
  estado = nuevo;
  avisar();
}

/** Vuelve a leer lo guardado; de dos lecturas en viaje sólo vale la última. */
function releer() {
  const n = ++lecturas;
  void main!.pendientes
    .leer()
    .then((x) => {
      if (n === lecturas) aplicar(x);
    })
    .catch(() => {});
}

// Lo mismo que hace `volver.ts` con lo suyo: al recargar o cerrar, lo que esté esperando el respiro se va ya.
if (typeof addEventListener === "function") addEventListener("pagehide", () => guardar(true));

/** Para las capturas del proyecto abierto y del chat: un poco de todo contestado (items de `pendientesFijos`). */
export function muestraTocada(): Respuestas {
  const r = vacias();
  r.q[9002] = { op: "c", otra: "" };
  r.q[9004] = { op: OTRA, otra: "atlas-mapas, sin la fecha" };
  if (MODO.captura === "tablero-nuevo-avisar") {
    r.q[9001] = { op: "a", otra: "" };
    r.q[9021] = { op: "b", otra: "" };
  }
  r.p[9011] = { res: "anda", nota: "" };
  r.p[9012] = { res: "no-anda", nota: "Importa pero pierde los colores" };
  return r;
}
const deMuestra = () => (MODO.captura === "tablero-nuevo-proyecto" || MODO.captura === "tablero-nuevo-chat" || MODO.captura === "tablero-nuevo-avisar" ? muestraTocada() : vacias());

/** Trae lo guardado (cada vez que se abre el tablero) y, desde la primera, lo que cambie en otra pantalla. */
export function cargarTocado(): void {
  const primera = !pedido;
  pedido = true;
  if (!enDisco) {
    if (!primera) return;
    estado = deMuestra();
    avisar();
    return;
  }
  if (primera) main!.pendientes.alCambiar(releer);
  // Lo que no se pudo mandar (sin red) se reintenta.
  guardar();
  releer();
}

export const tocadoAhora = () => estado;
export function suscribirTocado(fn: () => void): () => void {
  oyentes.add(fn);
  return () => oyentes.delete(fn);
}

/** El estado de lo tocado, al día en el componente. */
export function useTocado(): Respuestas {
  return useSyncExternalStore(suscribirTocado, tocadoAhora);
}

export const tocarPregunta = (id: ItemId, x: RespPregunta) => poner({ ...estado, q: { ...estado.q, [id]: x } });
export const tocarPrueba = (id: ItemId, x: RespPrueba) => poner({ ...estado, p: { ...estado.p, [id]: x } });

/** Saca de lo tocado esos items (ya se mandaron). */
export function soltarTocado(ids: ReadonlySet<ItemId>): void {
  // Las claves del objeto son texto: un id de acá (número) y uno de otra máquina (`servidor:12`) se comparan igual.
  const mandados = new Set([...ids].map(String));
  const sin = <T>(m: Record<string, T>) => Object.fromEntries(Object.entries(m).filter(([k]) => !mandados.has(k))) as Record<string, T>;
  poner({ q: sin(estado.q), p: sin(estado.p) });
}

/**
 * Con el tablero leído en `leidoEn`: lo que ya no espera (se cerró, se movió, ya se mandó) deja de figurar. Lo tocado
 * después de esa lectura se queda: otra pantalla pudo contestar un item que este tablero todavía no tenía.
 */
export function podarTocado(ps: readonly ProyectoPend[], leidoEn: number): void {
  const n = podar(estado, ps);
  if (n === estado) return;
  const queda: Respuestas = { q: { ...n.q }, p: { ...n.p } };
  let sacadas = 0;
  for (const lado of LADOS) {
    const m = queda[lado] as Mapa;
    for (const [id, v] of Object.entries(estado[lado] as Mapa)) {
      if (id in m) continue;
      if (contestada(lado, v) && (horas.get(`${lado}:${id}`) ?? 0) >= leidoEn) m[id] = v;
      else sacadas++;
    }
  }
  // El borrado lleva la hora del tablero: si el main tiene algo más nuevo, no lo pierde.
  if (sacadas) poner(queda, leidoEn);
}
