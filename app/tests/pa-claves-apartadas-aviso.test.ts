// El mensaje al worker que retoma: si `pa` apartó archivos de claves de su carpeta de trabajo, los nombra (nunca el contenido). El recorrido es el de
// verdad (`main` y `lanzarProyecto`) con un motor de mentira que sólo anota la tarea que recibe. Los valores son inventados.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { main } from "../electron/cli/pa/cli.ts";
import type { Env, Io } from "../electron/cli/pa/entorno.ts";
import { lanzarProyecto } from "../electron/cli/pa/orquesta.ts";
import { deps as depsReales } from "../electron/cli/pa.ts";
import type { Reparto } from "../electron/cli/pa/programas.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";
import { CHATGPT, codexFalso } from "./codex-falso-login.ts";
import { testPosix } from "./plataforma.ts";

const repartoFalso = (): Reparto => ({
  ruta: "/falso/reparto",
  ejecutable: () => true,
  enfriado: async () => null,
  elegir: async () => ({ rc: 1, salida: "" }),
  tabla: async () => "",
  cuentaPara: async () => "",
  plan: () => 0,
});

function sandbox() {
  const raiz = realpathSync(carpetaTemporal("cli-pa-aviso-claves-"));
  const home = path.join(raiz, "home");
  const proyecto = path.join(raiz, "demo");
  const estado = path.join(raiz, "estado");
  mkdirSync(path.join(home, ".config", "proyectos"), { recursive: true });
  mkdirSync(proyecto, { recursive: true });
  const git = (...a: string[]) => spawnSync("git", ["-C", proyecto, "-c", "user.email=a@b", "-c", "user.name=x", ...a], { encoding: "utf8" });
  git("init", "-q", "-b", "main");
  writeFileSync(path.join(proyecto, "a.ts"), "export const a = 1;\n");
  git("add", "a.ts");
  git("commit", "-qm", "base");
  const reg = path.join(home, ".config", "proyectos", "registry.json");
  writeFileSync(reg, JSON.stringify({ projects: [{ name: "demo", path: proyecto }] }));
  const env: Env = {};
  for (const [k, v] of Object.entries(process.env)) if (!/^(PA_|TRAMA_|REPARTO_|CLAUDE|GUION_|HILOS_)/.test(k)) env[k] = v;
  Object.assign(env, {
    HOME: home, USER: "gonza", XDG_CONFIG_HOME: path.join(home, ".config"), PA_STATE: estado, PA_PROJ: path.join(home, ".claude", "projects"),
    PROYECTOS_REGISTRY: reg, TRAMA_MODELOS: path.join(home, "no-hay.json"), PA_JEFE: "", PA_JEFE_ID: "", PA_RAM_MIN_MB: "0",
    HILOS_CODEX: codexFalso(raiz, CHATGPT).bin, GIT_AUTHOR_NAME: "x", GIT_AUTHOR_EMAIL: "a@b", GIT_COMMITTER_NAME: "x", GIT_COMMITTER_EMAIL: "a@b",
  });
  /** Lo que pidió el jefe (ya armado por `--seguir-con`) y lo que le llega al worker. */
  const pedidas: string[] = [];
  const tareas: string[] = [];
  /** Una corrida de Codex: `trabajo` es lo que el worker deja en su carpeta. */
  const correr = async (id: string, args: string[], trabajo: (wt: string) => void = () => {}) => {
    let err = "";
    const io: Io = { out: () => {}, err: (t) => void (err += t) };
    const lanzar = lanzarProyecto({
      ejecutar: async (lz) => {
        tareas.push(lz.c.tarea);
        trabajo(lz.c.rutaTrabajo);
        writeFileSync(lz.out, JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "RESULTADO: ok.\nSIGUE: nada", session_id: lz.c.sid }));
        return 0;
      },
    });
    const rc = await main(["demo", "--sin-jefe", "-m", "codex:gpt-6-sol-high", ...args], { ...env, PA_TS: id }, io, { ...depsReales, reparto: () => repartoFalso(), proyecto: { ...depsReales.proyecto, lanzar: (l, ...resto) => (pedidas.push(l.tarea), lanzar(l, ...resto)) } });
    assert.equal(rc, 0, err);
    return err;
  };
  return { pedidas, tareas, correr };
}

testPosix("al retomar, el mensaje al worker nombra lo que se apartó de su carpeta; si no se apartó nada, queda igual byte por byte", async () => {
  const s = sandbox();
  const primera = "20261101-130000-1";
  await s.correr(primera, ["Probá a.ts"], (wt) => {
    writeFileSync(path.join(wt, "hecho.txt"), "avance\n");
    spawnSync("git", ["-C", wt, "add", "hecho.txt"]);
    spawnSync("git", ["-C", wt, "-c", "user.email=a@b", "-c", "user.name=x", "commit", "-qm", "avance"]);
    writeFileSync(path.join(wt, ".env.test"), "CLAVE=inventada-del-worker\n");
  });
  const seguir = ["--seguir-con", "codex:gpt-6-sol-high", "--id"];
  const segunda = "20261101-130000-2";
  await s.correr(segunda, [...seguir, primera, "Seguí con el test."]);
  await s.correr("20261101-130000-3", [...seguir, segunda, "Seguí con el test."]);

  const [, pedida2, pedida3] = s.pedidas as [string, string, string];
  const [, conAviso, sinAviso] = s.tareas as [string, string, string];
  assert.equal(sinAviso, pedida3);
  assert.ok(conAviso.startsWith(pedida2), conAviso);
  // no afirma de qué corrida son: en esa carpeta pudo trabajar otra
  assert.equal(
    conAviso.slice(pedida2.length),
    "\n\nAVISO DEL ORQUESTADOR: antes de arrancarte, pa apartó estos archivos de claves que estaban en tu carpeta de trabajo: `.env.test`. No es un error tuyo: a tu modelo no se le dejan a la vista. Quedaron guardados, no los busques; si sin ellos no podés seguir, decilo en DECISION.",
  );
});
