// El ayudante que frena a medias sigue solo (electron/cli/pa/seguir-solo.ts). Primero la clasificación, con cuatro cierres reales de la
// noche del 29/12/2026 recortados; después el cierre entero, con un worker falso que commitea y un hijo de `--async` falso.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { avisoDeTexto, textoParaLider, type AvisoWorker } from "../electron/avisos-worker.ts";
import { cmdEsperar } from "../electron/cli/pa/async.ts";
import { main } from "../electron/cli/pa/cli.ts";
import { prologo, type Env, type Io } from "../electron/cli/pa/entorno.ts";
import type { OpcionesLanzar } from "../electron/cli/pa/lanzar.ts";
import { lanzarProyecto } from "../electron/cli/pa/orquesta.ts";
import { motoresDe } from "../electron/cli/pa/otros-motores.ts";
import type { Reparto } from "../electron/cli/pa/programas.ts";
import { clasificarCierre, sigueConcreto, sumarAnterior, vueltaDe } from "../electron/cli/pa/seguir-solo.ts";
import { motivoNoSeguro, type HiloSeguro } from "../electron/seguro.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";
import { CHATGPT, CLAVE, codexFalso } from "./codex-falso-login.ts";

const cierre = (resultado: string, sigue: string, o: { decision?: string; freno?: string; falta?: string } = {}) =>
  [
    `RESULTADO: ${resultado}`,
    "",
    "ARCHIVOS: a.ts",
    "",
    "VERIFICACION: los dos `tsc --noEmit` salieron sin errores.",
    "",
    `DECISION: ${o.decision ?? "nada"}`,
    "",
    `SIGUE: ${sigue}`,
    "",
    `FRENÓ: ${o.freno ?? "nada"}`,
    ...(o.falta ? [`FALTA: ${o.falta}`] : []),
  ].join("\n");

const DE_ESA_NOCHE: [string, string][] = [
  [
    "pagos",
    cierre(
      "Quedaron hechos y con test cinco de los ocho puntos: el 2, 3, 4, 7 y 8. Faltan el 1 (modelo que no es texto), el 5 (la ventana) y el 6 (chat que siguió en uno limpio), sin empezar: corté porque se me llenaba el contexto.\nsin comando verificable\n- **Punto 2:** el control de pago corre siempre.",
      "Puntos 1 y 6 en `conPagoConfirmado` (`app/electron/nucleo.ts`): rechazar con `main.modeloRaro` el `modelo` que no sea texto. Después el punto 5, en `app/src/datos/pago.ts`.",
      { freno: "el contexto se llenó leyendo archivos grandes antes de escribir el código." },
    ),
  ],
  [
    "gesto",
    cierre(
      "La parte 1, el gesto, está hecha y commiteada en la rama. Falta `dedo-real.gif`, y la parte 2 (los bocetos A, B y C) no la empecé, porque me quedé sin contexto.",
      "grabar `dedo-real.gif`, confirmar que los casos nuevos fallan con el código viejo, sumar tests de las funciones nuevas y hacer los bocetos A, B y C.",
      { freno: "leer muchos archivos grandes juntos al principio me gastó el contexto." },
    ),
  ],
  [
    "imágenes",
    cierre(
      "Quedó la mitad del trabajo, la del motor. Las fotos del chat ya llegan mucho más rápido al celular, pero los GIF siguen lentos. Frené porque se me acababa el contexto.",
      "falta la parte del celular: pedir primero lo que está en pantalla y de a pocas, y mostrar el primer cuadro del GIF. También faltan la viñeta en los dos CHANGELOG y repetir la medición.",
    ),
  ],
  [
    "portada",
    cierre(
      "Entregué `recorrido-en` (19,9 s, con todos sus formatos) y `hero-en` con la interfaz nueva. El encargo no está completo: faltan las otras seis piezas en inglés y las ocho en español, y corté acá porque me quedaba poco contexto. El guion ya está escrito.",
      "relanzar un worker en esta rama para sumar a `escenas.mjs` las escenas `equipo` y `logos`, grabar las ocho en español y copiar los `.gif` a `docs/portada/`.",
      { freno: "el freno de borrado rechazó dos comandos que tenían `rm` dentro de un archivo que estaba escribiendo." },
    ),
  ],
];
const MEDIAS = DE_ESA_NOCHE[0]![1];

for (const [nombre, texto] of DE_ESA_NOCHE)
  test(`sigue solo: ${nombre}`, () => assert.deepEqual(clasificarCierre({ texto, rc: 0 }), { causa: "contexto", sigue: true, porque: "" }));

test("sin turnos: sigue si el cierre dejó un SIGUE concreto; con «nada» estaba terminado", () => {
  assert.deepEqual(clasificarCierre({ texto: cierre("Hice el punto 1.", "hacer el punto 2 en b.ts"), rc: 0, sinTurnos: true }), { causa: "turnos", sigue: true, porque: "" });
  assert.equal(clasificarCierre({ texto: cierre("Hice todo.", "nada"), rc: 0, sinTurnos: true }).causa, "");
  assert.equal(clasificarCierre({ texto: cierre("Hice el punto 1 y se me acabó el tiempo.", "hacer el punto 2 en b.ts"), rc: 0 }).causa, "tiempo");
});

test("un trabajo completo no sigue, aunque hable del contexto", () => {
  for (const texto of [
    cierre("Hecho y verificado.", "nada"),
    cierre("Hecho y verificado.", "integrar la rama y desplegar"),
    cierre("El chat ahora avisa cuando queda poco contexto y cuando se queda sin turnos.", "sumar el mismo aviso en el celular"),
    cierre("Terminé los tres puntos. No me quedé sin contexto.", "conectar el botón nuevo en Ajustes"),
    cierre("Terminé los tres puntos.", "conectar el botón nuevo en Ajustes", { freno: "el contexto se llenó leyendo el código." }),
  ])
    assert.deepEqual([clasificarCierre({ texto, rc: 0 }).causa, clasificarCierre({ texto, rc: 0 }).sigue], ["", false], texto);
});

test("a medias, pero necesita a alguien o no hay con qué seguir: no sigue", () => {
  const medias = "Hice la mitad. Corté porque se me llenaba el contexto.";
  const porque = (texto: string, o = {}) => {
    const k = clasificarCierre({ texto, rc: 0, ...o });
    assert.equal(k.sigue, false, texto);
    return k.porque;
  };
  assert.equal(porque(cierre(medias, "hacer el punto 2 en b.ts", { falta: "la clave del servidor de pruebas" })), "le falta información");
  assert.equal(porque(cierre(medias, "hacer el punto 2 en b.ts", { decision: "Decidir si se borra la tabla vieja." })), "pide una decisión");
  assert.equal(porque(cierre(medias, "nada")), "no dejó anotado qué falta");
  assert.equal(porque(cierre("Hice la mitad. Corté porque el candado no me dejó escribir y me quedaba poco contexto.", "hacer el punto 2 en b.ts")), "chocó con un freno de seguridad");
  assert.equal(porque(MEDIAS, { matado: true }), "lo pararon a mano");
  assert.equal(porque(MEDIAS, { leer: true }), "es una lectura");
  assert.equal(porque(MEDIAS, { sinUso: true }), "se acabó el uso del modelo");
  assert.equal(porque(MEDIAS, { rojoDosVeces: true }), "su prueba dio rojo dos veces");
  assert.equal(porque(MEDIAS, { seguridad: true }), "chocó con un freno de seguridad");
  assert.equal(porque(MEDIAS, { rc: 78 }), "no terminó bien");
  assert.equal(sigueConcreto("que el líder integre la rama"), false);
});

test("la suma: la tercera parte cuenta las dos anteriores, sin los avisos de pa", () => {
  const dos = sumarAnterior(cierre("Hice el 2.", "hacer el 3 en c.ts"), cierre("Hice el 1.\nsin comando verificable", "hacer el 2"), "A");
  const tres = sumarAnterior(cierre("Hice el 3.", "nada"), dos, "B");
  assert.match(tres, /^RESULTADO: Hice el 3\.\nAntes, en A \(.*\): Hice el 1\.\nAntes, en B \(.*\): Hice el 2\.\n/);
  assert.doesNotMatch(tres, /sin comando verificable/);
});

test("la suma no se pierde si la que siguió falló y no dejó su bloque RESULTADO", () => {
  const anterior = cierre("Hice el 1.", "hacer el 2 en b.ts");
  for (const falla of ["API Error: 529 overloaded", ""]) {
    const s = sumarAnterior(falla, anterior, "A");
    assert.ok(s.startsWith(falla), s);
    assert.match(s, /Antes, en A \(frenó a medias y siguió solo\): Hice el 1\./);
  }
  // sin nada que sumar queda igual
  assert.equal(sumarAnterior("API Error", "", "A"), "API Error");
});

test("el aviso al líder: «quedó a medias», y si siguió solo una línea con el id nuevo; la que ya siguió no espera integración", () => {
  const a = { tipo: "fin", id: "A1", proyecto: "demo", tarea: "uno", modelo: "", jefe_id: "j", jefe: null, motivo: "", clave: "A1:fin", ts: 0, aMedias: true } as AvisoWorker;
  assert.match(textoParaLider(a), /quedó a medias\. Id: A1\./);
  assert.doesNotMatch(textoParaLider(a), /terminó/);
  const siguio = textoParaLider({ ...a, siguioCon: "B2" });
  assert.match(siguio, /quedó a medias y siguió solo con el id B2/);
  assert.equal(siguio.split("\n").length, 1);
  assert.deepEqual(avisoDeTexto(siguio)?.trabajos.map((x) => [x.id, x.falla]), [["A1", false]]);
  const h = { id: "A1", proyecto: "demo", estado: "listo", inicio: 1, rama: "r", commits: 1, decision_nada: true, rc: 0, continua: "B2" } as HiloSeguro;
  assert.equal(motivoNoSeguro(h, h, { tests: () => true, lider: () => "libre" as never, freno: () => null }), "siguió sola con B2");
});

// ---------------------------------------------------------------- el cierre entero

const reparto = (): Reparto => ({ ruta: "/falso/reparto", ejecutable: () => true, enfriado: async () => null, elegir: async () => ({ rc: 1, salida: "" }), tabla: async () => "", cuentaPara: async () => "", plan: () => 0 });

function maquina(conf?: object) {
  const raiz = realpathSync(carpetaTemporal("seguir-solo-"));
  const home = path.join(raiz, "home");
  const proyecto = path.join(raiz, "demo");
  mkdirSync(path.join(home, ".config", "proyectos"), { recursive: true });
  mkdirSync(proyecto);
  const git = (cwd: string, ...a: string[]) => {
    const r = spawnSync("git", ["-C", cwd, "-c", "user.email=a@b", "-c", "user.name=x", ...a], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
  };
  git(proyecto, "init", "-q", "-b", "main");
  writeFileSync(path.join(proyecto, "a.ts"), "export const a = 1;\n");
  git(proyecto, "add", "a.ts");
  git(proyecto, "commit", "-qm", "base");
  const reg = path.join(home, ".config", "proyectos", "registry.json");
  writeFileSync(reg, JSON.stringify({ projects: [{ name: "demo", path: proyecto }] }));
  const modelos = path.join(home, "modelos.json");
  if (conf) writeFileSync(modelos, JSON.stringify({ version: 1, ...conf }));
  const env: Env = {};
  for (const [k, v] of Object.entries(process.env)) if (!/^(PA_|TRAMA_|REPARTO_|CLAUDE|GUION_)/.test(k)) env[k] = v;
  const estado = path.join(raiz, "estado");
  Object.assign(env, { HOME: home, XDG_CONFIG_HOME: path.join(home, ".config"), PA_STATE: estado, PA_PROJ: path.join(home, ".claude", "projects"), PROYECTOS_REGISTRY: reg, TRAMA_MODELOS: modelos, PA_RAM_MIN_MB: "0" });
  const dir = path.join(estado, "demo");
  const claude = path.join(raiz, process.platform === "win32" ? "claude.cmd" : "claude");
  writeFileSync(claude, process.platform === "win32" ? "@echo 9.9.9\r\n" : "#!/bin/sh\necho 9.9.9\n", { mode: 0o755 });
  // El hijo de --async: anota con qué lo llamaron y hace cola, como el de verdad mientras el puesto sigue tomado.
  const hijo = `const fs=require("fs"),p=require("path");const d=${JSON.stringify(dir)},t=process.env.PA_TS;
    fs.writeFileSync(p.join(d,t+".visto"),JSON.stringify({argv:process.argv.slice(1),jefe:process.env.PA_JEFE_ID,tarea:fs.readFileSync(process.env.PA_TAREA_ARCHIVO,"utf8"),pedidos:fs.readFileSync(process.env.PA_PEDIDOS_ARCHIVO||p.join(d,t+".pedidos-async"),"utf8")}));
    fs.writeFileSync(p.join(d,t+".cola"),"esperando el puesto 1");
    // espera-justificada: es la vida del hijo de mentira, que tiene que seguir vivo mientras pa mira su cola; el test no la espera.
    setTimeout(()=>{},300);`;
  const correr = async (ts: string, args: string[], texto: string, commitea = true, modelo = "claude-sonnet-5-5") => {
    const c = { o: "", e: "" };
    const io: Io = { out: (s) => void (c.o += s), err: (s) => void (c.e += s) };
    const ejecutar: NonNullable<OpcionesLanzar["ejecutar"]> = async (lz) => {
      if (commitea) {
        writeFileSync(path.join(lz.c.rutaTrabajo, `${ts}.ts`), "export {};\n");
        git(lz.c.rutaTrabajo, "add", `${ts}.ts`);
        git(lz.c.rutaTrabajo, "commit", "-qm", ts);
      }
      writeFileSync(lz.out, JSON.stringify({ type: "result", is_error: false, result: texto, session_id: lz.c.sid, num_turns: 3 }));
      return 0;
    };
    const rc = await main(["demo", "--tipo", "codigo-acotado", "-m", modelo, ...args], { ...env, PA_TS: ts, PA_JEFE: "lider", PA_JEFE_ID: "11111111-2222-4333-8444-555555555555" }, io, {
      reparto,
      motores: motoresDe,
      claudeConSesion: () => true,
      esEjecutable: () => true,
      proyecto: { lanzar: lanzarProyecto({ claude, ejecutar, comandoAsync: [process.execPath, "-e", hijo, "--"], pausaAsyncMs: 20 }) },
    });
    return { rc, ...c };
  };
  const hilo = (id: string, campo: string) => new RegExp(`^${campo}=(.*)$`, "m").exec(readFileSync(path.join(dir, `${id}.hilo`), "utf8"))?.[1] ?? "";
  const vistos = () => readdirSync(dir).filter((n) => n.endsWith(".visto"));
  return { raiz, env, dir, correr, hilo, vistos };
}

const T = (n: number) => `20261229-10000${n}-1`;

test("el cierre lanza la que sigue con lo mismo, sin contar el agregado como pedido, y al líder le llega una línea", async () => {
  const m = maquina();
  const r = await m.correr(T(1), ["--max-turns", "40", "Objetivo: los ocho puntos"], MEDIAS);
  assert.equal(r.rc, 0, r.e);
  const id = m.hilo(T(1), "continua");
  assert.ok(id, r.e);
  assert.equal(m.hilo(T(1), "continua_vuelta"), "1");
  assert.equal(m.hilo(T(1), "a_medias"), "contexto");
  assert.equal(vueltaDe(m.dir, T(1), id), 1);
  assert.equal(vueltaDe(m.dir, T(1), "otra"), 0, "un --seguir-con a mano empieza de cero");
  const v = JSON.parse(readFileSync(path.join(m.dir, `${id}.visto`), "utf8")) as { argv: string[]; jefe: string; tarea: string; pedidos: string };
  const dado = (o: string) => v.argv[v.argv.indexOf(o) + 1];
  assert.deepEqual([dado("--retoma-de"), dado("--tipo"), dado("-m"), dado("--max-turns")], [T(1), "codigo-acotado", "claude-sonnet-5-5", "40"]);
  assert.equal(v.jefe, "11111111-2222-4333-8444-555555555555");
  assert.match(v.tarea, /los ocho puntos/);
  assert.match(v.tarea, /Lo que dejó anotado que falta: Puntos 1 y 6/);
  assert.doesNotMatch(v.pedidos, /frenó a medias/);
  assert.match(r.o, new RegExp(`quedó a medias y siguió solo con el id ${id}`));
  assert.doesNotMatch(r.o, /RESULTADO:/, "el resultado llega una sola vez, con la que sigue");

  // la que sigue: segunda vuelta, y al terminar la suma
  writeFileSync(path.join(m.dir, `${T(1)}.hilo`), readFileSync(path.join(m.dir, `${T(1)}.hilo`), "utf8").replace(`continua=${id}`, `continua=${T(2)}`));
  const dos = await m.correr(T(2), ["--retoma-de", T(1), "sigo"], cierre("Hice el punto 1. Corté porque se me llenaba el contexto.", "hacer el punto 5 en la ventana"));
  assert.equal(m.hilo(T(2), "continua_vuelta"), "2", dos.e);
  const de2 = m.hilo(T(2), "continua");
  writeFileSync(path.join(m.dir, `${T(2)}.hilo`), readFileSync(path.join(m.dir, `${T(2)}.hilo`), "utf8").replace(`continua=${de2}`, `continua=${T(3)}`));
  const antes = m.vistos().length;
  const tres = await m.correr(T(3), ["--retoma-de", T(2), "sigo"], cierre("Hice el punto 5. Corté porque se me llenaba el contexto.", "repetir la medición en el celular"));
  assert.equal(m.vistos().length, antes, "dos por pedido: no hay tercera");
  assert.match(tres.e, /ya siguió 2 veces/);
  assert.match(tres.o, /Hice el punto 5[\s\S]*Antes, en 20261229-100001-1[\s\S]*cinco de los ocho[\s\S]*Antes, en 20261229-100002-1[\s\S]*Hice el punto 1/);
  assert.match(tres.o, /QUEDÓ A MEDIAS \(contexto\) y no siguió solo/);
});

test("sin commits, apagado en Ajustes o completo: no lanza otra", async () => {
  const [a, b, c] = [maquina(), maquina({ seguir_solo: false }), maquina()];
  const [ra, rb, rc] = await Promise.all([a.correr(T(1), ["Objetivo: x"], MEDIAS, false), b.correr(T(1), ["Objetivo: x"], MEDIAS), c.correr(T(1), ["Objetivo: x"], cierre("Hecho.", "nada"))]);
  assert.match(ra.e, /esta vuelta no agregó commits/);
  assert.match(rb.e, /está apagado en Ajustes/);
  for (const m of [a, b, c]) assert.deepEqual(m.vistos(), []);
  assert.match(rb.o, /QUEDÓ A MEDIAS/);
  assert.doesNotMatch(rc.o, /A MEDIAS/);
});

test("con Codex sigue sola sólo si entra con la suscripción: con clave de API, o sin saberlo, se paga aparte", async () => {
  const con = async (login: string) => {
    const m = maquina();
    // El sí para la primera vuelta no alcanza para otra.
    Object.assign(m.env, { HILOS_CODEX: codexFalso(m.raiz, login).bin, CODEX_HOME: path.join(m.raiz, "codex") });
    return { m, r: await m.correr(T(1), ["--ok-dueno", "Objetivo: los ocho puntos"], MEDIAS, true, "codex:gpt-6.2-sol-high") };
  };
  const [suscripcion, clave, desconocido] = await Promise.all([con(CHATGPT), con(CLAVE), con("process.exit(0);")]);
  assert.equal(suscripcion.r.rc, 0, suscripcion.r.e);
  assert.equal(suscripcion.m.vistos().length, 1, suscripcion.r.e);
  for (const { m, r } of [clave, desconocido]) {
    assert.equal(r.rc, 0, r.e);
    assert.match(r.e, /no sigue solo: su modelo se paga aparte/);
    assert.deepEqual(m.vistos(), []);
  }
});

test("`pa --esperar` de la que siguió sola entrega la línea y sale 0", async () => {
  const m = maquina();
  mkdirSync(m.dir, { recursive: true });
  const out = path.join(m.dir, `${T(1)}.json`);
  writeFileSync(out, JSON.stringify({ result: MEDIAS }));
  writeFileSync(path.join(m.dir, `${T(1)}.log`), "");
  writeFileSync(path.join(m.dir, `${T(1)}.hilo`), `continua=${T(2)}\n`);
  writeFileSync(path.join(m.dir, `${T(1)}.listo`), `salida=${out}\nrc=0\nsid=x\n`);
  const c = { o: "" };
  const pa = prologo([], m.env, { out: (s) => void (c.o += s), err: () => {} });
  assert.equal(await cmdEsperar(pa, ["demo", "--id", T(1)], { pausaMs: 10 }), 0);
  assert.match(c.o, new RegExp(`siguió solo con el id ${T(2)}`));
  assert.doesNotMatch(c.o, /RESULTADO:/);
  assert.ok(existsSync(path.join(m.dir, `${T(1)}.entregado`)));
});
