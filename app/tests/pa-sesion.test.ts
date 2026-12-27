// `pa --sesion`: la bitácora de la sesión del líder (electron/cli/pa/sesion.ts).
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { main } from "../electron/cli/pa/cli.ts";
import { prologo, type Env, type Io } from "../electron/cli/pa/entorno.ts";
import { anotarEn, armarAuto, cerrarEn, leerManual, parsearAnotar, recortar, refrescarDeCorrida, rutaSesion, sinTablero, TOPES } from "../electron/cli/pa/sesion.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const JEFE = "11111111-2222-3333-4444-555555555555";

function entorno(t: TestContext, extra: Env = {}) {
  const home = realpathSync(carpetaTemporal("pa-sesion-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const env: Env = { HOME: home, USERPROFILE: home, PA_STATE: path.join(home, "pa"), HILOS_STATE: path.join(home, "hilos"), PA_JEFE_ID: JEFE, PA_JEFE: "lider-x", TRAMA_DUENO: "Ana", ...extra };
  return { home, env };
}

async function pa(argv: string[], env: Env) {
  let out = "";
  let err = "";
  const io: Io = { out: (s) => void (out += s), err: (s) => void (err += s) };
  const rc = await main(argv, env, io);
  return { rc, out, err };
}

const ruta = (env: Env, id = JEFE) => path.join(env.HILOS_STATE!, "sesiones", `${id}.md`);
const seccion = (texto: string, titulo: string) => {
  const m = new RegExp(`^## ${titulo}[^\\n]*\\n([\\s\\S]*?)(?=^## |$(?![\\s\\S]))`, "m").exec(texto);
  return m ? m[1]!.trim() : null;
};

test("anotar crea el archivo con las secciones y la hora, sin leerlo antes", async (t) => {
  const { env } = entorno(t);
  const r = await pa(["--sesion", "anotar", "--objetivo", "Arreglar el lag", "--pedido", "que no se pierda nada", "--hecho", "lancé el worker", "--pendiente", "probar en la laptop", "--tablero", "2962", "--pendiente", "avisar a Gonza", "--no-perder", "no tocar main"], env);
  assert.equal(r.rc, 0, r.err);
  assert.match(r.out, /anotado \(k1, p1, p2\)/);
  const md = readFileSync(ruta(env), "utf8");
  assert.match(md, /^# Sesión de lider-x · 1111/);
  assert.match(seccion(md, "Objetivo")!, /^- \d\d-\d\d \d\d:\d\d · Arreglar el lag$/);
  assert.match(seccion(md, "Pedidos de Ana")!, /^- \[ \] k1 · \d\d-\d\d \d\d:\d\d · que no se pierda nada$/);
  assert.match(seccion(md, "Hecho")!, /· lancé el worker$/);
  assert.match(seccion(md, "Pendiente")!, /- \[ \] p1 · .* · probar en la laptop \(#2962\)\n- \[ \] p2 · .* · avisar a Gonza\n_Sin número del tablero: p2\./);
  assert.equal(seccion(md, "No perder"), "- no tocar main");
  assert.equal(seccion(md, "En curso"), "_(nada)_");
  // Pendiente y No perder van arriba de Pedidos, Integrado y Hecho para que un recorte no se las lleve primero.
  assert.ok(md.indexOf("## Pendiente") < md.indexOf("## Pedidos"), md);
  assert.ok(md.indexOf("## No perder") < md.indexOf("## Integrado"), md);
  assert.ok(md.indexOf("## No perder") < md.indexOf("## Hecho"), md);
});

test("lo anotado se acumula, cerrar marca el pendiente y no renumera", async (t) => {
  const { env } = entorno(t);
  await pa(["--sesion", "anotar", "--pendiente", "uno"], env);
  await pa(["--sesion", "anotar", "--pendiente", "dos", "--hecho", "algo"], env);
  const c = await pa(["--sesion", "cerrar", "p1"], env);
  assert.equal(c.rc, 0, c.err);
  assert.match(c.out, /p1 hecho/);
  assert.equal((await pa(["--sesion", "cerrar", "1"], env)).out, "pa: p1 ya estaba hecho.\n");
  const falta = await pa(["--sesion", "cerrar", "p9"], env);
  assert.equal(falta.rc, 1);
  assert.match(falta.err, /no hay un pendiente p9/);
  await pa(["--sesion", "anotar", "--pendiente", "tres"], env);
  const md = readFileSync(ruta(env), "utf8");
  assert.match(md, /- \[x\] p1 · .* · uno · hecho /);
  assert.match(md, /- \[ \] p2 · .* · dos/);
  assert.match(md, /- \[ \] p3 · .* · tres/);
  assert.match(md, /Pendiente \(2 abiertos\)/);
  // los abiertos sin número del tablero se ofrecen (y esa línea no se vuelve «pendiente» al releer)
  assert.match(md, /_Sin número del tablero: p2, p3\. /);
  await pa(["--sesion", "anotar", "--hecho", "otro"], env);
  assert.equal((readFileSync(ruta(env), "utf8").match(/Sin número del tablero/g) ?? []).length, 1);
});

test("errores de uso: sin sesión, sin texto y --tablero suelto", async (t) => {
  const { env } = entorno(t, { PA_JEFE_ID: "", PA_JEFE: "" });
  const sin = await pa(["--sesion", "anotar", "--hecho", "x"], { ...env, HOME: path.join(env.HOME!, "vacio") });
  assert.equal(sin.rc, 2);
  assert.match(sin.err, /no encuentro la sesión/);
  const forzada = await pa(["--sesion", "anotar", "--id", "abc", "--hecho", "x"], env);
  assert.equal(forzada.rc, 0, forzada.err);
  assert.ok(existsSync(ruta(env, "abc")));
  const ok = { ...env, PA_JEFE_ID: JEFE };
  assert.equal((await pa(["--sesion", "anotar", "--hecho"], ok)).rc, 2);
  assert.equal((await pa(["--sesion", "anotar"], ok)).rc, 2);
  assert.equal((await pa(["--sesion", "anotar", "--tablero", "5"], ok)).rc, 2);
  assert.equal((await pa(["--sesion", "anotar", "--pendiente", "a", "--tablero", "x"], ok)).rc, 2);
  assert.equal((await pa(["--sesion", "rarito"], ok)).rc, 2);
  assert.equal((await pa(["--sesion", "ruta"], ok)).out.trim(), ruta(env));
});

test("las secciones manuales se recortan a las últimas N y los pendientes abiertos no se pierden", () => {
  const m = leerManual("");
  const a = { hecho: Array.from({ length: TOPES.hecho + 10 }, (_, i) => `h${i}`), pendiente: Array.from({ length: 30 }, (_, i) => ({ texto: `p${i}` })) };
  anotarEn(m, a);
  for (let n = 1; n <= 12; n++) cerrarEn(m, n);
  const r = recortar(m);
  assert.equal(r.hecho.length, TOPES.hecho);
  assert.match(r.hecho[0]!, /h10$/);
  assert.equal(r.pendiente.filter((l) => l.startsWith("- [ ]")).length, 18);
  assert.equal(r.pendiente.filter((l) => l.startsWith("- [x]")).length, TOPES.cerrados);
  assert.match(r.pendiente.find((l) => l.startsWith("- [x]"))!, /p8 /);
  assert.deepEqual(sinTablero(r).length, 18);
});

test("una línea larga o con saltos queda en una línea acotada", () => {
  const m = leerManual("");
  anotarEn(m, { noPerder: [`a\nb\n${"x".repeat(900)}`] });
  assert.equal(m.noPerder.length, 1);
  assert.ok(!m.noPerder[0]!.includes("\n"));
  assert.ok(m.noPerder[0]!.length <= 405);
});

test("parsearAnotar rechaza lo desconocido", () => {
  assert.deepEqual(parsearAnotar(["--cosa", "x"]), { error: "no entiendo «--cosa»" });
  assert.ok("a" in parsearAnotar(["--hecho", "x", "--hecho", "y"]));
});

// ---------------------------------------------------------------- lo automático

function corrida(state: string, slug: string, id: string, o: { jefe?: string; tarea?: string; rama?: string; listo?: boolean; entregado?: boolean; integrada?: boolean }) {
  const dir = path.join(state, slug);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, `${id}.hilo`), `tarea=${o.tarea ?? "una tarea"}\njefe_id=${o.jefe ?? JEFE}\n`);
  writeFileSync(path.join(dir, `${id}.corrida`), `ruta_trabajo=/no/existe\nrama=${o.rama ?? ""}\njefe_id=${o.jefe ?? JEFE}\n`);
  if (o.listo) writeFileSync(path.join(dir, `${id}.listo`), "rc=0\n");
  if (o.entregado) writeFileSync(path.join(dir, `${id}.entregado`), "rc=0\n");
  if (o.integrada) {
    const f = path.join(state, "integradas.tsv");
    if (!existsSync(f)) writeFileSync(f, "fecha\tid\tproyecto\trama\trama_ppal\thead_antes\thead_despues\tcommits\tauto\taccion\n");
    writeFileSync(f, `${readFileSync(f, "utf8")}2026-12-13T10:00:00-03:00\t${id}\t${slug}\t${o.rama}\tmain\ta\tb\t2\t0\tintegrada\n`);
  }
}

const hoyId = (n: number) => {
  const d = new Date();
  const p = (x: number) => String(x).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(n)}-${1000 + n}`;
};

test("lo automático reparte las corridas de ese líder y deja afuera las de otro", async (t) => {
  const { env, home } = entorno(t);
  const state = env.PA_STATE!;
  corrida(state, "alfa", hoyId(1), { tarea: "Cobrar esto   segunda línea", rama: "pa/alfa/1", listo: true });
  corrida(state, "alfa", hoyId(2), { tarea: "Falta integrar", rama: "pa/alfa/2", entregado: true });
  corrida(state, "alfa", hoyId(3), { tarea: "Ya integrada", rama: "pa/alfa/3", entregado: true, integrada: true });
  corrida(state, "alfa", hoyId(4), { tarea: "Sin cambios", rama: "pa/alfa/4", entregado: true });
  corrida(state, "alfa", hoyId(5), { tarea: "De otro líder", jefe: "otro", rama: "pa/alfa/5", listo: true });
  corrida(state, "alfa", "20200101-000000-9", { tarea: "Vieja", rama: "pa/alfa/v", listo: true });
  const llamadas: string[] = [];
  const commits = async (_r: string, rama: string) => (llamadas.push(rama), rama.endsWith("/2") ? 3 : 0);
  const salida: string[] = [];
  const p = prologo([], env, { out: () => {}, err: (s) => void salida.push(s) });
  assert.equal(p.home, home);
  const a = await armarAuto(p, JEFE, { commits });
  assert.deepEqual(a.curso, []);
  assert.equal(a.espera.length, 2);
  assert.match(a.espera[0]!, /alfa · .* · Cobrar esto segunda línea · terminó: cobrala con `pa --esperar alfa --id /);
  assert.match(a.espera[1]!, /Falta integrar · 3 commit\(s\) sin integrar: `pa alfa --integrar /);
  assert.equal(a.integrado.length, 1);
  assert.match(a.integrado[0]!, /Ya integrada · integrada 12-13 /);
  assert.ok(!llamadas.includes("pa/alfa/5") && !llamadas.includes("pa/alfa/v"));
});

test("pa --sesion ver arma el archivo con lo automático y refrescarDeCorrida lo actualiza", async (t) => {
  const { env } = entorno(t);
  const state = env.PA_STATE!;
  corrida(state, "alfa", hoyId(1), { tarea: "Cobrar esto", rama: "", listo: true });
  const ver = await pa(["--sesion"], env);
  assert.equal(ver.rc, 0, ver.err);
  assert.match(seccion(ver.out, "Espera integración")!, /Cobrar esto/);
  assert.ok(ver.out.endsWith(`(${ruta(env)})\n`));
  // una corrida nueva se integra: el refresco la pasa a «Integrado» sin que el líder haga nada
  const id = hoyId(2);
  corrida(state, "alfa", id, { tarea: "Entrada sola", rama: "pa/alfa/9", entregado: true, integrada: true });
  const p = prologo([], env, { out: () => {}, err: () => {} });
  await refrescarDeCorrida(p, path.join(state, "alfa"), id);
  assert.match(seccion(readFileSync(ruta(env), "utf8"), "Integrado")!, /Entrada sola/);
});

test("refrescarDeCorrida sin jefe no crea nada", async (t) => {
  const { env } = entorno(t, { PA_JEFE_ID: "" });
  const state = env.PA_STATE!;
  corrida(state, "alfa", hoyId(1), { jefe: "", tarea: "Suelta", rama: "x", listo: true });
  const p = prologo([], env, { out: () => {}, err: () => {} });
  await refrescarDeCorrida(p, path.join(state, "alfa"), hoyId(1));
  assert.ok(!existsSync(path.join(env.HILOS_STATE!, "sesiones")));
});

test("el archivo del líder es 0600 y la ruta sale del estado de la app", async (t) => {
  const { env } = entorno(t);
  await pa(["--sesion", "anotar", "--hecho", "x"], env);
  const p = prologo([], env, { out: () => {}, err: () => {} });
  assert.equal(rutaSesion(p, JEFE), ruta(env));
  const modo = (await import("node:fs")).statSync(ruta(env)).mode & 0o777;
  assert.equal(process.platform === "win32" ? 0o600 : modo, 0o600);
});

test("una corrida viva va a «En curso» con cuánto lleva", async (t) => {
  const { env } = entorno(t);
  const state = env.PA_STATE!;
  const id = hoyId(1);
  corrida(state, "alfa", id, { tarea: "Andando", rama: "pa/alfa/1" });
  const inicio = Math.floor(Date.now() / 1000) - 125;
  writeFileSync(path.join(state, "alfa.running"), `pid=${process.pid}\npa_pid=${process.pid}\ninicio=${inicio}\nproyecto=alfa\nid=${id}\njefe_id=${JEFE}\n`);
  const p = prologo([], env, { out: () => {}, err: () => {} });
  const a = await armarAuto(p, JEFE, { commits: async () => 0 });
  assert.equal(a.curso.length, 1, JSON.stringify(a));
  assert.match(a.curso[0]!, /Andando · hace 2m/);
  assert.deepEqual(a.espera, []);
});

// Los pedidos de la persona: número propio, abierto o cumplido, y aviso si queda alguno sin comparar.
const bitacoraVieja = (env: Env, pedidos: string[]) => {
  mkdirSync(path.dirname(ruta(env)), { recursive: true });
  writeFileSync(ruta(env), ["# Sesión de lider-x", "", "## Pendiente (1 abiertos)", "- [ ] p1 · 12-23 10:00 · probar", "", "## Pedidos de Ana", ...pedidos, "", "## Hecho", "- 12-23 10:00 · algo", ""].join("\n"));
};

test("cada pedido anotado tiene número propio y nace abierto", async (t) => {
  const { env } = entorno(t);
  const r = await pa(["--sesion", "anotar", "--pedido", "arreglar el lag", "--pedido", "no tocar el tema"], env);
  assert.equal(r.out, "pa: anotado (k1, k2).\n");
  await pa(["--sesion", "anotar", "--pedido", "otra cosa"], env);
  const s = seccion(readFileSync(ruta(env), "utf8"), "Pedidos de Ana")!.split("\n");
  assert.deepEqual(s.map((l) => l.replace(/\d\d-\d\d \d\d:\d\d/, "H")), ["- [ ] k1 · H · arreglar el lag", "- [ ] k2 · H · no tocar el tema", "- [ ] k3 · H · otra cosa"]);
});

test("cerrar un pedido sin --prueba se niega y dice qué falta; con prueba lo cumple", async (t) => {
  const { env } = entorno(t);
  await pa(["--sesion", "anotar", "--pedido", "arreglar el lag", "--pedido", "otra cosa"], env);
  for (const extra of [[], ["--prueba"], ["--prueba", "  "]]) {
    const no = await pa(["--sesion", "cerrar", "k2", ...extra], env);
    assert.equal(no.rc, 2);
    assert.match(no.err, /falta --prueba "<cómo se comprobó>"/);
    assert.match(readFileSync(ruta(env), "utf8"), /- \[ \] k2 · /);
  }
  const dos = await pa(["--sesion", "cerrar", "k1", "k2", "--prueba", "miré"], env);
  assert.equal(dos.rc, 2);
  assert.match(dos.err, /de a un pedido/);
  const si = await pa(["--sesion", "cerrar", "k2", "--prueba", "medí antes y después: 80 ms → 20 ms"], env);
  assert.deepEqual([si.rc, si.out], [0, "pa: k2 cumplido.\n"]);
  const s = seccion(readFileSync(ruta(env), "utf8"), "Pedidos de Ana")!;
  assert.match(s, /- \[ \] k1 · /);
  assert.match(s, /- \[x\] k2 · .* · otra cosa · cumplido \d\d-\d\d \d\d:\d\d · prueba: medí antes y después: 80 ms → 20 ms/);
  assert.equal((await pa(["--sesion", "cerrar", "k2", "--prueba", "x"], env)).out, "pa: k2 ya estaba cumplido.\n");
  const falta = await pa(["--sesion", "cerrar", "k9", "--prueba", "x"], env);
  assert.equal(falta.rc, 1);
  assert.match(falta.err, /no hay un pedido k9/);
});

test("al cerrar el último pendiente nombra los pedidos abiertos, uno por línea, sin bloquear", async (t) => {
  const { env } = entorno(t);
  await pa(["--sesion", "anotar", "--pedido", "arreglar el lag", "--pedido", "no tocar el tema", "--pendiente", "a", "--pendiente", "b"], env);
  assert.doesNotMatch((await pa(["--sesion", "cerrar", "p1"], env)).out, /k1/);
  const r = await pa(["--sesion", "cerrar", "p2"], env);
  assert.equal(r.rc, 0);
  assert.match(r.out, /^pa: p2 hecho\.\npa: quedan pedidos de Ana sin cumplir[^\n]*\n  k1 · arreglar el lag\n  k2 · no tocar el tema\n$/);
  await pa(["--sesion", "cerrar", "k1", "--prueba", "ok"], env);
  await pa(["--sesion", "cerrar", "k2", "--prueba", "ok"], env);
  await pa(["--sesion", "anotar", "--pendiente", "c"], env);
  assert.equal((await pa(["--sesion", "cerrar", "p3"], env)).out, "pa: p3 hecho.\n");
});

test("una bitácora vieja: los pedidos se leen como abiertos, no se pierde ninguno y lo demás queda igual", async (t) => {
  const { env } = entorno(t);
  const viejos = Array.from({ length: TOPES.pedidos + 5 }, (_, i) => `- 12-23 01:${String(i).padStart(2, "0")} · 23/12: pedido «${i}»`);
  bitacoraVieja(env, viejos);
  assert.equal((await pa(["--sesion"], env)).rc, 0);
  const texto = readFileSync(ruta(env), "utf8");
  assert.deepEqual(seccion(texto, "Pedidos de Ana")!.split("\n"), viejos.map((l, i) => l.replace("- ", `- [ ] k${i + 1} · `)));
  assert.equal(seccion(texto, "Hecho"), "- 12-23 10:00 · algo");
  assert.match(seccion(texto, "Pendiente")!, /^- \[ \] p1 · 12-23 10:00 · probar/);
  // Releer no renumera.
  await pa(["--sesion"], env);
  assert.equal(seccion(readFileSync(ruta(env), "utf8"), "Pedidos de Ana"), seccion(texto, "Pedidos de Ana"));
  // Una línea sin número sumada por un `pa` anterior toma el siguiente.
  const mezcla = leerManual("## Pedidos de Ana\n- 12-24 09:00 · suelto\n- [x] k4 · 12-24 08:00 · con número");
  assert.deepEqual(mezcla.pedidos, ["- [ ] k5 · 12-24 09:00 · suelto", "- [x] k4 · 12-24 08:00 · con número"]);
});

test("recortar nunca saca un pedido abierto; de los cumplidos quedan los últimos", () => {
  const m = leerManual("");
  anotarEn(m, { pedido: Array.from({ length: TOPES.pedidos + 10 }, (_, i) => `x${i}`) });
  assert.equal(recortar(m).pedidos.length, TOPES.pedidos + 10);
  m.pedidos = m.pedidos.map((l) => l.replace("- [ ]", "- [x]"));
  anotarEn(m, { pedido: ["nuevo"] });
  const r = recortar(m).pedidos;
  assert.equal(r.length, TOPES.pedidos + 1);
  assert.match(r.at(-1)!, new RegExp(`k${TOPES.pedidos + 11} · .* · nuevo$`));
});
