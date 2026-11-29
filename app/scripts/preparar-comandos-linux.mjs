// Lo que la AppImage lleva en resources/comandos para dejar `pa`, `tablero`… en la máquina (electron/comandos-instalar.ts): la app
// compilada fuera del asar y un node propio. Hook `beforePack` de electron-builder.yml; arma build-comandos/{app,node}. Va por una
// carpeta aparte porque electron-builder saca del asar lo que figura como origen en extraResources. El node es el tarball oficial fijado
// por versión y sha256, la misma versión que la del payload de Windows (windows/src/payload-nativo.js).
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const NODE_LINUX = {
  version: "v24.22.1",
  sha256: "6c172a9ab6718f7b801fb5a7bd486af2ee5e32758086a04b84fcce2aa77095e6",
};

const app = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

export default async function prepararComandos() {
  const salida = path.join(app, "build-comandos");
  rmSync(path.join(salida, "app"), { recursive: true, force: true });
  cpSync(path.join(app, "dist-electron"), path.join(salida, "app", "dist-electron"), { recursive: true, filter: (f) => !f.endsWith(".map") });
  cpSync(path.join(app, "package.json"), path.join(salida, "app", "package.json"));
  await prepararNode();
}

async function prepararNode() {
  const { version, sha256 } = NODE_LINUX;
  const destino = path.join(app, "build-comandos", "node");
  const marca = path.join(destino, "VERSION");
  if (existsSync(marca) && existsSync(path.join(destino, "node")) && readFileSync(marca, "utf8").trim() === version) return;
  const nombre = `node-${version}-linux-x64`;
  const url = `https://nodejs.org/dist/${version}/${nombre}.tar.xz`;
  console.log(`bajando ${url}…`);
  const r = await fetch(url);
  if (!r.ok) throw new Error(`no pude bajar ${url}: HTTP ${r.status}`);
  const datos = Buffer.from(await r.arrayBuffer());
  const hay = createHash("sha256").update(datos).digest("hex");
  if (hay !== sha256) throw new Error(`sha256 de ${nombre}.tar.xz: esperaba ${sha256}, vino ${hay}`);
  const tmp = mkdtempSync(path.join(app, "build-comandos", "tmp-"));
  try {
    writeFileSync(path.join(tmp, "node.tar.xz"), datos);
    execFileSync("tar", ["-xJf", path.join(tmp, "node.tar.xz"), "-C", tmp, `${nombre}/bin/node`, `${nombre}/LICENSE`], { windowsHide: true });
    rmSync(destino, { recursive: true, force: true });
    mkdirSync(destino, { recursive: true });
    renameSync(path.join(tmp, nombre, "bin", "node"), path.join(destino, "node"));
    renameSync(path.join(tmp, nombre, "LICENSE"), path.join(destino, "LICENSE"));
    writeFileSync(marca, `${version}\n`);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
