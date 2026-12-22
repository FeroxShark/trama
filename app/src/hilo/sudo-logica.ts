// Lógica pura de la tarjeta de pedido de sudo (src/hilo/TarjetaSudo.tsx): sin React ni Node,
// para poder probarla directo con node:test.
import type { EsperaTablero, ListaEspera, PorqueCopiar } from "../../electron/sudo-espera";
import type { ArchivoSudo, Leido } from "../../electron/sudo-archivos";
import type { HistorialSudo } from "../../electron/sudo-historial";
export type { ArchivoSudo, EsperaTablero, Leido, ListaEspera, PorqueCopiar };

export type PedidoSudoVista = {
  id: string;
  lider: string;
  maquina: string;
  /** A dónde va la máquina, si no es ésta. */
  host?: string;
  comando: string;
  motivo: string;
  creado: number;
  vence: number;
  /** Quién pide, según el núcleo. Sin comprobar, `nombre` es sólo lo que el pedido dice ser. */
  origen: OrigenSudo;
  error?: string;
};
export type OrigenSudo = { comprobado: boolean; nombre: string; proyecto: string };

export type PuenteSudo = {
  pendientes(): Promise<unknown>;
  aprobar(id: string, comando: string, clave: string, leido: Leido): Promise<unknown>;
  rechazar(id: string): Promise<unknown>;
  /** `sudo:archivos`; no está en un puente de antes. */
  archivos?(id: string, comando: string, maquina: string): Promise<unknown>;
  /** `sudo:historial`; no está en un puente de antes. */
  historial?(): Promise<unknown>;
  /** `sudo:espera` y lo del tablero; tampoco están en un puente de antes. */
  espera?(): Promise<unknown>;
  aprobarTablero?(id: string, leido: string, maquina: string, clave: string, visto: Leido): Promise<unknown>;
  rechazarTablero?(id: string, leido: string): Promise<unknown>;
  /** `sudo:destrabar`; tampoco está en un puente de antes. */
  destrabar?(): Promise<unknown>;
  alCambiar(cb: (lista?: unknown) => void): () => void;
};

/** Cuántas contraseñas fallaron en las últimas 24 h, de lo que contesta `sudo:historial`. */
export function fallidasDe(h: unknown): number {
  const n = h && typeof h === "object" ? (h as { fallidas?: unknown }).fallidas : 0;
  return typeof n === "number" && Number.isInteger(n) && n > 0 ? n : 0;
}

export type ErrorSudo = {
  claveIncorrecta: boolean;
  detalle: string | null;
  /** Lo que dijo la comprobación de la contraseña (electron/clave-pc.ts): con cuántos intentos quedan y cuánto falta si está frenado. */
  clave?: "mal" | "tope" | "en-curso" | "sin-clave" | "sin-sudo" | "fallo" | "vacia" | "trabada";
  quedan?: number;
  minutos?: number;
};
/** ¿No corrió por la contraseña? */
export const esErrorDeClave = (e: ErrorSudo): boolean => e.claveIncorrecta || e.clave !== undefined;

const CLAVES = { clave_tope: "tope", "clave_en-curso": "en-curso", "clave_sin-clave": "sin-clave", "clave_sin-sudo": "sin-sudo", clave_fallo: "fallo", clave_vacia: "vacia", clave_trabada: "trabada" } as const;

/** Qué se le dice a la persona: la clave de i18n y sus datos. `null`: el detalle tal cual, o el genérico. */
export function textoDeErrorSudo(e: ErrorSudo, maquina: string): { k: "sudo.claveIncorrecta" | "sudo.claveNoPide" | "sudo.claveEnCurso" | "sudo.cambio" | "sudo.yaNo" | "sudo.enCurso" | "sudo.apagado" | "sudo.colaClaveFalta" | "sudo.invisibles" | "sudo.sudoAdentro" | "sudo.barraSuelta" | "sudo.guionCambio" | "sudo.colaPorque.temporal" | "sudo.sinRuta" } | { k: "sudo.claveQueda" | "sudo.claveTrabada" | "sudo.claveSinSudo" | "sudo.claveFallo" | "sudo.sinMirar" | "sudo.noCorrio" | "sudo.faltaTimeout" | "sudo.sinRespuesta" | "sudo.sinFinal"; v: { maquina: string } } | { k: "sudo.claveMalTope" | "sudo.claveTope"; v: { min: number } } | null {
  const min = e.minutos ?? 15;
  if (e.claveIncorrecta) return e.quedan === undefined ? { k: "sudo.claveIncorrecta" } : e.quedan > 0 ? { k: "sudo.claveQueda", v: { maquina } } : { k: "sudo.claveMalTope", v: { min } };
  if (e.clave === "tope") return { k: "sudo.claveTope", v: { min } };
  if (e.clave === "trabada") return { k: "sudo.claveTrabada", v: { maquina } };
  if (e.clave === "en-curso") return { k: "sudo.claveEnCurso" };
  if (e.clave === "sin-clave") return { k: "sudo.claveNoPide" };
  if (e.clave === "sin-sudo") return { k: "sudo.claveSinSudo", v: { maquina } };
  if (e.clave === "vacia") return { k: "sudo.colaClaveFalta" };
  if (e.clave === "fallo") return { k: "sudo.claveFallo", v: { maquina } };
  if (e.detalle === "invisibles") return { k: "sudo.invisibles" };
  if (e.detalle === "sudo adentro") return { k: "sudo.sudoAdentro" };
  if (e.detalle === "barra suelta") return { k: "sudo.barraSuelta" };
  if (e.detalle === "cambio") return { k: "sudo.cambio" };
  if (e.detalle === "guion_cambio") return { k: "sudo.guionCambio" };
  if (e.detalle === "temporal") return { k: "sudo.colaPorque.temporal" };
  if (e.detalle === "sin ruta") return { k: "sudo.sinRuta" };
  if (e.detalle === "sin mirar") return { k: "sudo.sinMirar", v: { maquina } };
  if (e.detalle === "no llegó a correr") return { k: "sudo.noCorrio", v: { maquina } };
  if (e.detalle === "sin respuesta") return { k: "sudo.sinRespuesta", v: { maquina } };
  if (e.detalle === "sin final") return { k: "sudo.sinFinal", v: { maquina } };
  if (e.detalle === "falta timeout") return { k: "sudo.faltaTimeout", v: { maquina } };
  if (e.detalle === "no pendiente") return { k: "sudo.yaNo" };
  if (e.detalle === "en curso") return { k: "sudo.enCurso" };
  if (e.detalle === "el panel de sudo está apagado") return { k: "sudo.apagado" };
  return null;
}

const RELEER: readonly unknown[] = ["cambio", "guion_cambio", "sin respuesta", "sin final"];
/** ¿No corrió porque ya no es lo que se leyó, o pudo haber corrido? Hay que leerlo de nuevo antes de aprobarlo. */
export const hayQueReleer = (e: ErrorSudo | null | undefined): boolean => RELEER.includes(e?.detalle);

const MS_UMBRAL = 1e11;

/** Acepta epoch en milisegundos o en segundos y lo devuelve siempre en milisegundos. */
export function venceEnMs(vence: number): number {
  if (!Number.isFinite(vence) || vence <= 0) return 0;
  return vence > MS_UMBRAL ? vence : vence * 1000;
}

const palabra = (x: unknown) => (typeof x === "string" ? x.trim() : "");
/** Lo que no diga claramente que está comprobado, no lo está. */
export function normalizarOrigen(x: unknown): OrigenSudo {
  const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  return { comprobado: o.comprobado === true, nombre: palabra(o.nombre), proyecto: palabra(o.proyecto) };
}

/** Normaliza la respuesta cruda del puente (lista o `{ pedidos }`) descartando entradas rotas. */
export function normalizarPedidosSudo(valor: unknown): PedidoSudoVista[] {
  const crudo = Array.isArray(valor)
    ? valor
    : valor && typeof valor === "object" && Array.isArray((valor as { pedidos?: unknown }).pedidos)
      ? (valor as { pedidos: unknown[] }).pedidos
      : [];
  const salida: PedidoSudoVista[] = [];
  for (const item of crudo) {
    if (!item || typeof item !== "object") continue;
    const x = item as Record<string, unknown>;
    if (typeof x.id !== "string" || !x.id) continue;
    if (typeof x.lider !== "string" || !x.lider) continue;
    if (typeof x.maquina !== "string") continue;
    if (typeof x.comando !== "string") continue;
    if (typeof x.creado !== "number" || !Number.isFinite(x.creado)) continue;
    if (typeof x.vence !== "number" || !Number.isFinite(x.vence)) continue;
    const motivo = typeof x.motivo === "string" ? x.motivo : "";
    const error = typeof x.error === "string" && x.error.trim() ? x.error.trim() : undefined;
    salida.push({
      id: x.id,
      lider: x.lider,
      maquina: x.maquina,
      ...(typeof x.host === "string" && x.host ? { host: x.host } : {}),
      comando: x.comando,
      motivo,
      creado: x.creado,
      vence: x.vence,
      origen: normalizarOrigen(x.origen),
      ...(error ? { error } : {}),
    });
  }
  return salida;
}

const PORQUES: readonly string[] = ["windows", "mezcla", "maquina", "suelto", "cortado", "invisibles", "dudosa", "temporal"] satisfies PorqueCopiar[];
/** Lo que contesta `sudo:espera`, mirado campo por campo; `null` si no hay lista que mostrar (apagado, o un puente de antes). */
export function normalizarEspera(x: unknown): (Omit<ListaEspera<PedidoSudoVista>, "modo"> & { modo: "copiar" | "correr" }) | null {
  const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  if (o.modo !== "copiar" && o.modo !== "correr") return null;
  const tablero = (Array.isArray(o.tablero) ? (o.tablero as Record<string, unknown>[]) : []).flatMap((i): EsperaTablero[] => {
    if (!i || typeof i.id !== "string" || typeof i.item !== "number" || typeof i.comando !== "string" || !i.comando) return [];
    const maquinas = Array.isArray(i.maquinas) ? i.maquinas.filter((m): m is string => typeof m === "string") : [];
    return [{ id: i.id, item: i.item, titulo: palabra(i.titulo), proyecto: palabra(i.proyecto), origen: palabra(i.origen), prueba: palabra(i.prueba), comando: i.comando, maquinas, ...(i.cortado === true ? { cortado: true as const } : {}), ...(PORQUES.includes(i.porque as string) ? { porque: i.porque as PorqueCopiar } : {}) }];
  });
  const hosts = Object.fromEntries(Object.entries(o.hosts && typeof o.hosts === "object" ? o.hosts : {}).filter((x): x is [string, string] => typeof x[1] === "string"));
  return { modo: o.modo, pedidos: normalizarPedidosSudo(o.pedidos), tablero, frenado: typeof o.frenado === "number" ? o.frenado : null, trabado: o.trabado === true, hosts };
}

/** La máquina con el host a donde va de verdad, cuando no se llama igual: el nombre lo eligió quien armó el panel. */
export function nombreMaquina(maquina: string, hosts: Record<string, string>): string {
  const host = Object.hasOwn(hosts, maquina) ? hosts[maquina]! : maquina;
  return host === maquina ? maquina : `${maquina} (${host})`;
}

/** Lo que la persona tiene a la vista además del comando: a qué host va y la huella de cada guion. Va con la aprobación. */
export const leidoDe = (maquina: string, hosts: Record<string, string>, archivos: readonly ArchivoSudo[] = []): Leido => ({
  host: Object.hasOwn(hosts, maquina) ? hosts[maquina]! : "",
  archivos: Object.fromEntries(archivos.map((a) => [a.ruta, a.huella])),
});
/** Lo que la persona dijo haber leído: ese comando en esa máquina (con su host) y esos guiones. Si cambia cualquiera, hay que leerlo de nuevo. */
export const llaveLeido = (comando: string, maquina: string, hosts: Record<string, string>, archivos: readonly ArchivoSudo[] = []): string => JSON.stringify([comando, maquina, leidoDe(maquina, hosts, archivos)]);

export const lineasDe = (texto: string): number => texto.replace(/\n$/, "").split("\n").length;

/** Los guiones que contesta `sudo:archivos`; `null` si no se pudieron mirar. Uno roto invalida a todos: sin verlo no se aprueba. */
export function normalizarArchivos(x: unknown): ArchivoSudo[] | null {
  const lista = (x && typeof x === "object" ? x : {}) as { archivos?: unknown };
  if (!Array.isArray(lista.archivos)) return null;
  const bien = (lista.archivos as Record<string, unknown>[]).flatMap((a) =>
    a && typeof a.ruta === "string" && typeof a.huella === "string" && a.huella
      ? [{ ruta: a.ruta, real: typeof a.real === "string" ? a.real : a.ruta, huella: a.huella, bytes: typeof a.bytes === "number" ? a.bytes : 0, texto: typeof a.texto === "string" ? a.texto : null, cortado: a.cortado === true }]
      : [],
  );
  return bien.length === lista.archivos.length ? bien : null;
}

/** Lo que tarda «Aprobar» en volver a andar cuando algo se movió: un clic que ya iba en camino no aprueba lo que quedó en su lugar. */
export const PAUSA_MS = 700;
export type Pausa = { firma: string; desde: number };
/** `firma`: todo lo que mueve las filas. Con una distinta la pausa empieza de nuevo, aunque sea una que ya estuvo. */
export const pausaDe = (antes: Pausa | null, firma: string, ahora: number): Pausa => (antes?.firma === firma ? antes : { firma, desde: ahora });
export const enPausa = (p: Pausa, ahora: number): boolean => ahora - p.desde < PAUSA_MS;

/** Los pedidos del líder abierto, y los de origen desconocido: ésos van en cualquier chat (no son de ninguno que se pueda abrir). */
export function pedidosDeLider(lista: readonly PedidoSudoVista[], sid: string): PedidoSudoVista[] {
  if (!sid) return [];
  return lista.filter((p) => p.lider === sid || !p.origen.comprobado);
}

/** ¿El usuario modificó el comando propuesto por el agente? */
export function esComandoEditado(original: string, actual: string): boolean {
  return actual !== original;
}

/** Tiempo que falta hasta `vence` (en ms o s). Devuelve el tramo legible y cada cuántos segundos repintar. */
export function restanteSudo(vence: number, ahoraMs: number): { vencido: boolean; texto: string; en: number } {
  const fin = venceEnMs(vence);
  const restaMs = fin - ahoraMs;
  if (restaMs <= 0) return { vencido: true, texto: "", en: Infinity };
  const totalS = Math.ceil(restaMs / 1000);
  if (totalS < 60) return { vencido: false, texto: `${totalS} s`, en: 1 };
  if (totalS < 3600) {
    const m = Math.floor(totalS / 60);
    const s = totalS % 60;
    const texto = s > 0 ? `${m} min ${String(s).padStart(2, "0")} s` : `${m} min`;
    return { vencido: false, texto, en: 1 };
  }
  const h = Math.floor(totalS / 3600);
  const m = Math.floor((totalS % 3600) / 60);
  const texto = m > 0 ? `${h} h ${String(m).padStart(2, "0")} min` : `${h} h`;
  return { vencido: false, texto, en: 60 };
}

/** Detecta si una cadena de error corresponde al código `clave_incorrecta`. */
export function esCodigoClaveIncorrecta(texto: string | null | undefined): boolean {
  return typeof texto === "string" && /\bclave_incorrecta\b/.test(texto);
}

/** Interpreta un resultado resuelto o un rechazo de `aprobar`/`rechazar` sin exponer nada sensible. */
export function errorDeRespuestaSudo(resultado: unknown, errorCapturado?: string | null): ErrorSudo | null {
  if (errorCapturado) {
    if (esCodigoClaveIncorrecta(errorCapturado)) return { claveIncorrecta: true, detalle: null };
    return { claveIncorrecta: false, detalle: errorCapturado };
  }
  if (typeof resultado === "string" && resultado.trim()) {
    if (esCodigoClaveIncorrecta(resultado)) return { claveIncorrecta: true, detalle: null };
    return { claveIncorrecta: false, detalle: resultado.trim() };
  }
  if (resultado && typeof resultado === "object") {
    const x = resultado as { ok?: unknown; error?: unknown; quedan?: unknown; minutos?: unknown };
    const err = typeof x.error === "string" ? x.error.trim() : "";
    const datos = { ...(typeof x.quedan === "number" ? { quedan: x.quedan } : {}), ...(typeof x.minutos === "number" ? { minutos: x.minutos } : {}) };
    if (err && esCodigoClaveIncorrecta(err)) return { claveIncorrecta: true, detalle: null, ...datos };
    if (Object.hasOwn(CLAVES, err)) return { claveIncorrecta: false, detalle: null, clave: CLAVES[err as keyof typeof CLAVES], ...datos };
    if (x.ok === false || err) return { claveIncorrecta: false, detalle: err || null };
  }
  return null;
}

const GUION_MUESTRA = "/home/ana/atlas/scripts/renovar.sh";
/** El comando de cada variante de `lider-sudo`. */
const COMANDOS_MUESTRA: Record<string, string> = {
  largo: "systemctl stop caddy.service\ncp -a /etc/caddy /etc/caddy.antes\n\nrsync -a --delete /srv/atlas/certificados/ /etc/caddy/certificados/\nchown -R caddy:caddy /etc/caddy/certificados\nchmod 640 /etc/caddy/certificados/atlas.pem\n\ncaddy validate --config /etc/caddy/Caddyfile\nsystemctl start caddy.service\nsystemctl status caddy.service --no-pager",
  guion: `sudo ${GUION_MUESTRA} --ahora`,
  temporal: "sudo /tmp/renovar.sh --ahora",
  generado: `cat ${GUION_MUESTRA} | bash -s -- --ahora`,
  espacios: "echo Renovado: \\ \n  systemctl stop caddy.service",
  parecidas: "systemctl restart c\u0430ddy.service",
};
/** Lo que hay en el guion de las capturas. */
export function archivosDeMuestra(comando: string, enIngles = false): ArchivoSudo[] {
  if (!comando.includes(GUION_MUESTRA)) return [];
  const texto = `#!/bin/sh\n# ${enIngles ? "Copies the renewed certificate and reloads the proxy" : "Copia el certificado renovado y recarga el proxy"}\nset -eu\nde=/srv/atlas/certificados\nen=/etc/caddy/certificados\n\ninstall -m 640 -o caddy "$de/atlas.pem" "$en/atlas.pem"\ncaddy validate --config /etc/caddy/Caddyfile\nsystemctl reload caddy.service\n`;
  return [{ ruta: GUION_MUESTRA, real: GUION_MUESTRA, huella: "0".repeat(64), bytes: texto.length, texto, cortado: false }];
}

/** Datos de muestra para la captura `lider-sudo` (sin tocar el sistema ni pedir clave real). */
export function fixtureSudo(sid: string, variante: string | null, ahoraMs: number, enIngles = false): PedidoSudoVista[] {
  if (!sid) return [];
  const pedido: PedidoSudoVista = {
    id: "sudo-demo-1",
    lider: sid,
    maquina: "servidor-casa",
    host: "ana@casa-servidor",
    comando: COMANDOS_MUESTRA[variante ?? ""] ?? "sudo systemctl restart caddy.service",
    motivo: enIngles
      ? "Restart the reverse proxy to apply the renewed TLS certificate"
      : "Reiniciar el proxy para aplicar el certificado TLS renovado",
    creado: ahoraMs - 28_000,
    vence: ahoraMs + 272_000,
    origen: { comprobado: variante !== "desconocido", nombre: enIngles ? "Renew the certificates" : "Renovar los certificados", proyecto: "atlas" },
    ...(variante === "error" ? { error: "clave_incorrecta" } : variante === "trabado" ? { error: "clave_trabada" } : variante === "sin-respuesta" ? { error: "sin respuesta" } : {}),
  };
  return [pedido];
}

/** Lo que contesta `sudo:destrabar`: el freno que sigue (con sus minutos), `null` si ya se puede probar otra, o el error. */
export function trasDestrabar(r: unknown): ErrorSudo | null {
  const x = (r && typeof r === "object" ? r : {}) as { ok?: unknown; minutos?: unknown };
  if (x.ok !== true) return { claveIncorrecta: false, detalle: null, clave: "trabada" };
  return typeof x.minutos === "number" ? { claveIncorrecta: false, detalle: null, clave: "tope", minutos: x.minutos } : null;
}

/** Datos de muestra para la captura `ajustes-sudo` (con `vacio`, el panel prendido y sin pedidos). */
export function historialSudoDeMuestra(ahoraMs: number, variante: string | null): HistorialSudo {
  if (variante === "vacio") return { encendido: true, registros: [], fallidas: 0 };
  const ana = { comprobado: true, nombre: "ana-c7", proyecto: "atlas" };
  const base = { maquina: "servidor", editado: false, codigo: null };
  const min = 60_000;
  return {
    encendido: true,
    trabado: variante === "trabado",
    fallidas: 2,
    registros: [
      ...(variante === "trabado" ? [{ ...base, id: "h6", origen: ana, comando: "systemctl reload caddy.service", estado: "clave_rechazada" as const, ts: ahoraMs - 2 * min }, { ...base, id: "h7", origen: ana, comando: "pacman -Syu --noconfirm", estado: "sin_respuesta" as const, ts: ahoraMs - 3 * min }] : []),
      { ...base, id: "h1", origen: ana, comando: "systemctl restart caddy.service", estado: "ejecutado", codigo: 0, ts: ahoraMs - 4 * min },
      { ...base, id: "h1", origen: ana, comando: "systemctl restart caddy.service", estado: "clave_incorrecta", ts: ahoraMs - 5 * min },
      { ...base, id: "h2", origen: { comprobado: false, nombre: "ana-c7", proyecto: "atlas" }, maquina: "local", comando: "cat /etc/shadow", estado: "rechazado", ts: ahoraMs - 50 * min },
      { ...base, id: "h3", origen: null, maquina: "local", comando: "trama:actualizar", estado: "clave_incorrecta", ts: ahoraMs - 190 * min },
      { ...base, id: "h4", origen: { comprobado: true, nombre: "cauce-e9", proyecto: "cauce" }, comando: "apt-get install -y ripgrep", editado: true, estado: "ejecutado", codigo: 100, ts: ahoraMs - 2 * 1440 * min },
      { ...base, id: "h5", origen: { comprobado: true, nombre: "cauce-e9", proyecto: "cauce" }, comando: "journalctl -u caddy --since today", estado: "vencido", ts: ahoraMs - 3 * 1440 * min },
    ],
  };
}

/** Datos de muestra para la captura `sudo-cola`. */
export function esperaDeMuestra(ahoraMs: number, variante: string | null, enIngles = false): NonNullable<ReturnType<typeof normalizarEspera>> {
  const [base] = fixtureSudo("ana", null, ahoraMs, enIngles);
  const tablero: EsperaTablero[] = [
    { id: "214:0", item: 214, titulo: enIngles ? "Check the server disk" : "Revisar el disco del servidor", proyecto: "servidor", origen: "pa", prueba: enIngles ? "`ssh -t casa-servidor 'sudo smartctl -a /dev/sda'` (it must say PASSED)" : "`ssh -t casa-servidor 'sudo smartctl -a /dev/sda'` (tiene que decir PASSED)", comando: "sudo smartctl -a /dev/sda", maquinas: ["servidor"] },
    { id: "231:0", item: 231, titulo: enIngles ? "Clean the package cache" : "Limpiar la caché de paquetes", proyecto: "sistema", origen: "trama", prueba: "`sudo paccache -rk1 && sudo paccache -ruk0`", comando: "sudo paccache -rk1 && sudo paccache -ruk0", maquinas: ["local", "servidor"] },
    { id: "240:0", item: 240, titulo: enIngles ? "Install the backup check" : "Instalar el simulacro del respaldo", proyecto: "bootstrap", origen: "pa", prueba: "`cd ~/bootstrap && sudo ./scripts/instalar.sh`", comando: "cd ~/bootstrap && sudo ./scripts/instalar.sh", maquinas: [], porque: "mezcla" },
  ];
  if (variante === "windows")
    return {
      modo: "copiar",
      pedidos: [],
      frenado: null,
      trabado: false,
      hosts: {},
      tablero: [
        { id: "88:0", item: 88, titulo: enIngles ? "Reset the network" : "Reiniciar la red", proyecto: "sistema", origen: "trama", prueba: enIngles ? "As administrator: `netsh winsock reset`" : "Como administrador: `netsh winsock reset`", comando: "netsh winsock reset", maquinas: [], porque: "windows" },
        { id: "91:0", item: 91, titulo: enIngles ? "Repair system files" : "Reparar los archivos del sistema", proyecto: "sistema", origen: "pa", prueba: enIngles ? "As administrator: `DISM /Online /Cleanup-Image /RestoreHealth`" : "Como administrador: `DISM /Online /Cleanup-Image /RestoreHealth`", comando: "DISM /Online /Cleanup-Image /RestoreHealth", maquinas: [], porque: "windows" },
      ],
    };
  // Lo que no se puede aprobar: un comando que se da vuelta al leerlo (de un líder y del tablero) y el de un texto cortado.
  if (variante === "raros") {
    const raro = "systemctl restart caddy.service \u202Egnp.oediv\u202C";
    return {
      modo: "correr",
      frenado: null,
      trabado: false,
      hosts: {},
      pedidos: [{ ...base!, comando: raro }],
      tablero: [
        { ...tablero[0]!, id: "251:0", item: 251, comando: `sudo ${raro}`, prueba: "", maquinas: [], porque: "invisibles" },
        { ...tablero[1]!, id: "252:0", item: 252, prueba: `${"`sudo paccache -rk1`. "}${(enIngles ? "Then look at the size. " : "Después mirar cuánto ocupa. ").repeat(6)}`, cortado: true, comando: "sudo paccache -rk1", maquinas: [], porque: "cortado" },
      ],
    };
  }
  if (variante === "guion")
    return {
      modo: "correr",
      frenado: null,
      trabado: false,
      hosts: { "servidor-casa": "ana@casa-servidor", servidor: "casa-servidor" },
      pedidos: [{ ...base!, comando: COMANDOS_MUESTRA.largo! }],
      tablero: [
        { ...tablero[0]!, id: "260:0", item: 260, titulo: enIngles ? "Renew the certificate" : "Renovar el certificado", prueba: "", comando: COMANDOS_MUESTRA.guion! },
        { ...tablero[0]!, id: "261:0", item: 261, titulo: enIngles ? "Try the new version" : "Probar la versión nueva", prueba: "", comando: COMANDOS_MUESTRA.temporal!, maquinas: [], porque: "temporal" },
      ],
    };
  return {
    modo: "correr",
    hosts: { "servidor-casa": "ana@casa-servidor", servidor: "casa-servidor" },
    frenado: variante === "frenado" ? 12 : null,
    trabado: variante === "trabado",
    pedidos: [
      base!,
      { ...base!, id: "sudo-demo-2", comando: "journalctl -u caddy.service --since \"1 hour ago\" --no-pager | grep -iE 'error|tls|certificate' | tail -n 40", motivo: enIngles ? "See why the renewal failed last night" : "Ver por qué falló la renovación de anoche", vence: ahoraMs + 401_000 },
      { ...base!, id: "sudo-demo-3", lider: "beto", maquina: "local", comando: "pacman -S --needed --noconfirm ripgrep", motivo: enIngles ? "The search needs it" : "Lo necesita el buscador", vence: ahoraMs + 512_000, origen: { comprobado: true, nombre: enIngles ? "Faster search" : "Buscador más rápido", proyecto: "cauce" } },
    ],
    tablero,
  };
}
