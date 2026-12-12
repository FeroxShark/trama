import { lstatSync, unlinkSync } from "node:fs";
import { createConnection, createServer, type ListenOptions, type Socket } from "node:net";

type Relevo = { cerrar(): Promise<void> };

async function relevar(
  escucha: ListenOptions,
  conectar: () => Socket,
  privado = false,
): Promise<Relevo> {
  const conexiones = new Set<Socket>();
  const servidor = createServer({ allowHalfOpen: true }, (entrada) => {
    const salida = conectar();
    for (const [propio, otro] of [[entrada, salida], [salida, entrada]]) {
      conexiones.add(propio);
      propio.on("error", () => propio.destroy());
      propio.once("close", () => {
        conexiones.delete(propio);
        if (!propio.readableEnded || !propio.writableFinished) otro.destroy();
      });
    }
    entrada.pipe(salida).pipe(entrada);
  });

  await new Promise<void>((resolver, rechazar) => {
    servidor.once("error", rechazar);
    const listo = () => {
      servidor.off("error", rechazar);
      resolver();
    };
    // El bind de un socket unix se hace durante listen(). Nace con permisos 0600.
    const mascara = privado ? process.umask(0o177) : undefined;
    try {
      servidor.listen(escucha, listo);
    } finally {
      if (mascara !== undefined) process.umask(mascara);
    }
  });

  let cierre: Promise<void> | undefined;
  return {
    cerrar() {
      return cierre ??= new Promise<void>((resolver) => {
        servidor.close(() => resolver());
        for (const conexion of conexiones) conexion.destroy();
      });
    },
  };
}

export async function relevoAfuera(sock: string, host: string, puerto: number): Promise<Relevo> {
  if (host !== "127.0.0.1" && host !== "localhost") {
    throw new Error("El destino del relevo tiene que ser loopback");
  }
  if (!Number.isInteger(puerto) || puerto < 1 || puerto > 65535) {
    throw new Error("El puerto del destino del relevo es inválido");
  }
  const unix = process.platform !== "win32";
  if (unix) {
    const anterior = lstatSync(sock, { throwIfNoEntry: false });
    if (anterior) {
      if (!anterior.isSocket()) throw new Error("La ruta del relevo está ocupada");
      unlinkSync(sock);
    }
  }
  return relevar({ path: sock }, () => createConnection({
    host,
    port: puerto,
    allowHalfOpen: true,
  }), unix);
}

export function relevoAdentro(puerto: number, sock: string): Promise<Relevo> {
  return relevar({ host: "127.0.0.1", port: puerto }, () => createConnection({
    path: sock,
    allowHalfOpen: true,
  }));
}
