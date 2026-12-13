// Lógica pura para mostrar herramientas, razonamiento y actividad en vivo en Privado (sin importar hilo/).
import type { Hace } from "../../electron/lider-arma.ts";
import { diferencia, type Renglon } from "./diferencia.ts";

/** Tope de recorte de entrada del stream (`detDe` en lider-arma.ts). */
export const CORTE_ENTRADA = 2000;

export type ClaseHerramienta = "comando" | "leer" | "escribir" | "otra";

const ARCHIVO = new Set(["Read", "Edit", "Write", "MultiEdit", "Leer"]);
const ESCRIBIR = new Set(["Edit", "Write", "MultiEdit"]);
const BUSCAR = new Set(["Grep", "Glob"]);
const OTROS = ["description", "command", "file_path", "path", "pattern", "url", "query", "skill", "prompt", "name"] as const;

const textoLimpio = (x: unknown): string | null => (typeof x === "string" && x.trim() ? x : null);

function renglonCorto(s: string, max = 160): string {
  const linea = s.split("\n").find((l) => l.trim())?.trim() ?? "";
  return linea.length > max ? `${linea.slice(0, max - 1)}…` : linea;
}

/** Acorta rutas internas de la bóveda para lectura rápida en una línea. */
export function rutaCorta(ruta: string): string {
  const limpio = ruta.trim();
  const enProyecto = /^\/boveda\/proyectos\/[^/]+\/(.+)$/.exec(limpio);
  if (enProyecto) return enProyecto[1];
  if (limpio.startsWith("/boveda/")) return limpio.slice("/boveda/".length);
  return limpio;
}

/** Ruta principal que toca una llamada a archivo, si existe. */
export function rutaDeEntrada(entrada: Record<string, unknown> | undefined): string | null {
  if (!entrada) return null;
  const r = textoLimpio(entrada.file_path) ?? textoLimpio(entrada.path);
  return r ? r.trim() : null;
}

/** Resumen de una línea para la cabecera de cada llamada. */
export function resumenHerramienta(nombre: string, entrada: Record<string, unknown> | undefined): string {
  const e = entrada ?? {};
  if (nombre === "Bash") return renglonCorto(textoLimpio(e.description) ?? textoLimpio(e.command) ?? "");
  if (ARCHIVO.has(nombre)) {
    const r = rutaDeEntrada(e);
    return r ? rutaCorta(r) : "";
  }
  if (BUSCAR.has(nombre)) return renglonCorto(textoLimpio(e.pattern) ?? "");
  if (nombre === "Skill") return renglonCorto(textoLimpio(e.skill) ?? "");
  const clave = OTROS.find((k) => textoLimpio(e[k]));
  return clave ? renglonCorto(String(e[clave])) : "";
}

export type CuerpoHerramienta =
  | { tipo: "comando"; comando: string; cortado: boolean }
  | { tipo: "diff"; archivo: string | null; tramos: Renglon[][]; cortado: boolean }
  | { tipo: "nada" };

const fueCortado = (v: unknown) => typeof v === "string" && v.length >= CORTE_ENTRADA;

/** Cuerpo desplegable de la llamada: el comando de Bash o el diff de Edit/MultiEdit/Write. */
export function cuerpoHerramienta(
  nombre: string,
  entrada: Record<string, unknown> | undefined,
  cortado = false,
): CuerpoHerramienta {
  const e = entrada ?? {};
  if (nombre === "Bash" && typeof e.command === "string" && e.command.length > 0) {
    return { tipo: "comando", comando: e.command, cortado: cortado || fueCortado(e.command) };
  }
  if (nombre === "Edit" && typeof e.old_string === "string" && typeof e.new_string === "string") {
    return {
      tipo: "diff",
      archivo: rutaDeEntrada(e),
      tramos: [diferencia(e.old_string, e.new_string)],
      cortado: cortado || fueCortado(e.old_string) || fueCortado(e.new_string),
    };
  }
  if (nombre === "MultiEdit" && Array.isArray(e.edits)) {
    const ediciones = e.edits.filter(
      (x): x is { old_string: string; new_string: string } =>
        !!x && typeof x === "object" && typeof (x as Record<string, unknown>).old_string === "string"
        && typeof (x as Record<string, unknown>).new_string === "string",
    );
    if (ediciones.length > 0) {
      return {
        tipo: "diff",
        archivo: rutaDeEntrada(e),
        tramos: ediciones.map((x) => diferencia(x.old_string, x.new_string)),
        cortado: cortado || ediciones.some((x) => fueCortado(x.old_string) || fueCortado(x.new_string)),
      };
    }
  }
  if (nombre === "Write" && typeof e.content === "string") {
    return {
      tipo: "diff",
      archivo: rutaDeEntrada(e),
      tramos: [diferencia("", e.content)],
      cortado: cortado || fueCortado(e.content),
    };
  }
  return { tipo: "nada" };
}

/** Cuenta renglones agregados (+) y quitados (−) de un diff, o `null` si no aplica. */
export function contarCambios(cuerpo: CuerpoHerramienta): { mas: number; menos: number } | null {
  if (cuerpo.tipo !== "diff") return null;
  let mas = 0;
  let menos = 0;
  for (const tramo of cuerpo.tramos) {
    for (const r of tramo) {
      if (r.signo === "+") mas++;
      else if (r.signo === "−") menos++;
    }
  }
  return { mas, menos };
}

export function claseHerramienta(nombre: string): ClaseHerramienta {
  if (nombre === "Bash") return "comando";
  if (ESCRIBIR.has(nombre)) return "escribir";
  if (ARCHIVO.has(nombre) || BUSCAR.has(nombre)) return "leer";
  return "otra";
}

/** Primera línea útil de un razonamiento terminado, para la vista plegada. */
export function primeraLineaPensada(texto: string): string {
  return renglonCorto(texto, 120);
}

/** Última línea no vacía de un razonamiento en curso, para mostrar avance sin saltos. */
export function ultimaLineaPensada(texto: string): string {
  const lineas = texto.split("\n").map((l) => l.trim()).filter(Boolean);
  const ultima = lineas.at(-1) ?? "";
  return ultima.length > 120 ? `${ultima.slice(0, 119)}…` : ultima;
}

export type ClaveActividadSimple =
  | "privado.actividad.pidiendo"
  | "privado.actividad.pensando"
  | "privado.actividad.escribiendo"
  | "privado.actividad.compactando";

export type VistaActividad =
  | {
      clave: ClaveActividadSimple;
      nombre: null;
      detalle: null;
      clase: "pensar" | "texto" | "compactar";
    }
  | {
      clave: "privado.actividad.herramienta";
      nombre: string;
      detalle: string | null;
      clase: ClaseHerramienta;
    };

/** Traduce el evento `hace` del stream a una descripción corta para la fila en vivo. */
export function actividadDe(hace: Hace | null): VistaActividad {
  if (!hace || hace.que === "pidiendo") {
    return { clave: "privado.actividad.pidiendo", nombre: null, detalle: null, clase: "pensar" };
  }
  if (hace.que === "herramienta") {
    const det = hace.desc ?? (hace.detalle ? rutaCorta(hace.detalle) : null);
    return {
      clave: "privado.actividad.herramienta",
      nombre: hace.nombre,
      detalle: det ? renglonCorto(det, 100) : null,
      clase: claseHerramienta(hace.nombre),
    };
  }
  if (hace.que === "pensando") {
    return { clave: "privado.actividad.pensando", nombre: null, detalle: null, clase: "pensar" };
  }
  if (hace.que === "escribiendo") {
    return { clave: "privado.actividad.escribiendo", nombre: null, detalle: null, clase: "texto" };
  }
  return { clave: "privado.actividad.compactando", nombre: null, detalle: null, clase: "compactar" };
}
