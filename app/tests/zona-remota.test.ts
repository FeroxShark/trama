// electron/zona-remota.ts: qué archivos ve quien pide desde lejos (el celular). Todo inventado, con un HOME temporal.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { leerArchivoVisto } from "../electron/archivo-ver.ts";
import { tiposDeRutas } from "../electron/archivo-existe.ts";
import { leerImagenConMtime } from "../electron/imagen-local.ts";
import { crearCacheImagenesRemotas } from "../electron/imagen-remota.ts";
import { resolverImports } from "../electron/instrucciones-md.ts";
import { antes, despues, dif, lista } from "../electron/puntos.ts";
import { enZona, seVeDeLejos, zonaRemota } from "../electron/zona-remota.ts";
import { POSIX } from "./plataforma.ts";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

const tmp = realpathSync.native(mkdtempSync(path.join(os.tmpdir(), "trama-zona-")));
after(() => rmSync(tmp, { recursive: true, force: true }));
const home = path.join(tmp, "casa");
const afuera = path.join(tmp, "afuera");
const temporal = path.join(tmp, "temporal");
const proyecto = path.join(afuera, "proyecto");
const registry = path.join(home, ".config", "proyectos", "registry.json");

function poner(base: string, rel: string, contenido: string | Buffer = "hola\n"): string {
  const r = path.join(base, rel);
  mkdirSync(path.dirname(r), { recursive: true });
  writeFileSync(r, contenido);
  return r;
}
mkdirSync(home, { recursive: true });
mkdirSync(temporal, { recursive: true });
mkdirSync(proyecto, { recursive: true });
poner(home, ".config/proyectos/registry.json", JSON.stringify({ projects: [{ name: "proyecto", path: proyecto }, { name: "casa-entera", path: tmp }] }));

// `tmps` inyectada: el HOME de la prueba está dentro del /tmp de verdad.
const zona = () => zonaRemota({ env: {}, home, registry, tmps: [temporal] });
const ver = async (ruta: string) => (await leerArchivoVisto(ruta, process.platform, home, await zona()))?.tipo ?? null;
const imagen = async (ruta: string) => {
  const r = await leerImagenConMtime(ruta, { zona: await zona() });
  return r === null ? null : "enPc" in r ? "enPc" : "imagen";
};

const PERMITIDOS = [
  poner(home, "Documentos/nota.txt"),
  poner(home, ".claude/plans/plan.md"),
  poner(home, ".claude/skills/una/SKILL.md"),
  poner(home, ".gemini/antigravity-cli/brain/abc/plan.md"),
  poner(home, ".codex/generated_images/s/nota.txt"),
  poner(home, ".cache/capturas/nota.txt"),
  poner(home, ".local/state/hilos/adjuntos/x/nota.txt"),
  poner(home, ".local/state/pa/worktrees/trama/app/nota.txt"),
  poner(home, ".config/trama/cuentas/dos/plans/plan.md"),
  poner(temporal, "claude-1000/scratch/nota.txt"),
  poner(proyecto, "src/nota.txt"),
  poner(proyecto, ".github/workflows/ci.yml"),
];
poner(home, ".config/trama/cuentas.json", JSON.stringify({ cuentas: [{ id: "dos", proveedor: "claude" }] }));
const NEGADOS = [
  poner(home, ".bashrc.txt"),
  poner(home, ".config/app/ajustes.json", "{}"),
  poner(home, ".claude/settings.json", "{}"),
  poner(home, ".claude/projects/p/memory/nota.md"),
  poner(home, ".config/trama/cuentas/dos/history.jsonl"),
  poner(home, "Documentos/.oculto/nota.txt"),
  poner(home, "Documentos/.oculto.txt"),
  poner(afuera, "otro/nota.txt"),
];

test("archivo:ver: lo permitido se lee y lo oculto o de afuera dice que se abre en la PC", POSIX, async () => {
  for (const r of PERMITIDOS) assert.match(String(await ver(r)), /^(texto|markdown)$/, r);
  for (const r of NEGADOS) assert.equal(await ver(r), "enPc", r);
  // Sin zona (la ventana de la PC) todo sigue como estaba.
  for (const r of NEGADOS) assert.notEqual((await leerArchivoVisto(r, process.platform, home))?.tipo, "enPc", r);
});

test("archivo:ver: lo que no está contesta igual que siempre adentro, y no delata nada afuera", POSIX, async () => {
  assert.equal(await ver(path.join(proyecto, "no-esta.txt")), null);
  assert.equal(await ver(path.join(home, ".config", "no-esta.txt")), "enPc");
  assert.equal(await ver(path.join(afuera, "no-esta.txt")), "enPc");
});

test("un enlace que sale de lo permitido no abre; uno que entra, sí", POSIX, async () => {
  const sale = path.join(proyecto, "sale.txt");
  symlinkSync(path.join(home, ".config", "app", "ajustes.json"), sale);
  const carpeta = path.join(temporal, "puerta");
  symlinkSync(path.join(afuera, "otro"), carpeta);
  const cache = path.join(home, ".cache", "sale.txt");
  symlinkSync(path.join(home, ".bashrc.txt"), cache);
  for (const r of [sale, path.join(carpeta, "nota.txt"), cache]) assert.equal(await ver(r), "enPc", r);
  const entra = path.join(home, ".enlace.txt");
  symlinkSync(path.join(proyecto, "src", "nota.txt"), entra);
  assert.equal(await ver(entra), "texto");
});

test("la lista de secretos sigue valiendo adentro de lo permitido", POSIX, async () => {
  for (const r of [poner(proyecto, ".env"), poner(home, ".cache/x/claves.env"), poner(temporal, ".ssh/config.txt"), poner(home, ".claude/plans/.credentials.json", "{}")])
    assert.equal(await ver(r), null, r);
});

test("una raíz permitida o un proyecto que abarca la casa no cuenta", POSIX, async () => {
  const casa = path.join(tmp, "casa2");
  poner(casa, ".oculto.txt");
  mkdirSync(path.join(casa, ".claude"));
  symlinkSync(casa, path.join(casa, ".cache"));
  symlinkSync(casa, path.join(casa, ".claude", "plans"));
  const z = await zonaRemota({ env: {}, home: casa, registry, tmps: [tmp] });
  assert.equal(await seVeDeLejos(path.join(casa, ".oculto.txt"), z), false);
});

test("imagen:leer: permitido, oculto, enlace que sale y revalidación", POSIX, async () => {
  const buena = poner(home, ".cache/capturas/a.png", PNG);
  const mala = poner(home, ".config/app/a.png", PNG);
  const sale = path.join(proyecto, "sale.png");
  symlinkSync(mala, sale);
  assert.equal(await imagen(buena), "imagen");
  assert.equal(await imagen(mala), "enPc");
  assert.equal(await imagen(sale), "enPc");
  assert.equal(await imagen(poner(proyecto, "b.png", PNG)), "imagen");
  assert.equal(await imagen(poner(temporal, "c.png", PNG)), "imagen");
  assert.deepEqual(await leerImagenConMtime(mala, { zona: await zona(), siMtime: 1 }), { enPc: true });
});

test("la caché de imágenes de otra máquina pasa el aviso y olvida lo que tenía", async () => {
  const c = crearCacheImagenesRemotas();
  await c.obtener("pc", "/x.png", async () => ({ tipo: "image/png", datos: PNG.toString("base64"), mtime: 5 }));
  assert.deepEqual(await c.obtener("pc", "/x.png", async () => ({ enPc: true })), { enPc: true });
  assert.equal(c.tamano(), 0);
});

test("archivo:existen: lo negado no se confirma", POSIX, async () => {
  const r = await tiposDeRutas([path.join(proyecto, "src"), path.join(home, ".config", "app"), path.join(home, ".bashrc.txt"), "~/Documentos/nota.txt"], process.platform, home, await zona());
  assert.deepEqual(r, ["carpeta", null, null, "archivo"]);
});

test("@archivo de las instrucciones: desde lejos no entra lo que no se ve", POSIX, async () => {
  poner(home, ".config/app/reglas.md", "OCULTO\n");
  poner(home, "Documentos/reglas.md", "A LA VISTA\n");
  const z = await zona();
  const texto = "@.config/app/reglas.md\n@Documentos/reglas.md";
  assert.equal(await resolverImports(texto, home, (real) => enZona(real, z)), "@.config/app/reglas.md\nA LA VISTA");
  assert.equal(await resolverImports(texto, home), "OCULTO\nA LA VISTA");
});

test("lider:puntoDif: el diff de un turno deja afuera lo que no se ve", POSIX, async () => {
  const raiz = path.join(afuera, "repo");
  const estado = path.join(tmp, "estado-puntos");
  mkdirSync(raiz);
  const g = (...a: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: raiz });
  g("init", "-q");
  poner(raiz, "a.txt", "uno\n");
  g("add", "-A");
  g("commit", "-q", "-m", "base");
  await antes(estado, "s", raiz);
  poner(raiz, "a.txt", "DOS\n");
  poner(raiz, ".oculto/x.txt", "NO-DEBE-VERSE\n");
  await despues(estado, "s");
  const id = (await lista(estado, "s"))[0]!.id;
  // Sin registrar, el repo de afuera no se ve: ni entero ni de a un archivo.
  const z = await zona();
  for (const ruta of [undefined, "a.txt", ".oculto/x.txt"]) {
    const r = await dif(estado, "s", id, ruta, z);
    assert.ok(r.ok && r.valor.enPc && r.valor.texto === "", `${ruta}`);
  }
  // En la PC, entero.
  const pc = await dif(estado, "s", id);
  assert.ok(pc.ok && pc.valor.texto.includes("NO-DEBE-VERSE") && !pc.valor.enPc);
  // Con la raíz permitida, entero.
  const abierta = await dif(estado, "s", id, undefined, { ...z, libres: [...z.libres, raiz] });
  assert.ok(abierta.ok && abierta.valor.texto.includes("NO-DEBE-VERSE") && !abierta.valor.enPc);
  // Con una sola parte permitida: sólo ésa, y lo dice.
  const parte = await dif(estado, "s", id, undefined, { ...z, libres: [...z.libres, path.join(raiz, "a.txt")] });
  assert.ok(parte.ok && parte.valor.texto.includes("DOS") && !parte.valor.texto.includes("NO-DEBE-VERSE") && parte.valor.enPc);
});

test("Windows: mayúsculas, unidades, UNC, AppData y flujos alternativos", async () => {
  const z = await zonaRemota({
    plat: "win32",
    env: { LOCALAPPDATA: "C:\\Users\\Ana\\AppData\\Local" },
    home: "C:\\Users\\Ana",
    registry: path.join(tmp, "no-hay.json"),
    tmps: ["C:\\Users\\Ana\\AppData\\Local\\Temp"],
    real: async (r) => r,
  });
  const si = [
    "c:\\users\\ana\\Documents\\a.txt",
    "C:/USERS/ANA/.Claude/Plans/p.md",
    "C:\\Users\\Ana\\.cache\\c.png",
    "C:\\Users\\Ana\\AppData\\Local\\trama\\estado\\hilos\\adjuntos\\a.png",
    "C:\\Users\\Ana\\AppData\\Local\\Temp\\claude\\x\\a.png",
    "\\\\?\\C:\\Users\\Ana\\Documents\\a.txt",
  ];
  const no = [
    "C:\\Users\\Ana\\AppData\\Roaming\\app\\a.json",
    "C:\\Users\\Ana\\appdata\\local\\trama\\config\\routing.json",
    "C:\\Users\\Ana\\.ssh\\a.txt",
    "C:\\Users\\Ana\\Documents\\..\\AppData\\x.txt",
    "C:\\Users\\Anabel\\a.txt",
    "D:\\Users\\Ana\\a.txt",
    "C:\\Windows\\a.txt",
    "\\\\servidor\\compartido\\a.txt",
    "\\\\localhost\\c$\\Users\\Ana\\Documents\\a.txt",
    "//servidor/compartido/a.txt",
    "\\\\?\\UNC\\servidor\\compartido\\a.txt",
    "C:\\Users\\Ana\\Documents\\a.txt:oculto",
    "/tmp/a.txt",
  ];
  for (const r of si) assert.equal(await seVeDeLejos(r, z), true, r);
  for (const r of no) assert.equal(await seVeDeLejos(r, z), false, r);
});

test("Windows: una ruta de red que no se ve no se toca en el disco", async () => {
  const tocadas: string[] = [];
  const z = await zonaRemota({ plat: "win32", env: {}, home: "C:\\Users\\Ana", registry: path.join(tmp, "no-hay.json"), tmps: [], real: async (r) => (tocadas.push(r), r) });
  tocadas.length = 0;
  assert.equal(await seVeDeLejos("\\\\malo\\x\\a.png", z), false);
  assert.deepEqual(tocadas, []);
});
