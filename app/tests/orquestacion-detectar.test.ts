// Detección de la orquestación propia de la persona en Claude Code (app/electron/orquestacion-detectar.ts): cada señal, los falsos
// positivos que son de Trama, archivos rotos o enormes, sin ~/.claude y las rutas de Windows (con un fs falso, sin mezclar rutas reales).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { LIMITE_LECTURA, detectarOrquestacion, type FsOrq } from "../electron/orquestacion-detectar.ts";
import { caminoDe, type Plataforma } from "../electron/rutas.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const DELEGA = "---\nname: equipo\ndescription: Delegar trabajo a subagentes en paralelo\n---\ncuerpo";
const NO_DELEGA = "---\nname: pdf\ndescription: Lee y arma PDFs\n---\ncuerpo";

/** Un HOME y un proyecto temporales (linux real). */
function tmp(): { home: string; proyecto: string; limpiar: () => void } {
  const raiz = carpetaTemporal("orq-");
  const home = path.join(raiz, "home");
  const proyecto = path.join(raiz, "proyecto");
  mkdirSync(home, { recursive: true });
  mkdirSync(proyecto, { recursive: true });
  return { home, proyecto, limpiar: () => rmSync(raiz, { recursive: true, force: true }) };
}
const escribir = (ruta: string, txt: string) => {
  mkdirSync(path.dirname(ruta), { recursive: true });
  writeFileSync(ruta, txt);
};

/** Un fs falso en memoria con las rutas del plataforma indicada (para Windows). */
function memFs(plat: Plataforma, archivos: Record<string, string>, enlaces: Record<string, string> = {}): FsOrq {
  const j = caminoDe(plat);
  return {
    async listar(dir) {
      const pre = dir + j.sep;
      const nombres = new Map<string, "archivo" | "carpeta" | "enlace" | "otro">();
      const todas = [...Object.keys(archivos), ...Object.keys(enlaces)].filter((k) => k.startsWith(pre));
      // Primero las entradas directas (archivo o symlink), después las carpetas que tienen algo adentro.
      for (const k of todas) {
        const resto = k.slice(pre.length);
        if (!/[\\/]/.test(resto)) nombres.set(resto, k in enlaces ? "enlace" : "archivo");
      }
      for (const k of todas) {
        const resto = k.slice(pre.length);
        const primero = resto.split(/[\\/]/)[0];
        if (/[\\/]/.test(resto) && !nombres.has(primero)) nombres.set(primero, "carpeta");
      }
      if (nombres.size === 0) return null;
      return [...nombres].map(([nombre, tipo]) => ({ nombre, tipo }));
    },
    async leer(ruta) {
      return archivos[ruta] ?? null;
    },
    async destino(ruta) {
      return enlaces[ruta] ?? null;
    },
  };
}

test("sin ~/.claude no hay orquestación y no falla", async () => {
  const t = tmp();
  try {
    const r = await detectarOrquestacion({ home: t.home, proyecto: t.proyecto, plat: "linux" });
    assert.deepEqual(r, { hay: false, señales: [] });
  } finally {
    t.limpiar();
  }
});

test("agentes: agents/*.md en global y en el proyecto", async () => {
  const t = tmp();
  try {
    escribir(path.join(t.home, ".claude", "agents", "revisor.md"), "---\nname: revisor\n---\n");
    escribir(path.join(t.proyecto, ".claude", "agents", "tester.md"), "x");
    const r = await detectarOrquestacion({ home: t.home, proyecto: t.proyecto, plat: "linux" });
    assert.equal(r.hay, true);
    assert.deepEqual(r.señales, [
      { tipo: "agentes", nombre: "revisor", donde: "global" },
      { tipo: "agentes", nombre: "tester", donde: "proyecto" },
    ]);
  } finally {
    t.limpiar();
  }
});

test("skill: sólo si la descripción habla de repartir trabajo (global y proyecto)", async () => {
  const t = tmp();
  try {
    escribir(path.join(t.home, ".claude", "skills", "equipo", "SKILL.md"), DELEGA);
    escribir(path.join(t.home, ".claude", "skills", "pdf", "SKILL.md"), NO_DELEGA);
    escribir(path.join(t.proyecto, ".claude", "skills", "orq", "SKILL.md"), "---\ndescription: Orchestrate the subagent fleet\n---\n");
    const r = await detectarOrquestacion({ home: t.home, proyecto: t.proyecto, plat: "linux" });
    assert.deepEqual(r.señales, [
      { tipo: "skill", nombre: "equipo", donde: "global" },
      { tipo: "skill", nombre: "orq", donde: "proyecto" },
    ]);
  } finally {
    t.limpiar();
  }
});

test("hooks: matcher Task/Agent o evento SubagentStop/SubagentStart en settings.json", async () => {
  const t = tmp();
  try {
    escribir(
      path.join(t.home, ".claude", "settings.json"),
      JSON.stringify({
        hooks: {
          PreToolUse: [{ matcher: "Bash", hooks: [{ command: "echo hola" }] }, { matcher: "Task|Agent", hooks: [{ command: "echo tarea" }] }],
          SubagentStop: [{ hooks: [{ command: "echo fin" }] }],
        },
      }),
    );
    const r = await detectarOrquestacion({ home: t.home, plat: "linux" });
    assert.equal(r.hay, true);
    assert.deepEqual(r.señales, [
      { tipo: "hook", nombre: "PreToolUse: Task|Agent", donde: "global" },
      { tipo: "hook", nombre: "SubagentStop", donde: "global" },
    ]);
  } finally {
    t.limpiar();
  }
});

test("texto: CLAUDE.md con instrucción clara de repartir a subagentes", async () => {
  const t = tmp();
  try {
    escribir(path.join(t.home, ".claude", "CLAUDE.md"), "Antes de programar, delegá en subagentes y revisá lo que vuelva.\n");
    escribir(path.join(t.proyecto, "CLAUDE.md"), "Usá subagentes para buscar en el código.\n");
    const r = await detectarOrquestacion({ home: t.home, proyecto: t.proyecto, plat: "linux" });
    assert.deepEqual(r.señales, [
      { tipo: "texto", nombre: "CLAUDE.md", donde: "global" },
      { tipo: "texto", nombre: "CLAUDE.md", donde: "proyecto" },
    ]);
  } finally {
    t.limpiar();
  }
});

test("falsos positivos de Trama: skill trama-orquestar, copias .de-trama, symlink a Trama, hook de Trama y plantilla", async () => {
  const t = tmp();
  try {
    const trama = path.join(t.home, "Proyectos", "trama@3");
    escribir(path.join(trama, "skills", "x", "SKILL.md"), DELEGA);
    escribir(path.join(t.home, ".claude", "skills", "trama-orquestar", "SKILL.md"), DELEGA);
    escribir(path.join(t.home, ".claude", "skills", "copia", ".de-trama"), "");
    escribir(path.join(t.home, ".claude", "skills", "copia", "SKILL.md"), DELEGA);
    mkdirSync(path.join(t.home, ".claude", "skills"), { recursive: true });
    symlinkSync(path.join(trama, "skills", "x"), path.join(t.home, ".claude", "skills", "enlazada"));
    escribir(path.join(t.home, ".claude", "agents", "viejo.de-trama.md"), "x");
    escribir(
      path.join(t.home, ".claude", "settings.json"),
      JSON.stringify({ hooks: { PreToolUse: [{ matcher: "Task", hooks: [{ command: "node /x/motor/hooks/cierre-cupo.mjs" }] }] } }),
    );
    escribir(path.join(t.home, ".claude", "CLAUDE.md"), "# Líder de Trama\nAntes de delegar, cargá la skill trama-orquestar.\n");
    const r = await detectarOrquestacion({ home: t.home, plat: "linux" });
    assert.deepEqual(r, { hay: false, señales: [] });
  } finally {
    t.limpiar();
  }
});

test("falsos positivos: plugins, una mención suelta de «delegar» y un hook de otro matcher no cuentan", async () => {
  const t = tmp();
  try {
    escribir(path.join(t.home, ".claude", "plugins", "p", "agents", "a.md"), "x");
    escribir(path.join(t.home, ".claude", "CLAUDE.md"), "Prefiero delegar las fechas a la agenda del celular.\n");
    escribir(path.join(t.home, ".claude", "settings.json"), JSON.stringify({ hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ command: "ls" }] }] } }));
    const r = await detectarOrquestacion({ home: t.home, plat: "linux" });
    assert.deepEqual(r, { hay: false, señales: [] });
  } finally {
    t.limpiar();
  }
});

test("archivos rotos o enormes se saltean sin romper las demás señales", async () => {
  const t = tmp();
  try {
    escribir(path.join(t.home, ".claude", "settings.json"), "{ esto no es json");
    escribir(path.join(t.home, ".claude", "skills", "sin-front", "SKILL.md"), "sin encabezado, delegar a subagentes");
    escribir(path.join(t.home, ".claude", "skills", "enorme", "SKILL.md"), DELEGA + "x".repeat(LIMITE_LECTURA + 10));
    escribir(path.join(t.home, ".claude", "agents", "ok.md"), "x");
    const r = await detectarOrquestacion({ home: t.home, plat: "linux" });
    assert.deepEqual(r.señales, [{ tipo: "agentes", nombre: "ok", donde: "global" }]);
  } finally {
    t.limpiar();
  }
});

test("si el disco falla de golpe, devuelve no hay y no lanza", async () => {
  const roto: FsOrq = {
    async listar() {
      throw new Error("sin permiso");
    },
    async leer() {
      throw new Error("sin permiso");
    },
    async destino() {
      throw new Error("sin permiso");
    },
  };
  const r = await detectarOrquestacion({ home: "/x", proyecto: "/y", plat: "linux", fs: roto });
  assert.deepEqual(r, { hay: false, señales: [] });
});

test("sólo Trama instalada (Windows) = no hay", async () => {
  const home = "C:\\Users\\persona";
  const j = caminoDe("win32");
  const fs = memFs("win32", {
    [j.join(home, ".claude", "skills", "trama-orquestar", "SKILL.md")]: DELEGA,
    [j.join(home, ".claude", "CLAUDE.md")]: "# Líder de Trama\n",
    [j.join(home, ".claude", "settings.json")]: JSON.stringify({ hooks: { SubagentStop: [{ hooks: [{ command: "C:\\Program Files\\Trama\\hook.mjs" }] }] } }),
  });
  const r = await detectarOrquestacion({ home, plat: "win32", fs });
  assert.deepEqual(r, { hay: false, señales: [] });
});

test("Windows: skill y hook del proyecto con rutas de Windows", async () => {
  const home = "C:\\Users\\persona";
  const proyecto = "C:\\Proyectos\\app";
  const j = caminoDe("win32");
  const fs = memFs("win32", {
    [j.join(proyecto, ".claude", "skills", "equipo", "SKILL.md")]: DELEGA,
    [j.join(proyecto, ".claude", "settings.json")]: JSON.stringify({ hooks: { PreToolUse: [{ matcher: "Agent", hooks: [{ command: "echo" }] }] } }),
  });
  const r = await detectarOrquestacion({ home, proyecto, plat: "win32", fs });
  assert.deepEqual(r.señales, [
    { tipo: "skill", nombre: "equipo", donde: "proyecto" },
    { tipo: "hook", nombre: "PreToolUse: Agent", donde: "proyecto" },
  ]);
});

test("Windows: un symlink a una carpeta trama@N no cuenta", async () => {
  const home = "C:\\Users\\persona";
  const j = caminoDe("win32");
  const enlace = j.join(home, ".claude", "skills", "x");
  const fs = memFs(
    "win32",
    { [j.join(home, ".claude", "skills", "x", "SKILL.md")]: DELEGA },
    { [enlace]: "C:\\Users\\persona\\Proyectos\\trama@3\\skills\\x" },
  );
  const r = await detectarOrquestacion({ home, plat: "win32", fs });
  assert.deepEqual(r, { hay: false, señales: [] });
});
