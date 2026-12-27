// Leer un archivo de la actividad de un worker para el visor (archivo-ver.ts) y abrirlo con la app del sistema
// (archivo-abrir.ts): imagen, PDF, texto, markdown, audio; lo que ya no está, lo que miente su extensión y los secretos son null.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { abrirArchivo, abrirCarpeta } from "../electron/archivo-abrir.ts";
import { candidatasArchivo } from "../electron/archivo-candidatas.ts";
import { archivoVistoDe, abribleConSistema } from "../electron/archivo-ruta.ts";
import { tiposDeRutas } from "../electron/archivo-existe.ts";
import { abrirReal, clavesMovidas, esSecreto } from "../electron/archivos-secretos.ts";
import { leerArchivoVisto, TOPES_ARCHIVO } from "../electron/archivo-ver.ts";
import { leerImagenLocal } from "../electron/imagen-local.ts";
import { POSIX } from "./plataforma.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

// Un PNG de 1×1 (inventado, público).
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

const dir = carpetaTemporal("trama-archivo-");
process.on("exit", () => rmSync(dir, { recursive: true, force: true }));
const en = (n: string, contenido: Buffer | string) => {
  const r = path.join(dir, n);
  mkdirSync(path.dirname(r), { recursive: true });
  writeFileSync(r, contenido);
  return r;
};

test("leerArchivoVisto: una imagen, por sus bytes y no por su extensión", async () => {
  const v = await leerArchivoVisto(en("captura.png", PNG));
  assert.deepEqual(v, { tipo: "imagen", mime: "image/png", datos: PNG.toString("base64") });
  // Un .jpg que por dentro es PNG se sirve como PNG; un .png que no es imagen, no.
  assert.equal((await leerArchivoVisto(en("rara.jpg", PNG)))?.tipo === "imagen" && ((await leerArchivoVisto(en("rara.jpg", PNG))) as { mime: string }).mime, "image/png");
  assert.equal(await leerArchivoVisto(en("falsa.png", "esto no es una imagen")), null);
});

test("leerArchivoVisto: un SVG, un PDF y un audio", async () => {
  const svg = await leerArchivoVisto(en("logo.svg", '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"></svg>'));
  assert.equal(svg?.tipo === "imagen" && svg.mime, "image/svg+xml");
  const pdf = await leerArchivoVisto(en("doc.pdf", "%PDF-1.4\n1 0 obj\n"));
  assert.equal(pdf?.tipo === "pdf" && pdf.mime, "application/pdf");
  assert.equal(await leerArchivoVisto(en("falso.pdf", "<html>no soy pdf</html>")), null);
  const mp3 = await leerArchivoVisto(en("pista.mp3", Buffer.from([0x49, 0x44, 0x33, 3, 0])));
  assert.equal(mp3?.tipo === "audio" && mp3.mime, "audio/mpeg");
});

test("leerArchivoVisto: texto y markdown, recortado al tope; un binario con extensión de texto no es texto", async () => {
  assert.deepEqual(await leerArchivoVisto(en("src/a.ts", "const a = 1;\n")), { tipo: "texto", texto: "const a = 1;\n", recortado: false });
  assert.deepEqual(await leerArchivoVisto(en("nota.md", "# hola\n")), { tipo: "markdown", texto: "# hola\n", recortado: false });
  const grande = await leerArchivoVisto(en("grande.log", "x".repeat(TOPES_ARCHIVO.texto + 10)));
  assert.equal(grande?.tipo === "texto" && grande.recortado, true);
  assert.equal(grande?.tipo === "texto" && grande.texto.length, TOPES_ARCHIVO.texto);
  assert.equal(await leerArchivoVisto(en("bin.txt", Buffer.from([0x61, 0, 0x62]))), null);
});

test("leerArchivoVisto: lo que no está, una carpeta, una ruta relativa o no mostrable es null (nunca lanza)", async () => {
  assert.equal(await leerArchivoVisto(path.join(dir, "ya-no-existe", "a.png")), null);
  assert.equal(await leerArchivoVisto(dir), null);
  assert.equal(await leerArchivoVisto("src/a.ts"), null);
  assert.equal(await leerArchivoVisto(en("lleno.zip", "PK")), null);
  assert.equal(await leerArchivoVisto(42), null);
  assert.equal(await leerArchivoVisto(path.join(dir, "..", "x.txt")), null);
});

test("candidatasArchivo: rutas de Windows sólo en Windows (o por /mnt en WSL); las de Linux no en Windows", () => {
  assert.deepEqual(candidatasArchivo("C:\\proy\\a.txt", "win32"), ["C:\\proy\\a.txt"]);
  assert.deepEqual(candidatasArchivo("C:\\proy\\a.txt", "linux"), ["/mnt/c/proy/a.txt"]);
  assert.deepEqual(candidatasArchivo("C:\\proy\\a.txt", "darwin"), []);
  assert.deepEqual(candidatasArchivo("/tmp/a.txt", "linux"), ["/tmp/a.txt"]);
  assert.deepEqual(candidatasArchivo("/tmp/a.txt", "win32"), []);
  // En Windows sale con barras nativas: es lo que recibe shell.openPath, venga de un mensaje con `/` o de expandir `~`.
  assert.deepEqual(candidatasArchivo("C:/proy/sub/", "win32"), ["C:\\proy\\sub\\"]);
  assert.deepEqual(candidatasArchivo("C:\\Users\\ana/carpetas/hija/", "win32"), ["C:\\Users\\ana\\carpetas\\hija\\"]);
  assert.deepEqual(candidatasArchivo("file:///C:/a%20b/c.pdf", "win32"), ["C:\\a b\\c.pdf"]);
  // Normalizar no abre la puerta a subir de carpeta.
  assert.deepEqual(candidatasArchivo("C:/proy/../secreto.txt", "win32"), []);
});

test("esSecreto: claves y credenciales no se muestran", () => {
  for (const r of ["/home/ana/.config/trama/claves.env", "/p/.env", "/p/.env.local", "/home/ana/.ssh/config", "C:\\Users\\ana\\.aws\\credentials", "/p/id_ed25519", "/p/server.pem", "/p/secrets.json"])
    assert.equal(esSecreto(r), true, r);
  for (const r of ["/p/src/entorno.ts", "/p/README.md", "C:\\p\\ambiente.txt"]) assert.equal(esSecreto(r), false, r);
});

test("leerArchivoVisto: un secreto es null aunque exista", async () => {
  assert.equal(await leerArchivoVisto(en("proy/.env", "TOKEN=inventado")), null);
  assert.equal(await leerArchivoVisto(en("home/.ssh/config", "Host x")), null);
});

/** Las credenciales de una carpeta personal, todas inventadas. */
const CREDENCIALES = `
  .claude/.credentials.json .claude.json .codex/auth.json .gemini/oauth_creds.json .gemini/antigravity-cli/antigravity-oauth-token
  .gemini/antigravity-cli/settings.json .gemini/antigravity-cli/mcp/x.json .local/share/opencode/auth.json .grok/auth.json .config/gh/hosts.yml
  .docker/config.json .netrc .git-credentials .npmrc .pypirc .secretos/notas.md .password-store/banco.txt proy/nube.secreto proy/.secretos/a.json
  .config/trama/token .config/trama/cuentas/x/auth.json .config/trama/cuentas/x/data/opencode/auth.json
  .config/trama/cuentas/x/.credentials.json .config/trama/cuentas/x/.gemini/oauth_creds.json .config/trama/cuentas/x/.gemini/antigravity-cli/settings.json .config/trama/claves.env .config/trama/maquinas-sudo.json .config/trama/maquinas-sudo.json.apagado
  .config/shark/telegram.env .config/trama/remote-control/estudio.env proy/PROD.env proy/.envrc proy/servidor.ppk
  AppData/Roaming/Microsoft/Windows/PowerShell/PSReadLine/ConsoleHost_history.txt AppData/Roaming/Microsoft/Windows/PowerShell/PSReadLine/otro.txt
  .local/share/powershell/PSReadLine/ConsoleHost_history.txt .bash_history .zsh_history .zsh_history.txt .python_history .node_repl_history
  .psql_history .local/share/fish/fish_history .mozilla/firefox/x.default/logins.json .mozilla/firefox/x.default/key4.db
  .mozilla/firefox/x.default/cookies.sqlite .gemini/config/mcp_config.json .gemini/antigravity/mcp_config.json`
  .trim()
  .split(/\s+/);
/** Lo que se llama parecido y se tiene que seguir viendo. */
const SE_VEN = `
  proy/secrets.py proy/credentials.ts proy/src/tokens.css proy/token.ts proy/cuentas/lista.json proy/cuentas/token.md proy/config.json proy/auth.json
  proy/hosts.yml .claude/settings.json .codex/config.toml .config/trama/modelos.json .gemini/antigravity-cli/brain/1/plan.md
  proy/ejemplo.env proy/web.example.env proy/sample.env proy/template.env proy/env.ts proy/src/history.ts proy/use_history.ts proy/mcp_config.json
  .claude/plans/plan.md .config/trama/cuentas/x/plans/plan.md .config/trama/cuentas/g/.gemini/antigravity-cli/brain/1/plan.md`
  .trim()
  .split(/\s+/);

test("leerArchivoVisto: ninguna credencial de la carpeta personal se muestra; el código que se llama parecido, sí", async () => {
  const casa = path.join(dir, "casa");
  for (const f of CREDENCIALES) {
    const r = en(`casa/${f}`, "inventado");
    assert.equal(await leerArchivoVisto(r, process.platform, casa), null, f);
    assert.equal(await leerArchivoVisto(`~/${f}`, process.platform, casa), null, `~/${f}`);
    // Varias no se verían igual por no tener extensión: la regla se mira aparte, con las dos barras y con mayúsculas.
    assert.equal(esSecreto(`/home/ana/${f}`, []), true, f);
    assert.equal(esSecreto(`C:\\Users\\Ana\\${f.replaceAll("/", "\\").toUpperCase()}`, []), true, `Windows: ${f}`);
    assert.deepEqual(await tiposDeRutas([r]), [null], f);
  }
  for (const f of SE_VEN) {
    const r = en(`casa/${f}`, "a la vista");
    const v = await leerArchivoVisto(r, process.platform, casa);
    assert.equal(v && "texto" in v && v.texto, "a la vista", f);
    assert.equal(esSecreto(`C:\\Users\\Ana\\${f.replaceAll("/", "\\")}`, []), false, `Windows: ${f}`);
    assert.deepEqual(await tiposDeRutas([r]), ["archivo"], f);
  }
});

test("esSecreto: la carpeta de Trama en Windows y las claves que una variable o una cuenta agregada mueven de lugar", () => {
  for (const f of ["token", "claves.env", "cuentas\\x\\auth.json", "maquinas-sudo.json"]) assert.equal(esSecreto(`C:\\Users\\Ana\\AppData\\Local\\trama\\config\\${f}`, []), true, f);
  assert.equal(esSecreto("C:\\Users\\Ana\\AppData\\Local\\trama\\config\\modelos.json", []), false);
  const casa = path.join(dir, "movida");
  en("movida/.config/trama/cuentas.json", JSON.stringify({ cuentas: [{ id: "a", proveedor: "chatgpt", dir: "~/otra" }] }));
  const env = { XDG_CONFIG_HOME: path.join(casa, "xdg"), CODEX_HOME: path.join(casa, "cx"), TRAMA_CLAVES: path.join(casa, "mias.txt") };
  const movidas = clavesMovidas({ env, home: casa });
  const propias = POSIX ? ["xdg/trama/token"] : [];
  for (const f of ["otra/auth.json", "cx/auth.json", "mias.txt", ...propias]) assert.equal(esSecreto(path.join(casa, f), movidas), true, f);
  for (const f of ["otra/config.toml", "xdg/trama/modelos.json", "cx/config.toml"]) assert.equal(esSecreto(path.join(casa, f), movidas), false, f);
});

test("los planes y las imágenes de una cuenta agregada se ven; sus claves no, tampoco en una carpeta propia", async () => {
  const casa = path.join(dir, "cuentas-dos");
  en("cuentas-dos/.config/trama/cuentas.json", JSON.stringify({ cuentas: [{ id: "a", proveedor: "claude" }, { id: "b", proveedor: "google", dir: "~/otra" }] }));
  const ver = (f: string, c: Buffer | string) => leerArchivoVisto(en(`cuentas-dos/${f}`, c), process.platform, casa);
  assert.equal((await ver(".config/trama/cuentas/a/plans/p.md", "# plan"))?.tipo, "markdown");
  assert.equal((await ver("otra/.gemini/antigravity-cli/brain/1/foto.png", PNG))?.tipo, "imagen");
  for (const f of [".config/trama/cuentas/a/.credentials.json", "otra/.gemini/oauth_creds.json", "otra/.gemini/antigravity-cli/settings.json"]) assert.equal(await ver(f, "{}"), null, f);
});

test("archivo:existen: una carpeta de claves contesta que no está; una de código que se llama parecido, sí", async () => {
  const casa = path.join(dir, "carpetas-claves");
  const hacer = (f: string) => {
    mkdirSync(path.join(casa, f), { recursive: true });
    return path.join(casa, f);
  };
  for (const f of [".ssh", ".ssh/viejas", ".gnupg", ".aws", "proy/.secretos"]) assert.deepEqual(await tiposDeRutas([hacer(f)]), [null], f);
  for (const f of ["proy/src/secrets", "proy/credentials", "proy/cuentas", ".gemini/antigravity-cli/brain", ".config/trama/cuentas/a/plans"]) assert.deepEqual(await tiposDeRutas([hacer(f)]), ["carpeta"], f);
});

test("el tipo sale del archivo real y no del nombre del enlace", { skip: !POSIX && "crear enlaces pide permisos en Windows" }, async () => {
  const enlace = path.join(dir, "enlace-tipo.txt");
  // Ni secreto ni mostrable: por su propio nombre no se vería.
  symlinkSync(en("tipo/registro.raro", "algo"), enlace);
  assert.equal(await leerArchivoVisto(enlace), null);
  const historial = path.join(dir, "enlace-historial.txt");
  symlinkSync(en("tipo/.bash_history", "algo"), historial);
  assert.equal(await leerArchivoVisto(historial), null);
});

test("abrirReal: si donde estaba el archivo ahora hay un enlace, no se lee", { skip: process.platform !== "linux" && "sólo Linux tiene con qué comprobarlo" }, async () => {
  const bueno = realpathSync(en("carrera/bueno.txt", "hola"));
  const f = await abrirReal(bueno);
  assert.equal(await f.readFile("utf8"), "hola");
  await f.close();
  const cambiado = path.join(path.dirname(bueno), "cambiado.txt");
  symlinkSync(en("carrera/claves.env", "CLAVE=inventada"), cambiado);
  await assert.rejects(abrirReal(cambiado));
});

test("un enlace a un secreto, o a una carpeta de secretos, no se muestra ni existe; uno a un archivo común, sí", { skip: !POSIX && "crear enlaces pide permisos en Windows" }, async () => {
  const enlace = (a: string, n: string) => {
    symlinkSync(a, path.join(dir, "enlaces", n));
    return path.join(dir, "enlaces", n);
  };
  const comun = en("enlaces/comun.txt", "hola");
  const clave = enlace(en("guardado/claves.env", "CLAVE=inventada"), "notas.txt");
  const carpeta = path.join(enlace(path.dirname(en("guardado/.secretos/lista.md", "inventado")), "docs"), "lista.md");
  const doble = enlace(clave, "doble.txt");
  const imagen = enlace(en("guardado/.secretos/qr.png", PNG), "foto.png");
  for (const r of [clave, carpeta, doble, imagen]) assert.equal(await leerArchivoVisto(r), null, r);
  assert.equal(await leerImagenLocal(imagen), null);
  const bueno = enlace(comun, "bueno.txt");
  assert.deepEqual(await leerArchivoVisto(bueno), { tipo: "texto", texto: "hola", recortado: false });
  assert.deepEqual(await tiposDeRutas([clave, carpeta, doble, imagen, bueno]), [null, null, null, null, "archivo"]);
});

test("abribleConSistema: documentos y medios sí; programas, scripts y texto no", () => {
  for (const r of ["/p/a.pdf", "C:\\p\\a.docx", "/p/a.xlsx", "/p/a.png", "/p/a.mp4", "/p/a.zip", "/p/a.md", "/p/a.html", "C:\\p\\a.htm"]) assert.equal(abribleConSistema(r), true, r);
  for (const r of ["C:\\p\\setup.exe", "/p/run.sh", "C:\\p\\a.bat", "/p/a.py", "/p/a.docm", "/p/a.svg", "/p/a.desktop", "/p/sin-extension", "/p/a.ts"]) assert.equal(abribleConSistema(r), false, r);
});

test("abrirCarpeta: abre una carpeta que existe, también con ~; un archivo, una relativa o lo que falta, no", async () => {
  const abiertas: string[] = [];
  const abrir = async (r: string) => (abiertas.push(r), "");
  const archivo = en("carpetas/hija/nota.txt", "x");
  const hija = path.dirname(archivo);
  assert.equal(await abrirCarpeta(hija, abrir, dir), true);
  assert.equal(await abrirCarpeta("~/carpetas/hija/", abrir, dir), true);
  assert.equal(await abrirCarpeta("~", abrir, dir), true);
  assert.deepEqual(abiertas, [hija, path.join(dir, "carpetas", "hija") + path.sep, dir]);
  abiertas.length = 0;
  for (const no of [archivo, path.join(dir, "no-esta"), "carpetas/hija", "~otro/x", `${hija}/../hija`, 42, null]) assert.equal(await abrirCarpeta(no, abrir, dir), false, String(no));
  assert.deepEqual(abiertas, []);
  assert.equal(await abrirCarpeta(hija, async () => "no se pudo", dir), false);
  assert.equal(await abrirCarpeta(hija, async () => Promise.reject(new Error("x")), dir), false);
});

test("abrirCarpeta: un archivo con `mostrar` abre su carpeta con el archivo marcado; sin `mostrar`, no", async () => {
  const archivo = en("carpetas/bin/agy", "#!/bin/sh");
  const abiertas: string[] = [];
  const mostrados: string[] = [];
  const abrir = async (r: string) => (abiertas.push(r), "");
  assert.equal(await abrirCarpeta(archivo, abrir, dir, process.platform, (r) => mostrados.push(r)), true);
  assert.equal(await abrirCarpeta("~/carpetas/bin/agy", abrir, dir, process.platform, (r) => mostrados.push(r)), true);
  assert.deepEqual(mostrados, [archivo, archivo]);
  assert.deepEqual(abiertas, []);
  assert.equal(await abrirCarpeta(archivo, abrir, dir), false);
  assert.equal(await abrirCarpeta(path.join(dir, "no-esta"), abrir, dir, process.platform, (r) => mostrados.push(r)), false);
  assert.equal(mostrados.length, 2);
});

test("abrirArchivo: abre un archivo que existe y es abrible; el resto, no", async () => {
  const abiertos: string[] = [];
  const abrir = async (r: string) => (abiertos.push(r), "");
  const pdf = en("abrir/doc.pdf", "%PDF-1.4");
  assert.equal(await abrirArchivo(pdf, abrir), true);
  assert.deepEqual(abiertos, [pdf]);
  assert.equal(await abrirArchivo(path.join(dir, "abrir", "no-esta.pdf"), abrir), false);
  assert.equal(await abrirArchivo(en("abrir/prog.sh", "echo"), abrir), false);
  assert.equal(await abrirArchivo(en("abrir/prog.exe", "MZ"), abrir), false);
  assert.equal(await abrirArchivo("relativa/doc.pdf", abrir), false);
  assert.equal(await abrirArchivo(path.join(dir, "abrir"), abrir), false);
  assert.equal(await abrirArchivo(pdf, async () => "no se pudo"), false);
  assert.equal(await abrirArchivo(pdf, async () => Promise.reject(new Error("x"))), false);
  assert.equal(abiertos.length, 1);
});

test("archivoVistoDe: lo que llega por IPC se valida", () => {
  assert.deepEqual(archivoVistoDe({ tipo: "texto", texto: "x", recortado: true }), { tipo: "texto", texto: "x", recortado: true });
  assert.deepEqual(archivoVistoDe({ tipo: "pdf", mime: "application/pdf", datos: "AAAA" }), { tipo: "pdf", mime: "application/pdf", datos: "AAAA" });
  assert.equal(archivoVistoDe({ tipo: "pdf", mime: "application/pdf", datos: "" }), null);
  assert.equal(archivoVistoDe({ tipo: "pdf", mime: "no es un mime", datos: "AAAA" }), null);
  assert.equal(archivoVistoDe({ tipo: "otro" }), null);
  assert.equal(archivoVistoDe(null), null);
});

test("leerArchivoVisto: expande ~ usando home en imágenes y archivos", async () => {
  en("Imágenes/foto.png", PNG);
  const v = await leerArchivoVisto("~/Imágenes/foto.png", process.platform, dir);
  assert.deepEqual(v, { tipo: "imagen", mime: "image/png", datos: PNG.toString("base64") });
});
