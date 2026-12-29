// El aviso de Antigravity CLI (electron/actualizador.ts + actualizacion-agy.ts + instalar-agy.ts) con un `agy` de mentira,
// un HOME de prueba y un servidor local en el lugar de Google (nunca el agy real, nunca ~/.local/bin de verdad, nada
// sale a internet): versión vieja avisa, igual no, ausente no avisa ni consulta, Ocultar, `agy update` si es propio, e
// instalar el oficial si es del sistema (sha malo, sin red, arm64, fuente ajena, topes, hardlink, misma versión).
import { testPosix as test } from "./plataforma.ts";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, linkSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { registerHooks } from "node:module";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { after } from "node:test";
import { fileURLToPath } from "node:url";
import { carpetaTemporal } from "../scripts/temporales.mjs";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && spec.endsWith(".js") && ctx.parentURL?.includes("/electron/")) {
      const ts = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec.slice(0, -3) + ".ts");
      if (existsSync(ts)) return next(spec.slice(0, -3) + ".ts", ctx);
    }
    return next(spec, ctx);
  },
});

const tmp = carpetaTemporal("hilos-agy-");
const home = path.join(tmp, "home");
const local = path.join(home, ".local", "bin");
const sistema = path.join(tmp, "sistema");
const marcaUpdate = path.join(tmp, "agy-update.marca");
mkdirSync(sistema, { recursive: true });
process.env.HOME = home;
process.env.USERPROFILE = home; // en Windows os.homedir() mira ésta
assert.equal(os.homedir(), home, "sin HOME de prueba no se corre: se instalaría en el ~/.local/bin de verdad");
process.env.HILOS_STATE = path.join(tmp, "estado");
delete process.env.HILOS_AGY;
process.env.PATH = `${sistema}:${process.env.PATH}`;
// La app no les hace caso: las fuentes no se cambian por variable (lo prueba «las variables de entorno no cambian…»).
process.env.HILOS_AGY_ACTUALIZADOR = "https://malo.test";
process.env.HILOS_AGY_AUR = "https://malo.test/aur";

// El «agy del sistema»: en una carpeta que no se puede escribir, como /usr/bin. `update` no debe correrse nunca.
const delSistema = path.join(sistema, "agy");
writeFileSync(delSistema, `#!/bin/sh\ncase "$1" in --version) echo 1.6.1;; update) echo x > '${marcaUpdate}'; exit 2;; *) exit 2;; esac\n`);
chmodSync(delSistema, 0o555);
chmodSync(sistema, 0o555);
after(() => chmodSync(sistema, 0o755));

/** Un paquete como el de Google: un .tar.gz con `antigravity` adentro, que dice `version`. */
function paquete(version: string, cuerpo = `echo ${version}`) {
  const dir = path.join(tmp, `paquete-${Math.random().toString(36).slice(2)}`);
  mkdirSync(dir);
  writeFileSync(path.join(dir, "antigravity"), `#!/bin/sh\n${cuerpo}\n`);
  execFileSync("tar", ["-czf", "p.tar.gz", "antigravity"], { cwd: dir });
  const datos = readFileSync(path.join(dir, "p.tar.gz"));
  return { datos, sha512: createHash("sha512").update(datos).digest("hex") };
}

/** Lo que contesta el servidor local, por ruta. */
const rutas = new Map<string, string | Buffer>();
const servidor = createServer((req, res) => {
  const r = rutas.get(req.url ?? "");
  res.writeHead(r === undefined ? 404 : 200).end(r);
});
await new Promise<void>((listo) => servidor.listen(0, "127.0.0.1", listo));
servidor.unref();
const aca = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
const pedidos: string[] = [];
/** El `fetch` que manda lo «oficial» al servidor local; anota a qué se pidió. */
const real = globalThis.fetch;
const traer: typeof fetch = (url, init) => {
  pedidos.push(String(url));
  const u = new URL(String(url));
  return real(`${aca}${u.pathname}`, init);
};
globalThis.fetch = traer;

const ALMACEN = "https://storage.googleapis.com/antigravity-public/antigravity-cli";
const OFICIAL = "https://antigravity-cli-auto-updater-974169037036.us-central1.run.app";
/** Un «Antigravity instalado»: lo que lo distingue (ELF y la dirección de su actualizador), sin ser ejecutable de verdad. */
const antigravity = Buffer.from("\x7fELF viejo antigravity-cli-auto-updater-974169037036 viejo");

/** Publica una versión en el servidor, como el actualizador de Google. */
function publicar(version: string, { arch = "amd64", url = `${ALMACEN}/${version}/linux-x64/cli_linux_x64.tar.gz`, cuerpo, sha512 }: { arch?: string; url?: string; cuerpo?: string; sha512?: string } = {}) {
  const p = paquete(version, cuerpo);
  rutas.set(`/manifests/linux_${arch}.json`, JSON.stringify({ version, url, sha512: sha512 ?? p.sha512 }));
  rutas.set(new URL(url).pathname, p.datos);
}

const { crearActualizador } = await import("../electron/actualizador.ts");
const { actualizarAgy, actualizarDe, entornoActualizarAgy, leerAvisoAgy, ultimaAgy } = await import("../electron/actualizacion-agy.ts");
const { esOficial, instalarAgy, TOPE_DESCARGA } = await import("../electron/instalar-agy.ts");
const { resolverAgy } = await import("../electron/binario.ts");

/** Un `agy` falso: `--version` imprime lo que dice su archivo; `update` lo pasa a `nueva`. */
function agyFalso(nombre: string, instalada: string, nueva: string) {
  const v = path.join(tmp, `${nombre}.ver`);
  const bin = path.join(tmp, nombre);
  writeFileSync(v, instalada);
  writeFileSync(bin, `#!/bin/sh\ncase "$1" in --version) cat '${v}';; update) printf '%s' '${nueva}' > '${v}'; echo actualizado;; *) exit 2;; esac\n`);
  chmodSync(bin, 0o755);
  return bin;
}

function con(nombre: string, bin: string, ultima: string | null) {
  let consultas = 0;
  const a = crearActualizador({
    archivo: path.join(tmp, `${nombre}.json`),
    bin,
    nombre,
    ultima: async () => (consultas++, ultima),
    actualizar: { args: ["update"] },
    entornoActualizar: () => process.env,
    olvidarSiFalta: true,
  });
  return { a, consultas: () => consultas };
}

test("agy más viejo que la última: hay aviso", async () => {
  const { a } = con("vieja", agyFalso("agy-vieja", "1.4.2\n", "1.4.3"), "1.4.3");
  assert.deepEqual(await a.leerAviso(), { instalada: "1.4.2", ultima: "1.4.3" });
});

test("agy igual a la última: no hay aviso", async () => {
  const { a } = con("igual", agyFalso("agy-igual", "1.4.2\n", "1.4.2"), "1.4.2");
  assert.equal(await a.leerAviso(), null);
});

test("agy ausente: no hay aviso ni se consulta la última", async () => {
  const { a, consultas } = con("ausente", path.join(tmp, "no-existe"), "9.9.9");
  assert.equal(await a.leerAviso(), null);
  assert.equal(consultas(), 0);
});

test("agy desinstalado después de un aviso: el aviso se va", async () => {
  const bin = agyFalso("agy-se-va", "1.4.2\n", "1.4.3");
  const archivo = path.join(tmp, "se-va.json");
  const cfg = { archivo, nombre: "se-va", ultima: async () => "1.4.3", actualizar: { args: ["update"] }, entornoActualizar: () => process.env, olvidarSiFalta: true };
  assert.ok(await crearActualizador({ ...cfg, bin }).leerAviso());
  assert.equal(await crearActualizador({ ...cfg, bin: path.join(tmp, "ya-no-esta") }).leerAviso(), null);
});

test("sin red (la última no se sabe): sin aviso, y se vuelve a preguntar", async () => {
  const { a, consultas } = con("sin-red", agyFalso("agy-sin-red", "1.4.2\n", "1.4.3"), null);
  assert.equal(await a.leerAviso(), null);
  assert.equal(await a.leerAviso(), null);
  assert.equal(consultas(), 2);
});

test("a la fuente de la última no se le vuelve a preguntar antes de 6 h", async () => {
  const { a, consultas } = con("seis-horas", agyFalso("agy-seis", "1.4.2\n", "1.4.3"), "1.4.3");
  await a.leerAviso();
  await a.leerAviso();
  assert.equal(consultas(), 1);
});

test("Ocultar apaga el aviso de esa versión", async () => {
  const { a } = con("oculta", agyFalso("agy-oculta", "1.4.2\n", "1.4.3"), "1.4.3");
  const vistos: unknown[] = [];
  a.alCambiarAviso((x) => vistos.push(x));
  assert.ok(await a.leerAviso());
  await a.descartar();
  assert.equal(await a.leerAviso(), null);
  assert.deepEqual(vistos.at(-1), null);
});

test("Actualizar (genérico) corre `<bin> update` y deja la versión nueva", async () => {
  const bin = agyFalso("agy-act", "1.4.2\n", "1.4.3");
  const { a } = con("act", bin, "1.4.3");
  await a.leerAviso();
  assert.deepEqual(await a.actualizar(), { ok: true, version: "1.4.3" });
  assert.equal(readFileSync(path.join(tmp, "agy-act.ver"), "utf8"), "1.4.3");
  assert.equal(await a.leerAviso(), null);
});

test("Actualizar que no sube la versión es un error, con lo que dijo", async () => {
  const { a } = con("no-sube", agyFalso("agy-no-sube", "1.4.2\n", "1.4.2"), "1.4.3");
  await a.leerAviso();
  const r = await a.actualizar();
  assert.equal(r.ok, false);
});

test("agy propio y escribible: `agy update`, sin bajar nada, aunque se llegue por un enlace", () => {
  const bin = agyFalso("agy-propio", "1.4.2", "1.4.3");
  const enlace = path.join(tmp, "agy-enlace");
  symlinkSync(bin, enlace);
  assert.deepEqual(actualizarDe(bin, "linux"), { args: ["update"], bin });
  assert.deepEqual(actualizarDe(enlace, "linux"), { args: ["update"], bin: enlace });
});

test("agy del sistema (o un enlace a él): se instala el oficial en vez de `agy update`", () => {
  const enlace = path.join(tmp, "agy-enlace-sistema");
  symlinkSync(delSistema, enlace);
  for (const bin of [delSistema, enlace, "agy"]) assert.ok("propia" in actualizarDe(bin, "linux"), bin);
});

test("Actualizar sin el freno de auto-actualización que pone el paquete del sistema", () => {
  process.env.AGY_CLI_DISABLE_AUTO_UPDATE = "1";
  try {
    assert.equal(entornoActualizarAgy("linux").AGY_CLI_DISABLE_AUTO_UPDATE, undefined);
    assert.equal(entornoActualizarAgy("win32").AGY_CLI_DISABLE_AUTO_UPDATE, "1", "Windows queda como estaba");
  } finally {
    delete process.env.AGY_CLI_DISABLE_AUTO_UPDATE;
  }
});

test("~/.local/bin/agy gana sobre el del sistema aunque el PATH no lo traiga primero; HILOS_AGY manda igual", () => {
  const esta = () => true;
  assert.equal(resolverAgy({ PATH: "/usr/bin:/h/.local/bin" }, "/h", esta, "linux"), "/h/.local/bin/agy");
  assert.equal(resolverAgy({ PATH: "/usr/bin", HILOS_AGY: "/x/agy" }, "/h", esta, "linux"), "/x/agy");
  assert.equal(resolverAgy({ PATH: "/usr/bin" }, "/h", (f) => f === "/usr/bin/agy", "linux"), "/usr/bin/agy");
});

/** Una instalación en una carpeta de mentira que ya tiene un `agy` viejo: para ver que un fallo no lo toca. */
function destinoConViejo(nombre: string) {
  const destino = path.join(tmp, nombre);
  mkdirSync(destino);
  writeFileSync(path.join(destino, "agy"), antigravity);
  return destino;
}
const intacto = (destino: string) => {
  assert.deepEqual(readdirSync(destino), ["agy"], "no queda nada de lo bajado");
  assert.deepEqual(readFileSync(path.join(destino, "agy")), antigravity);
};
const base = "https://oficial.test";

test("instalar: deja el binario bajado y ejecutable en el destino, sin restos", async () => {
  publicar("1.6.4");
  const destino = path.join(tmp, "nuevo", "bin");
  const final = await instalarAgy({ base, destino, arch: "x64", traer });
  assert.equal(final, path.join(destino, "agy"));
  assert.equal(execFileSync(final, ["--version"]).toString().trim(), "1.6.4");
  assert.deepEqual(readdirSync(destino), ["agy"]);
});

test("instalar: sobre un enlace al del sistema reemplaza el enlace, no lo que apunta", async () => {
  publicar("1.6.4");
  const destino = path.join(tmp, "con-enlace");
  mkdirSync(destino);
  symlinkSync(delSistema, path.join(destino, "agy"));
  await instalarAgy({ base, destino, arch: "x64", traer, delSistema: [delSistema] });
  assert.equal(lstatSync(path.join(destino, "agy")).isFile(), true);
  assert.match(readFileSync(delSistema, "utf8"), /1\.6\.1/);
});

test("instalar: sha512 que no coincide: no toca nada", async () => {
  publicar("1.6.4", { sha512: "0".repeat(128) });
  const destino = destinoConViejo("sha-malo");
  await assert.rejects(instalarAgy({ base, destino, arch: "x64", traer }), /main\.agyDanado/);
  intacto(destino);
});

test("instalar: sin red (en el manifiesto o en la descarga): no toca nada", async () => {
  const destino = destinoConViejo("sin-red-inst");
  const cae: typeof fetch = async () => {
    throw new Error("sin red");
  };
  await assert.rejects(instalarAgy({ base, destino, arch: "x64", traer: cae }), /main\.agySinRed/);
  publicar("1.6.4");
  const caeAlBajar: typeof fetch = (url, init) => (String(url).endsWith(".json") ? traer(url, init) : cae(url, init));
  await assert.rejects(instalarAgy({ base, destino, arch: "x64", traer: caeAlBajar }), /main\.agySinRed/);
  const cortada: typeof fetch = async (url, init) =>
    String(url).endsWith(".json") ? traer(url, init) : new Response(new ReadableStream({ pull: (c) => c.error(new Error("cortada")) }));
  await assert.rejects(instalarAgy({ base, destino, arch: "x64", traer: cortada }), /main\.agySinRed/);
  intacto(destino);
});

test("instalar: en arm64 pide el manifiesto de arm64; en otro procesador lo dice", async () => {
  publicar("1.6.4", { arch: "arm64" });
  pedidos.length = 0;
  await instalarAgy({ base, destino: path.join(tmp, "arm"), arch: "arm64", traer });
  assert.equal(pedidos[0], "https://oficial.test/manifests/linux_arm64.json");
  await assert.rejects(instalarAgy({ base, destino: path.join(tmp, "riscv"), arch: "riscv64", traer }), /main\.agyArquitectura/);
  assert.equal(existsSync(path.join(tmp, "riscv")), false);
});

test("instalar: un host ajeno o sin https se rechaza sin pedirlo", async () => {
  const destino = destinoConViejo("ajeno");
  for (const url of ["https://malo.test/agy.tar.gz", "http://storage.googleapis.com/agy.tar.gz", "https://storage.googleapis.com.malo.test/antigravity-public/antigravity-cli/agy.tar.gz"]) {
    publicar("1.6.4", { url });
    pedidos.length = 0;
    await assert.rejects(instalarAgy({ base, destino, arch: "x64", traer }), /main\.agyNoOficial/);
    assert.equal(pedidos.length, 1, url);
  }
  await assert.rejects(instalarAgy({ base: "http://oficial.test", destino, arch: "x64", traer }), /main\.agyNoOficial/);
  intacto(destino);
});

test("instalar: una versión que no arranca se descarta", async () => {
  publicar("1.6.4", { cuerpo: "exit 1" });
  const destino = destinoConViejo("no-arranca");
  await assert.rejects(instalarAgy({ base, destino, arch: "x64", traer }), /main\.agyNoArranca/);
  intacto(destino);
});

test("del almacén sólo vale la carpeta oficial: ni otro bucket, ni puerto, usuario o `..`", () => {
  const real = `${ALMACEN}/1.6.4-4620199824064512/linux-x64/cli_linux_x64.tar.gz`;
  assert.equal(esOficial(real, OFICIAL), true);
  assert.equal(esOficial(`${OFICIAL}/manifests/linux_amd64.json`, OFICIAL), true);
  const resto = "antigravity-public/antigravity-cli";
  for (const url of [
    "https://storage.googleapis.com/otro-bucket/antigravity-cli/a.tar.gz",
    "https://storage.googleapis.com/antigravity-public/antigravity-x/a.tar.gz",
    "https://storage.googleapis.com/antigravity-public/antigravity-cli-x/a.tar.gz",
    `https://storage.googleapis.com:443/${resto}/a.tar.gz`,
    `https://storage.googleapis.com:8443/${resto}/a.tar.gz`,
    `https://alguien@storage.googleapis.com/${resto}/a.tar.gz`,
    `https://storage.googleapis.com/${resto}/../../otro/a.tar.gz`,
    `https://storage.googleapis.com/${resto}/%2e%2e/a.tar.gz`,
    `https://storage.googleapis.com/${resto}/.%2E/a.tar.gz`,
    `https://storage.googleapis.com/${resto}/.\t./a.tar.gz`,
    `https://storage.googleapis.com/${resto}\\..\\a.tar.gz`,
  ])
    assert.equal(esOficial(url, OFICIAL), false, url);
});

test("instalar: un manifiesto de más de 64 KB se rechaza, aunque no diga cuánto pesa", async () => {
  publicar("1.6.4");
  const manifiesto = JSON.parse(String(rutas.get("/manifests/linux_amd64.json")));
  rutas.set("/manifests/linux_amd64.json", JSON.stringify({ ...manifiesto, relleno: "x".repeat(65 * 1024) }));
  const destino = destinoConViejo("manifiesto-gordo");
  await assert.rejects(instalarAgy({ base, destino, arch: "x64", traer }), /main\.agyDemasiado/);
  intacto(destino);
});

test("instalar: una descarga que pasa el tope se corta mientras baja y se limpia", async () => {
  publicar("1.6.4");
  let dados = 0;
  const sinFin: typeof fetch = async (url, init) =>
    String(url).endsWith(".json")
      ? traer(url, init)
      : new Response(new ReadableStream({ pull: (c) => (++dados > 2000 ? c.close() : c.enqueue(new Uint8Array(1024))) }));
  const destino = destinoConViejo("descarga-gorda");
  await assert.rejects(instalarAgy({ base, destino, arch: "x64", traer: sinFin, tope: 8 * 1024 }), /main\.agyDemasiado/);
  assert.ok(dados < 1000, `se cortó en el trozo ${dados}`);
  intacto(destino);
  assert.ok(TOPE_DESCARGA > 3 * 133_361_554 && TOPE_DESCARGA <= 1024 ** 3, "holgado sobre el paquete de hoy");
});

test("instalar: un guion propio que se llama agy no se toca", async () => {
  publicar("1.6.4");
  const destino = path.join(tmp, "guion-propio");
  mkdirSync(destino);
  writeFileSync(path.join(destino, "agy"), "#!/bin/sh\necho lo mio\n", { mode: 0o644 });
  pedidos.length = 0;
  await assert.rejects(instalarAgy({ base, destino, arch: "x64", traer }), /main\.agyOcupado/);
  assert.equal(readFileSync(path.join(destino, "agy"), "utf8"), "#!/bin/sh\necho lo mio\n");
  assert.equal(pedidos.length, 0, "ni se baja");
  // Tampoco un enlace a algo propio, ni una carpeta.
  const enlace = path.join(tmp, "enlace-propio");
  mkdirSync(enlace);
  symlinkSync(path.join(destino, "agy"), path.join(enlace, "agy"));
  await assert.rejects(instalarAgy({ base, destino: enlace, arch: "x64", traer, delSistema: [delSistema] }), /main\.agyOcupado/);
  assert.equal(lstatSync(path.join(enlace, "agy")).isSymbolicLink(), true);
  mkdirSync(path.join(tmp, "carpeta", "agy"), { recursive: true });
  await assert.rejects(instalarAgy({ base, destino: path.join(tmp, "carpeta"), arch: "x64", traer }), /main\.agyOcupado/);
});

test("instalar: borra los restos de hace más de una hora y deja los recientes (otra instancia)", async () => {
  publicar("1.6.4");
  const destino = path.join(tmp, "restos");
  const viejo = path.join(destino, ".agy-nuevo-viejo");
  const vivo = path.join(destino, ".agy-nuevo-vivo");
  mkdirSync(viejo, { recursive: true });
  mkdirSync(vivo);
  const antes = new Date(Date.now() - 2 * 60 * 60_000);
  utimesSync(viejo, antes, antes);
  await instalarAgy({ base, destino, arch: "x64", traer });
  assert.deepEqual(readdirSync(destino).sort(), [".agy-nuevo-vivo", "agy"]);
});

test("instalar: sin permiso lo dice así, no como falta de lugar", async () => {
  publicar("1.6.4");
  const destino = path.join(tmp, "sin-permiso");
  mkdirSync(destino, { mode: 0o555 });
  try {
    await assert.rejects(instalarAgy({ base, destino, arch: "x64", traer }), /main\.agySinPermiso/);
  } finally {
    chmodSync(destino, 0o755);
  }
});

test("instalar: un paquete con `antigravity` como hardlink se rechaza", async () => {
  const dir = path.join(tmp, "paquete-hardlink");
  mkdirSync(dir);
  // El primero se llama como queda el paquete bajado: al sacar sólo el segundo, tar lo enlaza con ése.
  writeFileSync(path.join(dir, "agy.tar.gz"), "#!/bin/sh\necho 1.6.4\n");
  linkSync(path.join(dir, "agy.tar.gz"), path.join(dir, "antigravity"));
  execFileSync("tar", ["-czf", "p.tar.gz", "agy.tar.gz", "antigravity"], { cwd: dir });
  const datos = readFileSync(path.join(dir, "p.tar.gz"));
  publicar("1.6.4");
  const url = `${ALMACEN}/1.6.4/hardlink.tar.gz`;
  rutas.set(new URL(url).pathname, datos);
  rutas.set("/manifests/linux_amd64.json", JSON.stringify({ version: "1.6.4", url, sha512: createHash("sha512").update(datos).digest("hex") }));
  const destino = destinoConViejo("hardlink");
  await assert.rejects(instalarAgy({ base, destino, arch: "x64", traer }), /main\.agyPaquete/);
  intacto(destino);
});

test("las variables de entorno no cambian de dónde se pregunta: ni el actualizador ni AUR", async () => {
  const vistos: string[] = [];
  const cae = async (url: string): Promise<Response> => {
    vistos.push(url);
    throw new Error("sin red");
  };
  await ultimaAgy(cae, "linux", "x64");
  await ultimaAgy(cae, "win32", "x64");
  assert.deepEqual(vistos, [`${OFICIAL}/manifests/linux_amd64.json`, "https://aur.archlinux.org/rpc/v5/info?arg[]=antigravity-cli", OFICIAL]);
});

test("la última: AUR y el manifiesto con tope de 64 KB, sin seguir redirecciones y con tiempo máximo", async () => {
  const aur = JSON.stringify({ results: [{ Version: "1.4.5-1" }] });
  const pedidas: Array<{ signal?: unknown; redirect?: unknown }> = [];
  const conAur = (cuerpo: () => Response) => async (url: string, init: { signal: AbortSignal; redirect: "error" }) => {
    pedidas.push(init);
    if (url.includes("aur.archlinux.org")) return cuerpo();
    throw new Error("sin red");
  };
  assert.equal(await ultimaAgy(conAur(() => new Response(aur)), "linux", "x64"), "1.4.5");
  assert.equal(pedidas.length, 2);
  for (const p of pedidas) {
    assert.equal(p.redirect, "error");
    assert.ok(p.signal instanceof AbortSignal);
  }
  assert.equal(await ultimaAgy(conAur(() => new Response(aur + " ".repeat(65 * 1024))), "linux", "x64"), null, "AUR de más de 64 KB");
  // Sin fin y sin `content-length`: se corta, no se junta entero.
  let dados = 0;
  const sinFin = () => new Response(new ReadableStream({ pull: (c) => (++dados > 2000 ? c.close() : c.enqueue(new Uint8Array(1024))) }));
  assert.equal(await ultimaAgy(conAur(sinFin), "linux", "x64"), null);
  assert.ok(dados < 200, `se cortó en el trozo ${dados}`);
});

test("instalar: un enlace colgante es ajeno, esté antes o aparezca mientras se baja", async () => {
  publicar("1.6.4");
  const colgado = path.join(tmp, "no-existe-en-ningun-lado");
  const antes = path.join(tmp, "colgante");
  mkdirSync(antes);
  symlinkSync(colgado, path.join(antes, "agy"));
  pedidos.length = 0;
  await assert.rejects(instalarAgy({ base, destino: antes, arch: "x64", traer }), /main\.agyOcupado/);
  assert.equal(pedidos.length, 0, "ni se baja");
  const despues = path.join(tmp, "colgante-despues");
  const aparece: typeof fetch = async (url, init) => {
    if (!String(url).endsWith(".json")) {
      mkdirSync(despues, { recursive: true });
      symlinkSync(colgado, path.join(despues, "agy"));
    }
    return traer(url, init);
  };
  await assert.rejects(instalarAgy({ base, destino: despues, arch: "x64", traer: aparece }), /main\.agyOcupado/);
  for (const d of [antes, despues]) {
    assert.equal(lstatSync(path.join(d, "agy")).isSymbolicLink(), true);
    assert.deepEqual(readdirSync(d), ["agy"], "sin restos");
  }
});

// El módulo entero, con el agy «del sistema» en el PATH y el HOME de prueba. La última sale del estado (recién
// chequeada). Van en orden: fallan dos veces sin tocar nada y la tercera instala.
mkdirSync(path.join(tmp, "estado"), { recursive: true });
writeFileSync(path.join(tmp, "estado", "agy-version.json"), JSON.stringify({ version: 1, chequeado: Date.now(), instalada: "1.6.1", ultima: "1.6.4", descartada: null }));
const arch = process.arch === "arm64" ? "arm64" : "amd64";

test("agy (módulo): la descarga no coincide: error en palabras y sigue el de antes", async () => {
  publicar("1.6.4", { arch, sha512: "0".repeat(128) });
  assert.deepEqual(await leerAvisoAgy(), { instalada: "1.6.1", ultima: "1.6.4" });
  const r = await actualizarAgy();
  assert.ok(!r.ok);
  assert.match(r.error, /main\.agyDanado/);
  assert.equal(existsSync(path.join(local, "agy")), false);
});

test("agy (módulo): lo publicado es la misma versión: error que lo dice, no un número suelto", async () => {
  publicar("1.6.1", { arch });
  const r = await actualizarAgy();
  assert.ok(!r.ok);
  assert.match(r.error, /main\.actSigueIgual.*1\.6\.1/);
  // Ese quedó en ~/.local/bin; se saca para que la que sigue vuelva a partir del sistema.
  rmSync(path.join(local, "agy"));
});

test("agy (módulo): del sistema: instala en ~/.local/bin sin terminal ni `agy update`, y desde ahí usa ése", async () => {
  publicar("1.6.4", { arch });
  pedidos.length = 0;
  assert.deepEqual(await actualizarAgy(), { ok: true, version: "1.6.4" });
  assert.equal(pedidos[0], `${OFICIAL}/manifests/linux_${arch}.json`, "la fuente es la oficial, no la de la variable");
  assert.equal(resolverAgy(process.env, home), path.join(local, "agy"));
  assert.equal(await leerAvisoAgy(), null);
  assert.equal(existsSync(marcaUpdate), false, "no se corrió `agy update`");
  assert.match(readFileSync(delSistema, "utf8"), /1\.6\.1/, "el del sistema no se toca");
});

test("la última de agy en Linux: la del manifiesto oficial; AUR sólo si ése no contesta", async () => {
  const vistos: string[] = [];
  const respuestas = (act: string | "cae" | 500, aur: string | "cae") => async (url: string) => {
    vistos.push(url);
    const r = url.includes("aur.archlinux.org") ? aur : act;
    if (r === "cae") throw new Error("sin red");
    return new Response(String(r), { status: r === 500 ? 500 : 200 });
  };
  const manifiesto = JSON.stringify({ version: "1.4.4", url: "https://x.test/a", sha512: "a".repeat(128) });
  const aur = JSON.stringify({ results: [{ Version: "1.4.5_99-1" }] });
  assert.equal(await ultimaAgy(respuestas(manifiesto, aur), "linux", "x64"), "1.4.4");
  assert.deepEqual(vistos, [`${OFICIAL}/manifests/linux_amd64.json`], "con el oficial no se toca AUR");
  assert.equal(await ultimaAgy(respuestas(manifiesto + " ".repeat(65 * 1024), aur), "linux", "x64"), "1.4.5", "más de 64 KB");
  assert.equal(await ultimaAgy(respuestas("cae", aur), "linux", "x64"), "1.4.5");
  assert.equal(await ultimaAgy(respuestas(500, aur), "linux", "arm64"), "1.4.5");
  assert.equal(await ultimaAgy(respuestas("<html>", aur), "linux", "x64"), "1.4.5");
  assert.equal(await ultimaAgy(respuestas("cae", "cae"), "linux", "x64"), null);
  assert.equal(await ultimaAgy(respuestas("cae", "no es json"), "linux", "x64"), null);
});
