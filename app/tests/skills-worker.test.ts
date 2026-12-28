// Qué skills carga cada worker según su tipo (electron/cli/pa/skills-worker.ts): el inventario, lo que se nombra en el pedido y el
// `--settings` y el argv que salen para cada uno.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { prologo } from "../electron/cli/pa/entorno.ts";
import { argsCierre, armarLanzamiento, escribirHilo, type Corrida } from "../electron/cli/pa/lanzar.ts";
import { main, type Deps } from "../electron/cli/pa/cli.ts";
import { lanzarProyecto } from "../electron/cli/pa/orquesta.ts";
import type { Reparto } from "../electron/cli/pa/programas.ts";
import { descripcionDe, INCLUIDAS_DISENO, INCLUIDAS_SIN_USO, instaladasNombradas, inventarioSkills, nombreDe, skillsNombradas } from "../electron/cli/pa/skills-worker.ts";
import { presetsFabrica } from "../electron/presets-tipos.ts";
import { configTrama } from "../electron/rutas.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const escribir = (f: string, t: string) => {
  mkdirSync(path.dirname(f), { recursive: true });
  writeFileSync(f, t);
};
const skill = (dir: string, d: string, nombre = path.basename(dir)) => escribir(path.join(dir, "SKILL.md"), `---\nname: ${nombre}\ndescription: ${d}\n---\n\n# X\n`);

/** Una máquina de mentira: skills propias, un comando, sincronizadas de claude.ai, cuatro plugins y un repo con la suya. */
function armar(t: TestContext) {
  const raiz = carpetaTemporal("skills-worker-");
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  const claude = path.join(raiz, "claude");
  const repo = path.join(raiz, "repo");
  const env: Record<string, string> = { HOME: raiz, USERPROFILE: raiz, LOCALAPPDATA: path.join(raiz, "local"), PA_STATE: path.join(raiz, "estado"), CLAUDE_CONFIG_DIR: claude };
  const s = path.join(claude, "skills");
  skill(path.join(s, "ui-ux-pro-max"), '"UI/UX design intelligence"');
  skill(path.join(s, "salto"), ">-\n  Find every layout\n  shift in an app");
  skill(path.join(s, "pulido-raro"), "Una que sólo exige la persona en sus reglas");
  skill(path.join(s, "facturas"), "Armar facturas del mes");
  escribir(path.join(claude, "commands", "equipo", "nota.md"), "---\ndescription: Anotar algo\n---\n");
  skill(path.join(s, "synced", "cuenta", "pdf"), "Todo con PDF");
  skill(path.join(s, "synced", "cuenta", "salto"), "layout, repetida");
  escribir(path.join(claude, "CLAUDE.md"), "- Todo lo visual: usar la skill `pulido-raro`.\n");
  const plugin = (dir: string, nombre: string, sk: string, d: string) => {
    escribir(path.join(dir, ".claude-plugin", "plugin.json"), JSON.stringify({ name: nombre }));
    skill(path.join(dir, "skills", sk), d);
  };
  const cache = path.join(claude, "plugins", "cache");
  plugin(path.join(cache, "notas"), "Notas", "crear", "Crear una nota");
  plugin(path.join(cache, "guardia"), "guardia", "mirar", "Mirar el tablero");
  escribir(path.join(cache, "guardia", "hooks", "hooks.json"), "{}");
  plugin(path.join(cache, "viejo"), "viejo", "nada", "Apagado por la persona");
  plugin(path.join(claude, "plugins", "synced", "cuenta", "design"), "design", "critica", "Structured design feedback");
  escribir(
    path.join(claude, "plugins", "installed_plugins.json"),
    JSON.stringify({ plugins: Object.fromEntries(["notas", "guardia", "viejo"].map((n) => [`${n}@m`, [{ scope: "user", installPath: path.join(cache, n) }]])) }),
  );
  escribir(path.join(claude, "settings.json"), JSON.stringify({ enabledPlugins: { "notas@m": true, "guardia@m": true, "viejo@m": false } }));
  skill(path.join(repo, ".claude", "skills", "del-repo"), "La del proyecto");
  const pa = prologo([], env, { out: () => {}, err: () => {} });
  const cfg = configTrama(pa.env, pa.home, pa.plat);
  mkdirSync(cfg, { recursive: true });
  const corrida = (o: Partial<Corrida> = {}): Corrida => ({
    proyecto: "demo", slug: "demo", ts: "1", ruta: repo, rutaTrabajo: repo, rama: "", base: "", origen: "", puesto: "",
    leer: false, usaWorktree: false, tengoLock: false, modelo: "claude-sonnet-5-5", esfuerzo: "", cuenta: "claude", tarea: "x", tareaJefe: "x",
    lanzo: "jefe", sid: "sesion", resume: false, conMcp: false, maxTurns: "", maxBudget: "", autocompact: "", baseDelta: [], jefe: "", jefeId: "", async: false, ...o,
  });
  const lanzar = (o: Partial<Corrida>) => {
    const l = armarLanzamiento(pa, corrida(o));
    const s = JSON.parse(l.settings) as { skillOverrides?: Record<string, string>; enabledPlugins: Record<string, boolean> };
    return { l, texto: l.settings, over: s.skillOverrides ?? {}, plugins: s.enabledPlugins, sinSkills: l.args.includes("--disable-slash-commands") };
  };
  return { raiz, claude, repo, pa, cfg, corrida, lanzar };
}

test("inventario: propias, comandos, sincronizadas, plugins habilitados y las del repo", (t) => {
  const { claude, repo } = armar(t);
  const inv = inventarioSkills(claude, repo);
  assert.deepEqual(inv.skills.map((s) => s.clave), [
    "facturas", "pulido-raro", "salto", "ui-ux-pro-max", "equipo:nota", "anthropic-skills:pdf", "anthropic-skills:salto", "guardia:mirar", "Notas:crear", "design:critica", "del-repo",
  ]);
  assert.deepEqual(inv.plugins, [{ id: "guardia@m", solo: false }, { id: "notas@m", solo: true }, { id: "design@synced", solo: true }]);
  assert.equal(descripcionDe("---\r\ndescription: >-\r\n  una\r\n  dos\r\nname: x\r\n---\r\n"), "una dos");
  assert.deepEqual(inventarioSkills(path.join(claude, "no-existe")), { skills: [], plugins: [] });
});

test("frontend y diseno: las de diseño (fábrica, reglas de la persona, por descripción) y nada más", (t) => {
  const { lanzar } = armar(t);
  for (const tipo of ["frontend", "diseno"]) {
    const { over, plugins, sinSkills } = lanzar({ tipo });
    assert.equal(sinSkills, false, tipo);
    for (const n of ["ui-ux-pro-max", "salto", "pulido-raro", "del-repo", ...INCLUIDAS_DISENO]) assert.equal(over[n], undefined, `${tipo}: ${n} queda`);
    for (const n of ["facturas", "equipo:nota", "anthropic-skills:pdf", "anthropic-skills:salto", ...INCLUIDAS_SIN_USO]) assert.equal(over[n], "off", `${tipo}: ${n} no va`);
    assert.equal(plugins["notas@m"], false, "un plugin que sólo trae skills que no usa");
    assert.equal(plugins["guardia@m"], undefined, "uno con hooks no se apaga");
    assert.equal(plugins["design@synced"], undefined, "el de diseño queda");
  }
});

test("los demás tipos no cargan ninguna y su settings queda como estaba", (t) => {
  const { lanzar } = armar(t);
  for (const tipo of ["mecanico", "lectura", "codigo-acotado", "codigo-multi", "debug", "final", undefined]) {
    for (const leer of [false, true]) {
      const { over, plugins, sinSkills, l } = lanzar({ tipo, leer });
      assert.equal(sinSkills, true, String(tipo));
      assert.deepEqual(over, {});
      assert.deepEqual(plugins, { "caveman@caveman": false });
      assert.ok(l.args.includes("--strict-mcp-config"), "sin MCP");
      if (leer) assert.ok(!l.args[l.args.indexOf("--tools") + 1]!.split(",").includes("Skill"));
    }
  }
});

test("una skill nombrada en el pedido va siempre, sola, y con la herramienta Skill también al leer", (t) => {
  const { lanzar } = armar(t);
  const a = lanzar({ tipo: "codigo-acotado", tareaJefe: "Armá el resumen con la skill facturas." });
  assert.equal(a.sinSkills, false);
  assert.equal(a.over.facturas, undefined);
  for (const n of ["ui-ux-pro-max", "salto", "dataviz", "run"]) assert.equal(a.over[n], "off", n);
  assert.equal(a.plugins["design@synced"], false);
  const b = lanzar({ tipo: "lectura", leer: true, tareaJefe: "usá `Notas:crear`" });
  assert.equal(b.plugins["notas@m"], undefined, "su plugin queda prendido");
  assert.ok(b.l.args[b.l.args.indexOf("--tools") + 1]!.split(",").includes("Skill"));
  assert.equal(lanzar({ tipo: "frontend", tareaJefe: "y la skill `facturas`" }).over.facturas, undefined);
});

test("skillsNombradas: un nombre compuesto alcanza; una palabra común tiene que ir como skill", () => {
  const claves = ["ui-ux-pro-max", "run", "docs", "diseno", "plug:cosa-rara", "stageshow", "otro:stageshow"];
  assert.deepEqual(skillsNombradas("corré npm run test, mirá docs/ y `diseno`; en /home/x/run/ no", claves), []);
  assert.deepEqual(skillsNombradas("no-ui-ux-pro-max-2", claves), []);
  assert.deepEqual(skillsNombradas("ver ui-ux-pro-max y cosa-rara", claves), ["plug:cosa-rara", "ui-ux-pro-max"]);
  for (const x of ["usá /run ahora", "la skill run", "skills: `docs` y «run»", "~/.claude/skills/run/SKILL.md", "con la `run` skill"]) assert.ok(skillsNombradas(x, claves).includes("run"), x);
  assert.deepEqual(skillsNombradas("la skill stageshow", claves), ["stageshow"], "la propia tapa a la del plugin");
});

test("una skill también se nombra por el `name:` de su SKILL.md, y vale la clave de su carpeta", (t) => {
  const { claude, repo, lanzar } = armar(t);
  skill(path.join(claude, "skills", "taste-skill"), "Anti-slop", "design-taste-frontend");
  skill(path.join(claude, "skills", "otra"), "Se llama como la carpeta de otra", "facturas");
  skill(path.join(claude, "plugins", "cache", "notas", "skills", "leer"), "Leer notas", '"leer-notas"');
  const { skills } = inventarioSkills(claude, repo);
  assert.deepEqual(skills.filter((s) => s.alias).map((s) => [s.clave, s.alias]), [["otra", "facturas"], ["taste-skill", "design-taste-frontend"], ["Notas:leer", "Notas:leer-notas"]]);
  const de = (texto: string) => instaladasNombradas(texto, skills);
  assert.deepEqual(de("pulilo con design-taste-frontend"), ["taste-skill"]);
  assert.deepEqual(de("con taste-skill (design-taste-frontend) y leer-notas"), ["Notas:leer", "taste-skill"]);
  assert.deepEqual(de("la skill facturas"), ["facturas"], "la carpeta le gana al `name:` de otra");
  assert.deepEqual(de("algo como mi-design-taste-frontend-2"), []);
  for (const [texto, nombre] of [["---\r\nname: 'a-b'  # x\r\n---\r\n", "a-b"], ["---\nname: dos palabras\n---", ""], ["---\ndescription: x\n---\nname: y", ""], ["name: z", ""]] as const) assert.equal(nombreDe(texto), nombre, texto);
  const a = lanzar({ tipo: "codigo-acotado", tareaJefe: "Usá design-taste-frontend." });
  assert.equal(a.sinSkills, false);
  assert.equal(a.over["taste-skill"], undefined);
  assert.equal(a.over.facturas, "off");
  escribir(path.join(claude, "CLAUDE.md"), "- Siempre: la skill `design-taste-frontend`.\n");
  assert.equal(lanzar({ tipo: "frontend" }).over["taste-skill"], undefined, "las reglas de la persona también");
});

test("de punta a punta: el relanzado por cupo conserva tipo, preset y skills, y --seguir las lee del .hilo", async (t) => {
  const { raiz, repo, claude, cfg } = armar(t);
  const git = (...a: string[]) => spawnSync("git", ["-C", repo, "-c", "user.email=a@b", "-c", "user.name=x", ...a], { encoding: "utf8", windowsHide: true });
  git("init", "-q", "-b", "main");
  git("add", ".claude");
  git("commit", "-qm", "init");
  const registry = path.join(raiz, "registry.json");
  escribir(registry, JSON.stringify({ projects: [{ name: "demo", path: repo }] }));
  const p = presetsFabrica();
  p.presets.mio = { modo: "solo", skills: ["salto"] };
  escribir(path.join(cfg, "presets.json"), JSON.stringify(p));
  mkdirSync(path.join(raiz, "bin"));
  const programa = path.join(raiz, "bin", process.platform === "win32" ? "claude.cmd" : "claude");
  writeFileSync(programa, process.platform === "win32" ? "@echo 9.9.9\r\n" : "#!/bin/sh\necho 9.9.9\n", { mode: 0o755 });
  const env = {
    HOME: raiz, USERPROFILE: raiz, LOCALAPPDATA: path.join(raiz, "local"), PA_STATE: path.join(raiz, "estado"), HILOS_STATE: path.join(raiz, "hilos"),
    CLAUDE_CONFIG_DIR: claude, PROYECTOS_REGISTRY: registry, TRAMA_MODELOS: path.join(raiz, "no-hay.json"), PA_MEMINFO: path.join(raiz, "no-hay"), PA_JEFE: "", PA_JEFE_ID: "", PA_PROTEGER_JUEGO: "0", PA_CACHE_FRIO_MIN: "0", PATH: process.env.PATH,
  };
  const reparto: Reparto = { ruta: "/falso/reparto", ejecutable: () => true, enfriado: async () => null, elegir: async () => ({ rc: 1, salida: "" }), tabla: async () => "", cuentaPara: async () => "", plan: () => 0 };
  const correr = async (cortes: number, ...argv: string[]) => {
    const vueltas: { modelo: string; tipo?: string; preset?: string; skills?: string[]; settings: string; args: string[] }[] = [];
    let err = "";
    const deps: Deps = {
      reparto: () => reparto,
      claudeConSesion: () => true,
      esEjecutable: () => true,
      proyecto: {
        lanzar: lanzarProyecto({
          claude: programa,
          espera529Ms: 1,
          senalesProceso: false,
          ganchos: { relanzarPorCupo: async (lz) => (vueltas.length > cortes ? false : ((lz.c.modelo = "claude-haiku-5-5"), true)) },
          ejecutar: async (lz) => {
            vueltas.push({ modelo: lz.c.modelo, tipo: lz.c.tipo, preset: lz.c.preset, skills: lz.c.skills, settings: lz.settings, args: lz.args });
            const corta = vueltas.length <= cortes;
            escribir(path.join(claude, "projects", repo.replace(/[^A-Za-z0-9]/g, "-"), `${lz.c.sid}.jsonl`), "{}\n");
            writeFileSync(lz.out, JSON.stringify({ type: "result", is_error: corta, session_id: lz.c.sid, result: corta ? "usage limit" : "RESULTADO: listo" }));
            return corta ? 1 : 0;
          },
        }),
      },
    };
    const rc = await main(["demo", "--sin-jefe", ...argv], env, { out: () => {}, err: (x) => (err += x) }, deps);
    assert.equal(rc, 0, err);
    return vueltas;
  };
  const over = (v: { settings: string }) => (JSON.parse(v.settings) as { skillOverrides: Record<string, string> }).skillOverrides;
  const una = await correr(1, "-m", "claude-sonnet-5-5", "--tipo", "codigo-acotado", "--preset", "mio", "Armá el resumen con la skill facturas.");
  assert.deepEqual(una.map((v) => [v.modelo, v.tipo, v.preset]), [["claude-sonnet-5-5", "codigo-acotado", "mio"], ["claude-haiku-5-5", "codigo-acotado", "mio"]]);
  for (const v of una) {
    assert.deepEqual([over(v).salto, over(v).facturas, over(v)["ui-ux-pro-max"]], [undefined, undefined, "off"], v.modelo);
    assert.ok(!v.args.includes("--disable-slash-commands"), v.modelo);
    assert.equal(v.args[v.args.indexOf("--settings") + 1], v.settings, "el argv lleva los settings de esa vuelta");
  }
  assert.deepEqual(over(una[1]!), over(una[0]!));
  const [dos] = await correr(0, "-m", "claude-sonnet-5-5", "--seguir", "Ahora cerralo.");
  assert.deepEqual([dos!.tipo, dos!.preset, dos!.skills], ["codigo-acotado", "mio", ["facturas"]], "salen del .hilo: el pedido nuevo no las nombra");
  assert.deepEqual(over(dos!), over(una[0]!));
});

test("al retomar: el .hilo guarda las nombradas y la vuelta manda exactamente lo mismo", (t) => {
  const { raiz, lanzar, corrida, pa } = armar(t);
  const uno = lanzar({ tipo: "debug", tareaJefe: "con la skill facturas" });
  mkdirSync(uno.l.dir, { recursive: true });
  escribirHilo(uno.l);
  assert.match(readFileSync(path.join(uno.l.dir, "1.hilo"), "utf8"), /^skills=facturas$/m);
  const dos = lanzar({ tipo: "debug", tareaJefe: "seguí", resume: true, skills: ["facturas"] });
  assert.equal(dos.texto, uno.texto);
  assert.equal(dos.sinSkills, false);
  assert.ok(!argsCierre(pa, corrida({ tipo: "debug", skills: ["facturas"] }), { contrato: "c", settings: "{}", nombre: "n", sid: "s" }).includes("--disable-slash-commands"), "el auto-cierre también");
  assert.equal(lanzar({ tipo: "frontend" }).texto, lanzar({ tipo: "frontend" }).texto);
  const sin = lanzar({ ts: "2", tipo: "debug" });
  escribirHilo(sin.l);
  assert.doesNotMatch(readFileSync(path.join(sin.l.dir, "2.hilo"), "utf8"), /^skills=/m);
});

test("lo apagado en Trama sigue apagado y un preset pedido manda", (t) => {
  const { lanzar, cfg } = armar(t);
  escribir(path.join(cfg, "apagados.json"), JSON.stringify({ skills: ["salto"] }));
  escribir(path.join(cfg, "apagados-claude.json"), JSON.stringify({ skillOverrides: { salto: "off" } }));
  assert.equal(lanzar({ tipo: "frontend", tareaJefe: "la skill salto" }).over.salto, "off");
  assert.deepEqual(lanzar({ tipo: "frontend", preset: "todo" }).over, { salto: "off" });
  const p = presetsFabrica();
  p.presets.mio = { modo: "solo", skills: ["facturas"] };
  escribir(path.join(cfg, "presets.json"), JSON.stringify(p));
  const mio = lanzar({ tipo: "frontend", preset: "mio" });
  assert.equal(mio.over.facturas, undefined);
  assert.equal(mio.over["ui-ux-pro-max"], "off");
  assert.equal(mio.over["anthropic-skills:pdf"], "off");
  assert.equal(lanzar({ tipo: "frontend" }).over["pulido-raro"], undefined, "el preset de fábrica no saca las que exigen las reglas");
  p.por_tipo.frontend = "mio";
  escribir(path.join(cfg, "presets.json"), JSON.stringify(p));
  assert.equal(lanzar({ tipo: "frontend" }).over["pulido-raro"], "off", "uno que eligió la persona, sí");
});

test("con la forma de repartir propia o ninguna, un worker sin preset pedido no carga la skill de Trama", (t) => {
  const { lanzar, claude, cfg } = armar(t);
  skill(path.join(claude, "skills", "trama-orquestar"), "Repartir en workers");
  escribir(path.join(claude, "CLAUDE.md"), "- Para repartir usar la skill `trama-orquestar`.\n");
  assert.equal(lanzar({ tipo: "frontend" }).over["trama-orquestar"], undefined);
  for (const modo of ["propia", "ninguna"]) {
    // `pa` lee modelos.json una vez por proceso: acá cada lanzamiento lo vuelve a abrir.
    escribir(path.join(cfg, "modelos.json"), JSON.stringify({ version: 1, orquestacion: { modo } }));
    assert.equal(lanzar({ tipo: "frontend" }).over["trama-orquestar"], "off", modo);
    assert.equal(lanzar({ tipo: "frontend", tareaJefe: "usá la skill `trama-orquestar`" }).over["trama-orquestar"], undefined, "nombrada va igual");
    assert.equal(lanzar({ tipo: "frontend", preset: "todo" }).over["trama-orquestar"], undefined, "un preset pedido manda");
  }
  assert.ok(existsSync(path.join(claude, "skills", "trama-orquestar", "SKILL.md")), "el archivo no se toca");
});
