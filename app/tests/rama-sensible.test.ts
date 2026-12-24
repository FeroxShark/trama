// Qué rama es sensible (cli/pa/sensible.ts), qué dijo su auditoría (cli/pa/auditoria.ts) y el aviso de `--integrar` a mano.
// Nada de esto se ejecuta: los comandos son texto de ejemplo dentro de un diff.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { conCommit, estadoAuditoria, veredictoDe } from "../electron/cli/pa/auditoria.ts";
import { prologo, type Env } from "../electron/cli/pa/entorno.ts";
import { fijarProyecto } from "../electron/cli/pa/ramas-base.ts";
import { cmdIntegrar } from "../electron/cli/pa/ramas.ts";
import { archivosDeDiff, motivosSensibles } from "../electron/cli/pa/sensible.ts";

const temas = (ruta: string, ...agregadas: string[]) => motivosSensibles([{ ruta, agregadas }]).map((m) => m.tema);

test("es sensible: cada tema, por la ruta o por lo que agrega", () => {
  const casos: [string, string, string][] = [
    ["sudo", "app/x.ts", 'await correr("sudo", ["-n", "true"]);'],
    ["sudo", "instalar.sh", "  sudo systemctl restart x"],
    ["sudo", "app/electron/sudo-pedidos.ts", "const a = 1;"],
    ["llaves o contraseñas", "app/x.ts", "const k = process.env.OPENAI_API_KEY;"],
    ["llaves o contraseñas", "app/clave-pc.ts", "const a = 1;"],
    ["hooks que frenan", "motor/hooks/destructive-guard.mjs", "const a = 1;"],
    ["hooks que frenan", "motor/hooks/lectura.mjs", 'salir({ permissionDecision: "deny" });'],
    ["permisos", "app/x.ts", 'args.push("--dangerously-skip-permissions");'],
    ["permisos", "x.sh", "chmod a+w /srv"],
    ["borrado de archivos", "app/x.ts", "rmSync(carpeta, { recursive: true, force: true });"],
    ["borrado de archivos", "x.sh", 'rm -r "$DESTINO"'],
    ["pagos", "web/cobrar.ts", 'import Stripe from "stripe";'],
    ["red expuesta", "app/x.ts", 'servidor.listen(8080, "0.0.0.0");'],
    ["red expuesta", "app/x.ts", "servidor.listen(puerto);"],
  ];
  for (const [tema, ruta, linea] of casos) assert.deepEqual(temas(ruta, linea), [tema], `${ruta}: ${linea}`);
});

test("no es sensible: documentación, pruebas, textos, comentarios y borrar lo temporal", () => {
  const casos: [string, string][] = [
    ["README.md", "Instalalo con sudo, borrá con rm -r y poné tu API_KEY."],
    ["app/tests/sudo-pedidos.test.ts", 'spawn("sudo");'],
    ["app/src/i18n/es.ts", '"sudo.titulo": "Pide sudo",'],
    ["app/x.ts", "// corre sudo y borra: rmSync(x, { recursive: true })"],
    ["app/x.ts", 'throw new Error("hace falta sudo para esto");'],
    ["x.sh", "# sudo no hace falta"],
    ["app/src/hooks/useAviso.ts", 'const d = "deny";'],
    ["app/src/hilo/scrollGuardado.ts", "const a = 1;"],
    ["app/x.ts", "servidor.listen(0, '127.0.0.1');"],
    ["app/x.ts", "rmSync(tmp, { recursive: true });"],
  ];
  for (const [ruta, linea] of casos) assert.deepEqual(temas(ruta, linea), [], `${ruta}: ${linea}`);
  assert.deepEqual(temas("app/x.ts", 'const casa = mkdtempSync("x");', "rmSync(casa, { recursive: true });"), []);
});

test("de un hook se mira el archivo entero: sacarle una regla a uno que frena también cuenta", () => {
  assert.equal(motivosSensibles([{ ruta: "motor/hooks/lectura.mjs", agregadas: [], entero: 'salir("deny")' }]).length, 1);
  assert.equal(motivosSensibles([{ ruta: "motor/hooks/latido.mjs", agregadas: ["const a = 1;"], entero: "latir();" }]).length, 0);
});

test("archivosDeDiff: borrados, sólo el modo, y líneas que parecen encabezados", () => {
  const d = [
    "diff --git a/a b.ts b/a b.ts", "--- a/a b.ts", "+++ b/a b.ts", "@@ -1,2 +1,2 @@", "--- viejo", "-x", "+++ nuevo", "+diff --git a/z b/z",
    "diff --git a/m.sh b/m.sh", "old mode 100644", "new mode 100755",
    "diff --git a/f b/f", "deleted file mode 100644", "--- a/f", "+++ /dev/null", "@@ -1 +0,0 @@", "-chau", "",
  ].join("\n");
  assert.deepEqual(archivosDeDiff(d), [
    { ruta: "a b.ts", agregadas: ["++ nuevo", "diff --git a/z b/z"] },
    { ruta: "m.sh", agregadas: [] },
    { ruta: "f", agregadas: [] },
  ]);
});

test("veredictoDe: sólo la línea pedida; lo contradictorio es dudoso", () => {
  assert.equal(veredictoDe("RESULTADO: VEREDICTO: sin problemas\nBAJO a.ts:1"), "bien");
  assert.equal(veredictoDe("RESULTADO: **VEREDICTO: sin problemas.** Leí todo, nada CRITICO ni ALTO."), "bien");
  assert.equal(veredictoDe("VEREDICTO: no integrar"), "mal");
  assert.equal(veredictoDe("VEREDICTO: hay que arreglar el freno"), "mal");
  assert.equal(veredictoDe("VEREDICTO: sin problemas graves, pero hay que arreglar uno"), "dudoso");
  assert.equal(veredictoDe("VEREDICTO: sin problemas\n1. **ALTO** a.ts:3"), "dudoso");
  assert.equal(veredictoDe("VEREDICTO: sin problemas\nVEREDICTO: no integrar"), "dudoso");
  assert.equal(veredictoDe("Se puede integrar."), null);
});

const SHA = "a".repeat(40);
const RAMA = "pa/demo/1";
const tarea = (sha = SHA, rama = RAMA) => conCommit(`AUDITORÍA de la rama ${rama} (sólo lectura: no modificás nada).\nQué hacer:`, sha).replaceAll("\n", " ");

test("estadoAuditoria: en cola, la más nueva con veredicto, y la que siguió a una cortada", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "auditoria-"));
  const poner = (id: string, archivos: Record<string, string>) => Object.entries(archivos).forEach(([e, t]) => writeFileSync(path.join(dir, `${id}.${e}`), t));
  const ver = (sha = SHA, rama = RAMA) => estadoAuditoria(dir, rama, sha).estado;
  assert.equal(ver(), "falta");
  poner("20261224-010000-1", { jefe: `tarea=${tarea()}\n`, pid: String(process.pid) });
  assert.equal(ver(), "en-curso");
  // cortada a la mitad; la sigue otra corrida
  poner("20261224-010000-1", { listo: "rc=1\n", leer: "", hilo: `tarea=${tarea()}\norigen=\n`, json: JSON.stringify({ result: "VEREDICTO: sin problemas", is_error: true }) });
  assert.equal(ver(), "dudosa");
  poner("20261224-020000-1", { leer: "", hilo: "tarea=seguí\norigen=20261224-010000-1\n", json: JSON.stringify({ result: "VEREDICTO: no integrar" }) });
  assert.equal(ver(), "mala");
  poner("20261224-030000-1", { leer: "", hilo: `tarea=${tarea()}\n`, json: JSON.stringify({ result: "VEREDICTO: sin problemas" }) });
  assert.equal(ver(), "buena");
  assert.equal(ver("b".repeat(40)), "falta");
  assert.equal(ver(SHA, "pa/demo/2"), "falta");
});

/** Un repo con una rama lista para integrar que agrega `ruta`. */
function armar(ruta: string, texto: string) {
  const raiz = mkdtempSync(path.join(os.tmpdir(), "pa-sensible-"));
  const repo = path.join(raiz, "demo");
  mkdirSync(repo);
  const git = (...a: string[]) => spawnSync("git", ["-C", repo, "-c", "user.email=a@b", "-c", "user.name=x", ...a], { encoding: "utf8" }).stdout.trim();
  git("init", "-q", "-b", "main");
  git("commit", "-q", "--allow-empty", "-m", "init");
  git("checkout", "-q", "-b", RAMA);
  writeFileSync(path.join(repo, ruta), texto);
  git("add", ruta);
  git("commit", "-q", "-m", "trabajo");
  const sha = git("rev-parse", "HEAD");
  git("checkout", "-q", "main");
  writeFileSync(path.join(raiz, "registry.json"), JSON.stringify({ projects: [{ name: "demo", path: repo }] }));
  let err = "";
  const env: Env = {
    HOME: raiz, USERPROFILE: raiz, PATH: process.env.PATH, PA_STATE: path.join(raiz, "estado"), PROYECTOS_REGISTRY: path.join(raiz, "registry.json"),
    TRAMA_EMPUJE: path.join(raiz, "no-hay.json"), PA_INTEGRAR_ESPERA_S: "0",
    ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot, ComSpec: process.env.ComSpec } : {}),
  };
  const x = fijarProyecto(prologo([], env, { out: () => {}, err: (s) => (err += s) }), "demo", repo);
  writeFileSync(path.join(x.dir, "1.corrida"), `ruta_trabajo=${repo}\nrama=${RAMA}\nbase=${git("rev-parse", "main")}\nproyecto=demo\norigen=\nleer=0\npuesto=1\n`);
  return { x, sha, err: () => err };
}

test("--integrar a mano: una sensible sin auditar entra igual, con el aviso y el comando", async () => {
  const s = armar("x.sh", "sudo true\n");
  assert.equal(await cmdIntegrar(s.x, "1"), 0, s.err());
  assert.match(s.err(), /OJO: pa\/demo\/1 toca algo sensible y nadie auditó este commit: sudo \(x\.sh\)\. La integro igual\.\n.*pa demo --auditar 1 --async --tipo debug\n/);
});

test("--integrar a mano: auditada bien, o no sensible, no avisa nada", async () => {
  const s = armar("x.sh", "sudo true\n");
  writeFileSync(path.join(s.x.dir, "20261224-010000-1.leer"), "");
  writeFileSync(path.join(s.x.dir, "20261224-010000-1.hilo"), `tarea=${tarea(s.sha)}\n`);
  writeFileSync(path.join(s.x.dir, "20261224-010000-1.json"), JSON.stringify({ result: "VEREDICTO: sin problemas" }));
  assert.equal(await cmdIntegrar(s.x, "1"), 0, s.err());
  assert.doesNotMatch(s.err(), /sensible/);
  const n = armar("README.md", "corré sudo true\n");
  assert.equal(await cmdIntegrar(n.x, "1"), 0, n.err());
  assert.doesNotMatch(n.err(), /sensible/);
});
