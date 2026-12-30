// Lo que hace ahora cada ayudante, leído una sola vez para todos los que lo muestran (la franja y la lista de chats). Se pide sólo
// mientras hay alguien a la vista que trabaja y con la ventana a la vista; lo ya asentado se recuerda, así volver a un chat lo
// muestra en su lugar.
import { useEffect, useMemo, useSyncExternalStore } from "react";
import type { PasoVivo, VistaWorkerVivo } from "../../../electron/worker-vivo-tipos.ts";
import type { Hilo } from "../../datos/contrato";
import { fuente } from "../../datos/fuente";
import { repetirALaVista } from "../repetir-a-la-vista";
import { asentar, DURA_MS, etapaDePaso, lugarFijo, type Lugar, type Puesto } from "./etapas-logica";

/** Cada cuánto se pregunta. */
export const CADA_ETAPAS_MS = 1500;
const RECORDADOS = 64;

export type Visto = { puesto: Puesto; paso: PasoVivo | null; sello: string };

const vistos = new Map<string, Visto>();
/** Cuántos miran a cada ayudante. */
const miran = new Map<string, number>();
const oyentes = new Set<() => void>();
let version = 0;
let parar: (() => void) | null = null;
let relee: ReturnType<typeof setTimeout> | undefined;
let madura: ReturnType<typeof setTimeout> | undefined;

const avisar = () => {
  version++;
  for (const o of oyentes) o();
};

/** Lo pedido que ya duró se cumple aunque no llegue nada nuevo (una prueba larga no escribe nada). */
function revisar(): void {
  if (madura !== undefined) clearTimeout(madura);
  madura = undefined;
  const ahora = Date.now();
  let proximo = Infinity;
  let cambio = false;
  for (const id of miran.keys()) {
    const v = vistos.get(id);
    if (!v?.puesto.pide) continue;
    const puesto = asentar(v.puesto, v.puesto.pide.etapa, ahora);
    if (puesto.pide) proximo = Math.min(proximo, puesto.pide.desde + DURA_MS - ahora);
    else {
      vistos.set(id, { ...v, puesto });
      cambio = true;
    }
  }
  if (proximo !== Infinity) madura = setTimeout(revisar, Math.max(30, proximo));
  if (cambio) avisar();
}

async function leer(): Promise<void> {
  // El que `pa` todavía no listó no tiene nada que leer.
  const ids = [...miran.keys()].filter((id) => !id.startsWith("espera:"));
  const leidas = await Promise.all(ids.map(async (id) => ({ id, v: (await fuente.workerVivo(id).catch(() => null)) as VistaWorkerVivo | null })));
  const ahora = Date.now();
  let cambio = false;
  for (const { id, v } of leidas) {
    if (!v || typeof v.sello !== "string" || !miran.has(id)) continue;
    const antes = vistos.get(id);
    if (antes?.sello === v.sello) continue;
    const puesto = asentar(antes?.puesto, etapaDePaso(v.paso), ahora);
    vistos.delete(id);
    vistos.set(id, { puesto, paso: v.paso, sello: v.sello });
    cambio = true;
  }
  for (const id of vistos.keys()) {
    if (vistos.size <= RECORDADOS) break;
    if (!miran.has(id)) vistos.delete(id);
  }
  if (cambio) avisar();
  revisar();
}

/** Arranca o frena la lectura según haya a quién mirar. */
function acomodar(): void {
  if (relee !== undefined) clearTimeout(relee);
  // En la tarea siguiente: varios que se suman o se van a la vez no reinician el bucle cada vez.
  relee = setTimeout(() => {
    relee = undefined;
    parar?.();
    parar = null;
    if (madura !== undefined) clearTimeout(madura);
    madura = undefined;
    if (miran.size) parar = repetirALaVista(leer, CADA_ETAPAS_MS);
  });
}

const suscribir = (o: () => void) => {
  oyentes.add(o);
  return () => void oyentes.delete(o);
};
const actual = () => version;

/** `paso` sin venir: todavía no se leyó nada de él (o ya no trabaja). */
export type Ubicado = { lugar: Lugar; paso?: PasoVivo | null };

/** El lugar de cada ayudante de `hilos`, por id. El que trabaja y todavía no contó nada, «piensa». */
export function useLugares(hilos: readonly Hilo[]): ReadonlyMap<string, Ubicado> {
  const ahora = Math.floor(Date.now() / 1000);
  const fijos = hilos.map((h) => [h.id, lugarFijo(h, ahora)] as const);
  const clave = fijos.flatMap(([id, l]) => (l === null ? [id] : [])).join("\n");
  useEffect(() => {
    if (!clave) return;
    const ids = clave.split("\n");
    for (const id of ids) miran.set(id, (miran.get(id) ?? 0) + 1);
    acomodar();
    return () => {
      for (const id of ids) {
        const n = (miran.get(id) ?? 1) - 1;
        if (n > 0) miran.set(id, n);
        else miran.delete(id);
      }
      acomodar();
    };
  }, [clave]);
  const v = useSyncExternalStore(suscribir, actual, actual);
  const firma = fijos.map(([id, l]) => `${id}:${l ?? ""}`).join();
  return useMemo(
    () =>
      new Map(
        fijos.map(([id, fijo]) => {
          const visto = vistos.get(id);
          return [id, { lugar: fijo ?? visto?.puesto.etapa ?? "piensa", paso: fijo === null || fijo === "revisa" ? visto?.paso : undefined }];
        }),
      ),
    [firma, v],
  );
}
