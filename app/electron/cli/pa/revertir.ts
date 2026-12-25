// `pa --revertir <id>` (cmd_revertir de motor/bin/pa): deshace una integración en el tree principal con `git revert` de
// head_antes..head_despues (commits nuevos arriba; nunca reescribe historia ni fuerza nada). Mismo candado que --integrar (git + el del
// tree principal). Se niega si lo sucio del tree principal se cruza con lo que hay que revertir (89), si el revert choca con algo que
// entró después (90: lo aborta y deja todo como estaba) o si la integración no trajo commits (91).
import path from "node:path";
import type { Lock } from "../base/lock.ts";
import type { Pa } from "./entorno.ts";
import { anotarIntegrada, filaIntegrada, usarId } from "./ramas.ts";
import { aMedias, conIdentidad, dijoGit, g, gOk, gs, lockDePuesto, porqueNoMover, rutasPorCommit, sinGuardarQueChoca, tomarGit, tomarLock } from "./ramas-base.ts";

const soltar = async (...ls: (Lock | null)[]) => {
  for (const l of ls) await l?.liberar();
};

export async function cmdRevertir(pa: Pa, t = ""): Promise<number> {
  const { io } = pa;
  if (!t) {
    io.err("uso: pa --revertir <id-de-corrida>\n");
    return 2;
  }
  const x = usarId(pa, t);
  const f = filaIntegrada(pa, t);
  if (!f) {
    io.err(`pa: '${t}' no está en ${path.join(pa.state, "integradas.tsv")}: nunca se integró (o fue antes de que existiera el registro).\n`);
    return 1;
  }
  const [, , , r = "", ramaPpal = "", antes = "", despues = "", n = "", , acc = ""] = f;
  if (acc === "revertida") {
    io.err(`pa: ${t} ya se revirtió.\n`);
    return 1;
  }
  if (acc === "descartada") {
    io.err(`pa: ${t} se descartó: nunca entró a main.\n`);
    return 1;
  }
  if (n === "0" || antes === despues) {
    io.err(
      `pa: la integración de ${t} no trajo commits (${r} ya estaba entera en ${ramaPpal}: la mergeó alguien a mano). No hay rango que revertir; buscá esos commits con git log.\n`,
    );
    return 91;
  }
  const lg = await tomarGit(x, 60_000);
  if (!lg) {
    io.err(`pa: el candado de git de '${x.slug}' sigue ocupado después de 60s. Reintentá.\n`);
    return 75;
  }
  const l7 = await tomarLock(x, lockDePuesto(x, "aca"));
  if (!l7) {
    await soltar(lg);
    io.err(`pa: hay un worker --aca corriendo en el tree principal de '${x.slug}'; revertir le movería los archivos abajo. Esperalo.\n`);
    return 75;
  }
  try {
    // Lo que la persona tenga a medias se mira ANTES: el `--abort` de abajo no distingue su revert del nuestro.
    const noMover = await porqueNoMover(x);
    if (noMover) {
      await soltar(l7, lg);
      io.err(`pa: NO revierto: ${noMover}`);
      return 1;
    }
    if (!(await gOk(x, x.ruta, ["merge-base", "--is-ancestor", despues, "HEAD"]))) {
      await soltar(l7, lg);
      io.err(`pa: el HEAD del tree principal de '${x.slug}' no contiene la integración de ${t} (${despues.slice(0, 7)}): ¿otra rama checkouteada? No toqué nada.\n`);
      return 1;
    }
    const choque = await sinGuardarQueChoca(x, antes, despues, { commitPorCommit: true });
    if (!choque) {
      await soltar(l7, lg);
      io.err(`pa: NO revierto: git no pudo decir qué hay sin commitear en la carpeta de '${x.slug}'. No toqué nada.\n`);
      return 1;
    }
    if (choque.chocan.length) {
      await soltar(l7, lg);
      io.err(`pa: NO revierto: el tree principal de '${x.slug}' tiene sin commitear archivos que el revert de ${t} toca:\n`);
      io.err(choque.chocan.map((c) => `    ${c}\n`).join(""));
      io.err("    Commitealos, movelos o tiralos, y volvé a correr --revertir. No fuerzo nada.\n");
      return 89;
    }
    // Con algo sumado (`git add`), aunque no se cruce, git se niega a revertir pero deja el revert empezado, y cancelarlo borra lo sumado.
    const sumados = async () => (await gs(x, x.ruta, ["diff", "--cached", "--name-only", "--no-renames", "-z"])).split("\0").filter(Boolean);
    if (!(await gOk(x, x.ruta, ["diff", "--cached", "--quiet"]))) {
      await soltar(l7, lg);
      io.err(`pa: NO revierto: en la carpeta de '${x.slug}' hay archivos sumados con git add y sin commitear:\n`);
      io.err((await sumados()).map((c) => `    ${c}\n`).join(""));
      io.err(`    Commitealos, o dejá de tenerlos sumados sin perder los cambios (git -C '${x.ruta}' restore --staged .), y volvé a correr --revertir. No toqué nada.\n`);
      return 89;
    }
    const cabeza = await gs(x, x.ruta, ["rev-parse", "HEAD"]);
    const rv = await g(x, x.ruta, ["-c", "rerere.autoupdate=false", "revert", "--no-edit", `${antes}..${despues}`], await conIdentidad(x, x.ruta));
    if (rv.codigo !== 0) {
      const empezado = (await aMedias(x, x.ruta)) === "revert";
      const chocan = await gs(x, x.ruta, ["diff", "--name-only", "--diff-filter=U"]);
      // `--abort` descarta todo lo sumado: sólo si git llegó a aplicar algo nuestro (con algo ajeno sumado se niega entero). Si no, alcanza con olvidarlo.
      const tocados = new Set((await rutasPorCommit(x, x.ruta, antes, despues)) ?? []);
      const hay = await sumados();
      const aplicado = !!chocan || (await gs(x, x.ruta, ["rev-parse", "HEAD"])) !== cabeza || hay.some((s) => tocados.has(s));
      if (empezado) await g(x, x.ruta, ["revert", aplicado ? "--abort" : "--quit"]);
      await soltar(l7, lg);
      if (empezado && !aplicado) {
        const quedo = hay.length ? ` No borré lo que está sumado con git add, por si es tuyo: ${hay.slice(0, 5).join(" ")}.` : "";
        io.err(`pa: NO revierto: git se negó a hacer el revert de ${t}. ${ramaPpal} quedó como estaba.${quedo}\n    git dijo: ${dijoGit(rv)}\n`);
        return 1;
      }
      if (empezado && !chocan) {
        io.err(`pa: NO revierto: git no pudo hacer el revert de ${t}, y no es un choque entre cambios. Lo aborté: ${ramaPpal} quedó como estaba.\n    git dijo: ${dijoGit(rv)}\n`);
        return 1;
      }
      if (empezado) {
        io.err(`pa: el revert de ${t} choca con algo que entró después a ${ramaPpal} (toca lo mismo). Lo aborté: ${ramaPpal} quedó como estaba.\n`);
        io.err(`    Que lo deshaga un worker que entienda los dos cambios: pa '${x.proyecto}' 'revertí a mano lo que metió ${r}'.\n`);
        return 90;
      }
      io.err(`pa: git revert falló sin empezar (no toqué nada): ${[...rv.errores.replace(/\n+$/, "")].slice(0, 300).join("")}\n`);
      return 1;
    }
    await soltar(l7, lg);
    const nuevo = await gs(x, x.ruta, ["rev-parse", "HEAD"]);
    const cuenta = await gs(x, x.ruta, ["rev-list", "--count", `${cabeza}..${nuevo}`]);
    await anotarIntegrada(pa, {
      id: t,
      proyecto: x.slug,
      rama: r,
      ramaPpal: await gs(x, x.ruta, ["rev-parse", "--abbrev-ref", "HEAD"]),
      antes: cabeza,
      despues: nuevo,
      commits: /^[0-9]+$/.test(cuenta) ? cuenta : "0",
      accion: "revertida",
    });
    io.out(`pa: revertida ${t} en ${ramaPpal} de '${x.slug}' (${n} commit(s) deshechos con revert; la historia queda).\n`);
    return 0;
  } finally {
    await soltar(l7, lg);
  }
}
