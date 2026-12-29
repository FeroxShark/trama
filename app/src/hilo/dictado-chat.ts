// El dictado de cada chat, fuera del botón (Dictar.tsx): cambiar de chat no lo pierde. Graba en partes que se cortan en los
// silencios (dictado.ts) y las transcribe de a una mientras sigue grabando; el texto entra en la caja de donde se empezó, en
// orden. Si una parte falla, las demás siguen y esperan detrás: al parar se reintenta sola una vez y, si no, queda en
// Reintentar o Descartar. Irse del chat con el micrófono abierto para y transcribe. Lo que no tiene texto se guarda además en
// disco (dictado-almacen.ts). Lo cubre tests/dictado-chat.test.ts.
import { esAngosto } from "../angosto";
import { fuente } from "../datos/fuente";
import { t as tr } from "../i18n";
import { alSoltarBorrador, leerBorrador, llenarBorrador } from "./borradores";
import { agregarDictado, aWav, convieneCortar, CORTE_FUERZA_S, empezar, ErrorDictado, MINIMO_S, partirWav, sinSolape, SOLAPE_MS, type Grabacion } from "./dictado";
import { borrar, dejadas, guardar } from "./dictado-almacen";

export type Fase = "libre" | "pidiendo" | "grabando" | "transcribiendo" | "error";

/** Lo recién llegado a la caja: la animación encima usa esto sin demorar la entrada al borrador. */
export type EntregaDictado = { id: number; clave: string; antes: string; nuevo: string; agregado: string };

/** El botón montado: a quién se le avisa. */
export type Oyente = { pintar(): void; error(m: string | null): void; nota(m: string | null): void; aviso(m: string | null): void; listo(): void };

type Parte = {
  id: string;
  n: number;
  /** Se está grabando todavía. */
  viva: boolean;
  blob: Blob | null;
  texto: string | null;
  fallo: string | null;
  /** Empieza repitiendo el final de la anterior (se cortó sin silencio). */
  solape: boolean;
};

type Dictado = {
  clave: string;
  dictado: number;
  fase: Fase;
  g: Grabacion | null;
  desde: number;
  /** Cuándo empezó la parte viva y desde cuándo se puede volver a intentar un corte. */
  parteDesde: number;
  noAntes: number;
  media: number;
  cortando: Promise<void> | null;
  reloj: ReturnType<typeof setInterval> | null;
  partes: Parte[];
  /** Cuántas partes ya están en la caja, y lo último que entró. */
  entregadas: number;
  ultimo: string;
  trabajando: boolean;
  /** Cuánto duró lo grabado (en segundos) para estimar el largo de los trazos al transcribir. */
  duracion: number;
  /** Cuándo empezó la espera de transcripción (`ahora()`), o `null` si no está transcribiendo. */
  transDesde: number | null;
  /** Se fue del chat con esto en marcha. */
  ido: boolean;
};

/** Lo más que se espera un texto: con la red caída el pedido puede no volver nunca. El motor corta antes (electron/dictado.ts). */
const ESPERA_MS = 6 * 60_000;

const dictados = new Map<string, Dictado>();
const oyentes = new Map<string, Set<Oyente>>();
/** Chats con un dictado que terminó mientras no se los miraba: se dice al volver. */
const terminados = new Set<string>();

const a = (clave: string, fn: (o: Oyente) => void) => oyentes.get(clave)?.forEach(fn);
const aOtros = (clave: string, m: string) => oyentes.forEach((s, k) => k !== clave && s.forEach((o) => o.nota(m)));
const vigente = (d: Dictado) => dictados.get(d.clave) === d;
const ahora = () => performance.now();

export const faseDe = (clave: string): Fase => dictados.get(clave)?.fase ?? "libre";
/** Cuánto lleva grabando, en segundos; mientras transcribe o queda en error, cuánto duró lo hablado. */
export const segundosDe = (clave: string): number => {
  const d = dictados.get(clave);
  if (!d) return 0;
  if (d.g) return (ahora() - d.desde) / 1000;
  return d.fase === "transcribiendo" || d.fase === "error" ? d.duracion : 0;
};
/** Cuándo empezó la transcripción en curso (`performance.now()`), o `null` si no está transcribiendo. */
export const transcribiendoDesde = (clave: string): number | null => {
  const d = dictados.get(clave);
  return d?.fase === "transcribiendo" ? d.transDesde : null;
};

/** El volumen de lo que se está oyendo en `clave` (RMS), o `null` si no graba o no se puede saber. */
export const nivelVoz = (clave: string): number | null => dictados.get(clave)?.g?.nivel() ?? null;

/** Avisa en el mismo cuadro en que un texto dictado entra al borrador de `clave`. */
let entregaSeq = 0;
const oyentesEntrega = new Map<string, Set<(e: EntregaDictado) => void>>();
export function escucharEntregas(clave: string, fn: (e: EntregaDictado) => void): () => void {
  const s = oyentesEntrega.get(clave) ?? new Set();
  oyentesEntrega.set(clave, s.add(fn));
  return () => {
    s.delete(fn);
    if (!s.size) oyentesEntrega.delete(clave);
  };
}
const avisarEntrega = (e: EntregaDictado) => oyentesEntrega.get(e.clave)?.forEach((fn) => fn(e));

/** Para quien sólo quiere saber si se está dictando: no cuenta como botón montado. */
const enFases = new Set<() => void>();
export function escucharFases(f: () => void): () => void {
  enFases.add(f);
  return () => void enFases.delete(f);
}
const avisarFases = () => enFases.forEach((f) => f());

function fase(d: Dictado, f: Fase) {
  d.fase = f;
  avisarFases();
  a(d.clave, (o) => o.pintar());
}

function quitar(d: Dictado) {
  if (d.reloj) clearInterval(d.reloj);
  d.reloj = null;
  d.partes.forEach((p) => borrar(p.id));
  if (vigente(d)) dictados.delete(d.clave);
  a(d.clave, (o) => o.pintar());
  avisarFases();
}

const falloDe = (d: Dictado) => d.partes.find((p) => p.fallo)?.fallo ?? tr("dictado.pendiente");

/** El botón de `clave` se montó. Devuelve cómo irse: con el micrófono abierto, para y transcribe. */
export function montar(clave: string, o: Oyente): () => void {
  const s = oyentes.get(clave) ?? new Set();
  oyentes.set(clave, s.add(o));
  const d = dictados.get(clave);
  if (d) d.ido = false;
  if (d?.fase === "error") o.error(falloDe(d));
  if (terminados.delete(clave)) o.nota(tr("dictado.quedoAca"));
  o.pintar();
  return () => {
    s.delete(o);
    if (s.size) return;
    oyentes.delete(clave);
    const e = dictados.get(clave);
    if (!e) return;
    e.ido = true;
    if (e.g) void parar(clave);
  };
}

const parte = (d: Dictado, n: number, solape = false): Parte => ({ id: `${d.dictado}-${Math.random().toString(36).slice(2)}`, n, viva: true, blob: null, texto: null, fallo: null, solape });
const aDisco = (d: Dictado, p: Parte, blob = p.blob) => guardar({ id: p.id, clave: d.clave, dictado: d.dictado, n: p.n, blob, texto: p.texto, solape: p.solape });

export async function grabar(clave: string): Promise<void> {
  if (dictados.has(clave)) return;
  const d: Dictado = {
    clave, dictado: Date.now(), fase: "pidiendo", g: null, desde: 0, parteDesde: 0, noAntes: 0, media: 0, cortando: null, reloj: null,
    partes: [], entregadas: 0, ultimo: "", trabajando: false, duracion: 0, transDesde: null, ido: false,
  };
  dictados.set(clave, d);
  fase(d, "pidiendo");
  try {
    const g = await empezar({
      cortes: true,
      alTrozo: (hasta, n) => {
        const p = d.partes[n];
        if (vigente(d) && p?.viva) aDisco(d, p, hasta);
      },
      alPerder: () => vigente(d) && void parar(clave),
    });
    // El chat se fue (o se cerró) mientras esperaba el permiso: el micrófono recién abierto se suelta ya.
    if (d.ido || !vigente(d)) {
      g.cancelar();
      return quitar(d);
    }
    d.g = g;
    d.desde = d.parteDesde = ahora();
    d.partes.push(parte(d, 0));
    d.reloj = setInterval(() => mirarCorte(d), 100);
    fase(d, "grabando");
  } catch (e) {
    quitar(d);
    a(clave, (o) => o.error(tr(e instanceof ErrorDictado ? (e.clave as "dictado.sinAcceso") : "dictado.sinAcceso")));
  }
}

/** ¿Hay un silencio para cortar la parte acá? */
function mirarCorte(d: Dictado) {
  if (!d.g || d.cortando) return;
  const s = (ahora() - d.parteDesde) / 1000;
  // Antes de los 30 s ni se mide: alcanza para saber el volumen de siempre.
  if (s < 30) return;
  const nivel = d.g.nivel();
  if (nivel) d.media = d.media ? d.media + (nivel - d.media) * 0.02 : nivel;
  if (ahora() < d.noAntes || !convieneCortar(s, nivel, d.media)) return;
  d.cortando = cortar(d, d.g, s >= CORTE_FUERZA_S).finally(() => (d.cortando = null));
}

async function cortar(d: Dictado, g: Grabacion, forzado: boolean) {
  // La parte nueva tarda un momento en arrancar: si justo ahí volvió la voz, se sigue con la vieja y se prueba después.
  const vale = () => forzado || convieneCortar((ahora() - d.parteDesde) / 1000, g.nivel(), d.media);
  const blob = await g.cortar(vale, forzado ? SOLAPE_MS : 0);
  if (!vigente(d)) return;
  if (!blob) return void (d.noAntes = ahora() + (forzado ? 5000 : 0));
  const vieja = d.partes[d.partes.length - 1];
  d.partes.push(parte(d, vieja.n + 1, forzado));
  d.parteDesde = ahora();
  cerrarParte(d, vieja, blob);
  void transcribir(d);
}

function cerrarParte(d: Dictado, p: Parte, blob: Blob) {
  p.viva = false;
  p.blob = blob;
  aDisco(d, p);
}

export async function parar(clave: string): Promise<void> {
  const d = dictados.get(clave);
  const g = d?.g;
  if (!d || !g) return;
  d.g = null;
  if (d.reloj) clearInterval(d.reloj);
  d.reloj = null;
  const ultimaParte = ahora() - d.parteDesde;
  d.duracion = Math.max(0, ultimaParte / 1000);
  d.transDesde = ahora();
  fase(d, "transcribiendo");
  // Angosto: el botón sólo tiene el aro, el aviso va adentro de la caja (Lider.tsx), sin empujar nada.
  if (esAngosto()) a(clave, (o) => o.aviso(tr("dictado.transcribiendo")));
  const blob = await g.parar();
  await d.cortando;
  if (!vigente(d)) return;
  const p = d.partes[d.partes.length - 1];
  if (ultimaParte / 1000 < MINIMO_S && d.partes.length === 1) {
    quitar(d);
    return a(clave, (o) => o.aviso(tr("dictado.corto")));
  }
  cerrarParte(d, p, blob);
  // Lo que falló mientras se grababa (un corte de red) tiene otra oportunidad.
  d.partes.forEach((x) => (x.fallo = null));
  await transcribir(d);
}

export async function reintentar(clave: string): Promise<void> {
  const d = dictados.get(clave);
  if (d?.fase !== "error") return;
  d.partes.forEach((p) => (p.fallo = null));
  a(clave, (o) => o.error(null));
  d.transDesde = ahora();
  fase(d, "transcribiendo");
  if (esAngosto()) a(clave, (o) => o.aviso(tr("dictado.transcribiendo")));
  await transcribir(d);
}

/** Tira el audio. Lo que ya tenía texto y esperaba detrás de una parte fallida entra en la caja. */
export function descartar(clave: string) {
  const d = dictados.get(clave);
  if (!d) return;
  d.g?.cancelar();
  d.g = null;
  d.partes = d.partes.filter((p, i) => i < d.entregadas || p.texto !== null || borrar(p.id));
  entregar(d);
  quitar(d);
  a(clave, (o) => o.error(null));
  a(clave, (o) => o.aviso(null));
}

async function textoDe(d: Dictado, p: Parte): Promise<string> {
  const textos: string[] = [];
  const varias = d.partes.length > 1;
  for (const wav of partirWav(await aWav(p.blob!).catch((e: ErrorDictado) => Promise.reject(new Error(tr(e.clave as "dictado.noSeLee")))))) {
    let guardia: ReturnType<typeof setTimeout> | undefined;
    const tarde = new Promise<never>((_, mal) => (guardia = setTimeout(() => mal(new Error(tr("main.dictadoTiempo", { n: ESPERA_MS / 1000 }))), ESPERA_MS)));
    try {
      textos.push(await Promise.race([fuente.dictar(wav), tarde]));
    } catch (e) {
      // Un rato callado en medio de un dictado largo no es una falla.
      if (!varias || (e as Error).message !== tr("main.dictadoVacio")) throw new Error(tr("dictado.error", { motivo: (e as Error).message }));
    } finally {
      clearTimeout(guardia);
    }
  }
  return textos.join(" ");
}

/** Transcribe lo que falte, de a una parte y en orden; al terminar, cierra el dictado o lo deja en error. */
async function transcribir(d: Dictado): Promise<void> {
  if (d.trabajando) return;
  d.trabajando = true;
  try {
    for (;;) {
      const p = d.partes.find((x) => !x.viva && x.texto === null && !x.fallo);
      if (!p) break;
      try {
        const texto = await textoDe(d, p);
        if (!vigente(d)) return;
        p.texto = texto;
        p.blob = null;
        aDisco(d, p);
        entregar(d);
      } catch (e) {
        if (!vigente(d)) return;
        p.fallo = (e as Error).message;
      }
    }
  } finally {
    d.trabajando = false;
  }
  if (d.partes.some((p) => p.viva)) return;
  const { clave, ido } = d;
  a(clave, (o) => o.nota(null));
  a(clave, (o) => o.aviso(null));
  if (d.entregadas < d.partes.length) {
    d.transDesde = null;
    fase(d, "error");
    a(clave, (o) => o.error(falloDe(d)));
    if (ido) aOtros(clave, tr("dictado.fallaOtro"));
    return;
  }
  quitar(d);
  if (!d.ultimo) return a(clave, (o) => o.nota(tr("main.dictadoVacio")));
  if (!ido) return a(clave, (o) => o.listo());
  terminados.add(clave);
  aOtros(clave, tr("dictado.quedoOtro"));
}

/** Pasa a la caja lo que ya tiene texto, hasta la primera parte que todavía no. */
function entregar(d: Dictado) {
  for (let p = d.partes[d.entregadas]; p && p.texto !== null; p = d.partes[++d.entregadas]) {
    const texto = p.solape ? sinSolape(d.ultimo, p.texto) : p.texto;
    if (texto.trim()) {
      const b = leerBorrador(d.clave);
      const antes = b.texto;
      const nuevo = agregarDictado(antes, texto);
      llenarBorrador(d.clave, nuevo, b.error);
      d.ultimo = texto;
      avisarEntrega({ id: ++entregaSeq, clave: d.clave, antes, nuevo, agregado: texto.trim() });
    }
    borrar(p.id);
  }
}

// Cerrar el chat suelta su borrador: también lo dictado, que ya no tiene caja.
alSoltarBorrador((clave) => {
  terminados.delete(clave);
  const d = dictados.get(clave);
  if (!d) return;
  d.g?.cancelar();
  d.g = null;
  quitar(d);
});

/** Lo que quedó sin texto cuando se cerró la app: vuelve a su chat, con Reintentar o Descartar. */
export async function recuperar(): Promise<void> {
  for (const x of await dejadas()) {
    let d = dictados.get(x.clave);
    if (d && d.fase !== "error") continue; // Ya está dictando ahí: queda para el próximo arranque.
    if (!d) {
      d = {
        clave: x.clave, dictado: x.dictado, fase: "error", g: null, desde: 0, parteDesde: 0, noAntes: 0, media: 0, cortando: null, reloj: null,
        partes: [], entregadas: 0, ultimo: "", trabajando: false, duracion: 0, transDesde: null, ido: false,
      };
      dictados.set(x.clave, d);
    }
    d.partes.push({ id: x.id, n: x.n, viva: false, blob: x.blob, texto: x.texto, fallo: null, solape: x.solape });
  }
  for (const d of dictados.values()) {
    if (d.fase !== "error") continue;
    fase(d, "error");
    a(d.clave, (o) => o.error(falloDe(d)));
  }
}
void recuperar();
