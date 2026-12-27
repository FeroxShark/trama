// Qué dijo `pa --auditar` de un commit. La auditoría vale para el commit que miró: `--auditar` lo escribe en su tarea (`conCommit`), la
// tarea queda en el `.hilo` de esa corrida (en cola, en su `.jefe`) y de ahí se lee. El veredicto es la línea «VEREDICTO: …» de su
// RESULTADO; sin esa línea, o con dos distintas, es dudoso. Lo usan electron/autointegrar.ts y el aviso de `--integrar` (ramas.ts).
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { corridaEnCola, leerCampo } from "./corridas.ts";
import { leerEspera } from "./espera-cupo.ts";
import type { Plataforma } from "../../rutas.ts";

const PRIMERA = "(sólo lectura: no modificás nada).";
const MARCA = /^AUDITORÍA de la rama (\S+) \(sólo lectura: no modificás nada\)\.\s+Commit que se audita: ([0-9a-f]{40,64})\./;

/** La tarea de `prepararAuditar` (la misma del bash) más el commit que se mira y la línea de veredicto que después se lee. */
export function conCommit(tarea: string, sha: string): string {
  return (
    tarea.replace(PRIMERA, () => `${PRIMERA}\nCommit que se audita: ${sha}. Si la rama se movió, mirá ese commit y no la punta: usá ${sha} en lugar del nombre de la rama.`) +
    '\nRESULTADO empieza con una de estas tres líneas, sola y tal cual (la lee un programa): "VEREDICTO: sin problemas" (puede entrar como está: a lo sumo quedan BAJO), "VEREDICTO: hay que arreglar" o "VEREDICTO: no integrar".'
  );
}

export type Veredicto = "bien" | "mal" | "dudoso";

/** El veredicto de un RESULTADO; `null`: no dio ninguno. Un «sin problemas» con un CRITICO, ALTO o MEDIO en la lista es dudoso. */
export function veredictoDe(resultado: string): Veredicto | null {
  const dichos = [...resultado.matchAll(/VEREDICTO:[*_`"\s]*([^\n]*)/g)].map((m) => {
    const t = m[1]!.replace(/[*_`"]/g, "").trim();
    return /^sin problemas\s*(\.|$)/i.test(t) ? "bien" : /^(no integrar|hay que arreglar)\b/i.test(t) ? "mal" : "dudoso";
  });
  if (!dichos.length) return null;
  if (dichos.some((d) => d !== dichos[0])) return "dudoso";
  if (dichos[0] === "bien" && /^[\s\-*#>\d.)|]*(CR[IÍ]TICO|ALTO|MEDIO)\b/m.test(resultado)) return "dudoso";
  return dichos[0]!;
}

function resultadoDe(archivo: string): string {
  try {
    const j = JSON.parse(readFileSync(archivo, "utf8")) as { result?: unknown; is_error?: unknown } | null;
    return j && j.is_error !== true && typeof j.result === "string" ? j.result : "";
  } catch {
    return "";
  }
}

/** `buena`: puede entrar; `mala`: pide cambios; `dudosa`: terminó sin un veredicto claro; `en-curso`; `falta`: nadie miró ese commit. */
export type EstadoAuditoria = {
  estado: "buena" | "mala" | "dudosa" | "en-curso" | "falta";
  id: string | null;
  /** Dudosa porque ninguna corrida dejó un RESULTADO: la auditoría no salió. */
  sinResultado?: true;
};

/** `id` y las corridas que la continuaron (`origen=`), de la más vieja a la más nueva. */
export function conContinuaciones(dir: string, id: string): string[] {
  let ns: string[];
  try {
    ns = readdirSync(dir);
  } catch {
    return [id];
  }
  const hay = new Set(ns);
  const mias = new Set([id]);
  for (const n of [...new Set(ns.filter((x) => /\.(hilo|jefe)$/.test(x)).map((x) => x.replace(/\.(hilo|jefe)$/, "")))].sort())
    if (mias.has(leerCampo(path.join(dir, `${n}.${hay.has(`${n}.hilo`) ? "hilo" : "jefe"}`), "origen"))) mias.add(n);
  return [...mias];
}

/** Qué miró cada corrida de sólo lectura de la carpeta, de la más vieja a la más nueva (`marca`: null si no es una auditoría). */
function corridasLeidas(dir: string): { id: string; marca: RegExpExecArray | null; origen: string }[] {
  let ns: string[];
  try {
    ns = readdirSync(dir);
  } catch {
    return [];
  }
  const hay = new Set(ns);
  // las de sólo lectura (`.leer`) y las que todavía no arrancaron (sólo `.jefe`)
  const ids = ns.filter((n) => n.endsWith(".leer") || (n.endsWith(".jefe") && !hay.has(n.replace(/\.jefe$/, ".hilo")))).map((n) => n.replace(/\.(leer|jefe)$/, ""));
  return [...new Set(ids)].sort().map((id) => {
    const f = path.join(dir, `${id}.${hay.has(`${id}.hilo`) ? "hilo" : "jefe"}`);
    return { id, marca: MARCA.exec(leerCampo(f, "tarea")), origen: leerCampo(f, "origen") };
  });
}

/**
 * Lee la carpeta una sola vez (en la primera pregunta) y contesta por cualquier rama y commit: para preguntar por varios seguidos sin
 * recorrerla cada vez, que en un proyecto con miles de archivos es caro. Vale mientras no se lance otra corrida.
 */
export function lectorAuditorias(dir: string, plat?: Plataforma): (rama: string, sha: string) => EstadoAuditoria {
  let leidas: ReturnType<typeof corridasLeidas> | null = null;
  return (rama, sha) => estadoDe(dir, (leidas ??= corridasLeidas(dir)), rama, sha, plat);
}

/**
 * Cómo está la auditoría de `rama` en el commit `sha` (`dir`: la carpeta del proyecto en el estado de `pa`). Manda la más nueva que dio un
 * veredicto; si hay una corriendo o esperando cupo, se la espera. Una que siguió a otra cortada (`origen=`) vale por el mismo commit.
 */
export function estadoAuditoria(dir: string, rama: string, sha: string, plat?: Plataforma): EstadoAuditoria {
  return lectorAuditorias(dir, plat)(rama, sha);
}

function estadoDe(dir: string, leidas: ReturnType<typeof corridasLeidas>, rama: string, sha: string, plat?: Plataforma): EstadoAuditoria {
  const mias = new Set<string>();
  for (const { id, marca, origen } of leidas)
    if (marca ? marca[1] === rama && marca[2] === sha : mias.has(origen)) mias.add(id);
  const lista = [...mias].reverse();
  let dudosa: string | null = null;
  for (const id of lista) {
    const v = veredictoDe(resultadoDe(path.join(dir, `${id}.json`)));
    if (v === "bien") return { estado: "buena", id };
    if (v === "mal") return { estado: "mala", id };
    if (v === null && (corridaEnCola(dir, id, plat) || leerEspera(dir, id)?.esperando)) return { estado: "en-curso", id };
    if (v === "dudoso") return { estado: "dudosa", id };
    dudosa ??= id;
  }
  if (!dudosa) return { estado: "falta", id: null };
  const salio = lista.some((id) => resultadoDe(path.join(dir, `${id}.json`)));
  return { estado: "dudosa", id: dudosa, ...(salio ? {} : { sinResultado: true }) };
}
