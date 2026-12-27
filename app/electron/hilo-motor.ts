// La conversación de un worker leída en el motor, sin lanzar `pa --hilo`: arma lo mismo que la CLI (la lógica es la de
// cli/pa/hilo.ts) más los resultados de sus herramientas, leyendo el transcript una sola vez y, mientras crece, sólo lo nuevo.
// Sin Electron: lo prueba `tests/hilo-motor.test.ts`.
import { readFile } from "node:fs/promises";
import { errorDeLectura, fuenteDelHilo, mensajesDelStream, salidaDelHilo, sumarAlHilo, visibles, type FuenteHilo, type Msg } from "./cli/pa/hilo.ts";
import type { Pa } from "./cli/pa/entorno.ts";
import { conResultados, imagenesDeHilo } from "./hilo-resultados.ts";
import { convNueva, sumarAConv, type EstadoConv } from "./lider-arma.ts";
import { ColaDeLineas } from "./pasos.ts";
import { tibios } from "./tibios.ts";
import { estadoTranscript } from "./transcript-zst.ts";

export type PaLectura = Pick<Pa, "state" | "env" | "home" | "plat">;

type Leido =
  | { t: string; cola: ColaDeLineas; juntos: Msg[]; conv: EstadoConv }
  | { stream: string; firma: string; msgs: Msg[] };

export function crearHilos(pa: () => PaLectura) {
  const leidos = tibios<Leido>();
  /** Una lectura por corrida a la vez: dos juntas avanzarían lo mismo dos veces. */
  const turnos = new Map<string, Promise<unknown>>();
  const lecturas = { completas: 0, incrementales: 0 };

  async function deTranscript(id: string, f: FuenteHilo): Promise<{ todos: Msg[]; conv: EstadoConv }> {
    let e = leidos.sacar(id);
    if (!e || !("t" in e) || e.t !== f.t) {
      e = { t: f.t, cola: new ColaDeLineas(), juntos: [], conv: convNueva() };
      lecturas.completas++;
    } else lecturas.incrementales++;
    const x = e;
    let falla: unknown;
    await x.cola.avanzar(
      f.t,
      (l) => {
        let o: unknown;
        try {
          o = JSON.parse(l);
        } catch {
          return;
        }
        sumarAlHilo(x.juntos, o);
        if (o && typeof o === "object") sumarAConv(x.conv, o);
      },
      () => {
        x.juntos = [];
        x.conv = convNueva();
      },
      (err) => (falla = err),
    );
    // Lo que quedó a medias no se guarda: la próxima se arma de nuevo. Un archivo que ya no está es una conversación vacía.
    if (falla !== undefined && (falla as NodeJS.ErrnoException).code !== "ENOENT") throw new Error(errorDeLectura(id, f.t, falla));
    leidos.poner(id, x, x.cola.bytes);
    return { todos: visibles(x.juntos), conv: x.conv };
  }

  async function deStream(id: string, f: FuenteHilo): Promise<Msg[]> {
    const st = await estadoTranscript(f.stream).catch(() => null);
    const firma = st ? `${st.ino}:${st.size}:${st.mtimeMs}` : "";
    const previo = leidos.mirar(id);
    if (previo && "stream" in previo && previo.stream === f.stream && previo.firma === firma) {
      lecturas.incrementales++;
      return previo.msgs;
    }
    lecturas.completas++;
    // Sin stream que leer: vacío, como la CLI.
    const texto = await readFile(f.stream, "utf8").catch(() => "");
    const msgs = mensajesDelStream(pa(), f, id, texto);
    leidos.poner(id, { stream: f.stream, firma, msgs }, st?.size ?? 0);
    return msgs;
  }

  async function leer(id: string, n: number, antes: number | null, opts?: { sinImagenes?: boolean; soloImagenes?: boolean }): Promise<unknown> {
    const p = pa();
    const f = fuenteDelHilo(p, id);
    if (!f) throw new Error(`pa: no encuentro la corrida '${id}' en ${p.state}.`);
    if (!f.t) {
      if (opts?.soloImagenes) return { version: 1, id, imagenes: [] };
      return salidaDelHilo(id, f, f.stream ? await deStream(id, f) : [], n, antes).salida;
    }
    const { todos, conv } = await deTranscript(id, f);
    const base = salidaDelHilo(id, f, todos, n, antes).salida;
    if (opts?.soloImagenes) return imagenesDeHilo(conResultados(base, conv));
    return conResultados(base, conv, { sinImagenes: opts?.sinImagenes === true });
  }

  return {
    lecturas,
    retenidos: leidos.retenidos,
    /** La página de `n` mensajes que termina antes de `antes` (`null`: la última). */
    leer(id: string, n: number, antes: number | null, opts?: { sinImagenes?: boolean; soloImagenes?: boolean }): Promise<unknown> {
      const previo = turnos.get(id) ?? Promise.resolve();
      const esta = previo.catch(() => {}).then(() => leer(id, n, antes, opts));
      turnos.set(id, esta);
      void esta
        .finally(() => {
          if (turnos.get(id) === esta) turnos.delete(id);
        })
        .catch(() => {});
      return esta;
    },
  };
}
