import path from "node:path";

export const MENSAJE_PRIVADO = "pa: no corre dentro de Privado (la sección privada de Trama).";

export function entornoPrivado(env: Record<string, string | undefined>): boolean {
  return env.TRAMA_PRIVADO === "1";
}

export function esRutaPrivada(ruta: string, env: Record<string, string | undefined>, home: string): boolean {
  const windows = path.win32.isAbsolute(ruta) && !ruta.startsWith("/");
  const camino = windows ? path.win32 : path.posix;
  const normalizar = (valor: string) => {
    const normal = camino.normalize(valor);
    return (windows ? normal.replaceAll("\\", "/").toLowerCase() : normal).replace(/\/$/, "");
  };
  const boveda = normalizar(camino.join(env.XDG_DATA_HOME || camino.join(home, ".local", "share"), "trama", "boveda"));
  const destino = normalizar(ruta);
  const dentro = (valor: string) => ["/boveda", boveda].some((raiz) => valor === raiz || valor.startsWith(`${raiz}/`));
  return dentro(destino) || dentro(destino.replace(/^\/proc\/\d+\/root(?=\/)/, ""));
}
