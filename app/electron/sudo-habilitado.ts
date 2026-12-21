// El panel para aprobar `sudo` viene apagado: se prende creando `~/.config/trama/maquinas-sudo.json` con las máquinas donde se puede
// correr (`{ "local": {}, "servidor": { "host": "servidor" } }`). Sin ese archivo el MCP no ofrece `pedir_sudo` y el núcleo no acepta pedidos.
import { existsSync } from "node:fs";
import path from "node:path";
import { configTrama } from "./rutas.ts";

export const archivoMaquinasSudo = (env: NodeJS.ProcessEnv = process.env): string => path.join(configTrama(env), "maquinas-sudo.json");
export const sudoHabilitado = (env: NodeJS.ProcessEnv = process.env): boolean => existsSync(archivoMaquinasSudo(env));
