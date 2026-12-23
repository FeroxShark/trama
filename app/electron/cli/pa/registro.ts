// `pa --registro [proyecto] [--dias N] [--json]` y lo que `pa --integrar` anota para el registro (electron/registro-cambios.ts).
import { readFile } from "node:fs/promises";
import path from "node:path";
import { anotar } from "../../registro-anotado.ts";
import { crearRegistro, jefeDe, opcionesRegistro, type OpcionesRegistro } from "../../registro-cambios.ts";
import { DIAS } from "../../registro-calculo.ts";
import type { CambiosProyecto, ProyectoRegistro, Registro } from "../../registro-contrato.ts";
import { renglonCambio } from "../../registro-tipo.ts";
import type { Env, Pa } from "./entorno.ts";

const USO = "pa --registro [proyecto] [--dias N] [--json]";
/** `pa --registro` entra entero en el contexto de quien lo pide. */
export const RENGLONES_MAX = 12;

const opciones = (env: Env): OpcionesRegistro => opcionesRegistro(env as NodeJS.ProcessEnv);

const corto = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const fecha = (ms: number) => {
  const d = new Date(ms);
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
};
const pct = (p: number) => (p > 0 && p < 0.01 ? "<1 %" : `${Math.round(p * 100)} %`);
const ultimos = (dias: readonly number[], n: number) => dias.slice(-n).reduce((a, b) => a + b, 0);
const ESTADOS = { caliente: "caliente", movimiento: "con movimiento", tranquilo: "tranquilo" } as const;

function linea(p: ProyectoRegistro, dias: number): string {
  const u = dias <= 7 ? p.uso7 : p.uso30;
  return `${p.nombre}: ${ultimos(p.dias, dias)} · ${ESTADOS[p.estado]}${p.nuevo ? ", nuevo" : ""} · ${dias <= 7 ? "30 d" : "7 d"}: ${dias <= 7 ? p.total30 : p.total7} · uso ${pct(u.parte)}`;
}

export function textoRegistro(r: Registro, dias: number): string[] {
  const conCambios = r.proyectos.filter((p) => ultimos(p.dias, dias) > 0).sort((a, b) => ultimos(b.dias, dias) - ultimos(a.dias, dias));
  const total = conCambios.reduce((s, p) => s + ultimos(p.dias, dias), 0);
  const L = [
    `Registro, ${dias} día(s) al ${r.hoy}: ${total} cambios en ${conCambios.length} proyecto(s)` +
      (dias === 7 && r.total.anterior7 ? ` (semana anterior: ${r.total.anterior7})` : ""),
  ];
  const nuevos = r.proyectos.filter((p) => p.nuevo).map((p) => p.nombre);
  const quietos = r.proyectos.filter((p) => (p.diasSinTocar ?? 0) >= DIAS).sort((a, b) => b.diasSinTocar! - a.diasSinTocar!);
  const f = r.fuera;
  const usoDe = (g: { uso7: { parte: number }; uso30: { parte: number } }) => pct((dias <= 7 ? g.uso7 : g.uso30).parte);
  const paq = f.paquetes && (dias <= 7 ? `, paquetes +${f.paquetes.puestos7}/-${f.paquetes.sacados7}` : `, paquetes +${f.paquetes.puestos30}/-${f.paquetes.sacados30}`);
  const pie = [
    ...(nuevos.length ? [corto(`Nuevos (30 d): ${nuevos.join(", ")}`, 160)] : []),
    ...(quietos.length ? [corto(`Sin tocar hace 30 d o más: ${quietos.length} (${quietos.map((p) => `${p.nombre} ${p.diasSinTocar} d`).join(", ")}`, 158) + ")"] : []),
    `Fuera: server ${ultimos(f.server.dias, dias)} · configuración ${ultimos(f.configuracion.dias, dias)}${paq ?? ""} · chats sueltos ${usoDe(f.sueltos)} del uso`,
    ...(r.rotos.length ? [corto(`No se pudieron leer: ${r.rotos.join(", ")}`, 160)] : []),
  ];
  const lugar = RENGLONES_MAX - L.length - pie.length;
  if (conCambios.length <= lugar) L.push(...conCambios.map((p) => linea(p, dias)));
  else {
    L.push(...conCambios.slice(0, lugar - 1).map((p) => linea(p, dias)));
    L.push(corto(`Además: ${conCambios.slice(lugar - 1).map((p) => `${p.nombre} ${ultimos(p.dias, dias)}`).join(", ")}`, 160));
  }
  return [...L, ...pie];
}

export function textoCambios(p: ProyectoRegistro | undefined, c: CambiosProyecto, dias: number): string[] {
  const L = [p ? linea(p, dias) : c.proyecto];
  for (const x of c.cambios.slice(0, RENGLONES_MAX - 1)) L.push(`${fecha(x.ts)} [${x.tipo ?? "sin tipo"}] ${corto(x.asunto, 90)}${x.chat ? ` · ${x.chat.nombre || x.chat.id}` : ""}`);
  if (!c.cambios.length) L.push("sin cambios anotados");
  return L;
}

export async function cmdRegistro(pa: Pa, args: string[]): Promise<number> {
  const { io } = pa;
  let proyecto = "";
  let dias = 7;
  let json = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === "--json") json = true;
    else if (a === "--dias" && /^\d+$/.test(args[i + 1] ?? "") && Number(args[i + 1]) >= 1 && Number(args[i + 1]) <= DIAS) dias = Number(args[++i]);
    else if (!a.startsWith("-") && !proyecto) proyecto = a;
    else {
      io.err(`pa: uso: ${USO}   (--dias de 1 a ${DIAS})\n`);
      return 2;
    }
  }
  const reg = crearRegistro(opciones(pa.env));
  if (!proyecto) {
    const r = await reg.leer({ esperar: true });
    io.out(json ? `${JSON.stringify(r)}\n` : `${textoRegistro(r, dias).join("\n")}\n`);
    return 0;
  }
  const c = await reg.cambios(proyecto);
  if (!c) {
    io.err(`pa: '${proyecto}' no está en el registry (o su carpeta no existe). Uso: ${USO}\n`);
    return 1;
  }
  const p = (await reg.leer({ esperar: true })).proyectos.find((x) => x.nombre === c.proyecto);
  io.out(json ? `${JSON.stringify({ ...c, resumen: p ?? null })}\n` : `${textoCambios(p, c, dias).join("\n")}\n`);
  return 0;
}

/**
 * Lo llama `--integrar` cuando algo entró: anota qué chat lanzó al worker, qué commits entraron y qué dijo en `CAMBIO:`.
 * No le manda nada a nadie. Nunca tira: un registro que no se pudo escribir no voltea una integración.
 */
export async function registrarIntegracion(
  pa: Pa,
  f: { id: string; proyecto: string; dirEstado: string; repo: string; antes: string; despues: string },
  git: (repo: string, args: string[]) => Promise<string>,
): Promise<void> {
  try {
    const filas = (await git(f.repo, ["log", "--no-merges", "--format=%H%x09%s", `${f.antes}..${f.despues}`])).split("\n").filter(Boolean);
    if (!filas.length) return;
    const base = path.join(f.dirEstado, f.id);
    let resultado = "";
    try {
      const j = JSON.parse(await readFile(`${base}.json`, "utf8")) as { result?: unknown };
      resultado = typeof j.result === "string" ? j.result : "";
    } catch {
      /* sin resultado guardado: va sin tipo */
    }
    const cambio = renglonCambio(resultado);
    await anotar(pa.state, {
      ts: Date.now(),
      corrida: f.id,
      proyecto: f.proyecto,
      ...(await jefeDe(base)),
      commits: filas.map((l) => l.slice(0, l.indexOf("\t"))),
      asuntos: filas.map((l) => l.slice(l.indexOf("\t") + 1)),
      tipo: cambio?.tipo ?? null,
      frase: cambio?.frase ?? null,
    });
  } catch (e) {
    pa.io.err(`pa: OJO: integré, pero no pude anotarlo en el registro: ${(e as Error).message}\n`);
  }
}
