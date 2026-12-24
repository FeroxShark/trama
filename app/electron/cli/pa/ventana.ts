// La ventana de retrabajo al LEER medicion.tsv (`pa --rinde` y reparto). `pa --bien-auto` anota un retrabajo apenas lo ve, pero un
// «sin retrabajo» recién cuando vence la ventana: contando lo que todavía está abierto, un modelo recién salido figuraba con 0 % ok.
// Acá esas corridas quedan sin dato, ni a favor ni en contra. No escribe nada: el archivo queda como está.
// El bash/python congelados no lo hacen: divergencia a propósito.
import { readFileSync } from "node:fs";
import path from "node:path";

const leer = (f: string): string => {
  try {
    return readFileSync(f, "utf8");
  } catch {
    return "";
  }
};

/** Los ids cuya rama entró (y quizás se revirtió) hace menos que la ventana (`PA_RETRABAJO_HORAS`, 48), según integradas.tsv. */
function idsAbiertos(estado: string, env: Record<string, string | undefined>, ahoraS: number): Set<string> {
  const horas = env.PA_RETRABAJO_HORAS ?? "";
  const ven = (/^[0-9]+$/.test(horas) ? Number(horas) : 48) * 3600;
  const entro = new Map<string, number>();
  const ultima = new Map<string, string>();
  for (const l of leer(path.join(estado, "integradas.tsv")).split("\n")) {
    const c = l.split("\t");
    const [fecha = "", id = ""] = c;
    const accion = c[9] ?? "";
    const epoch = Math.floor(new Date(fecha).getTime() / 1000);
    if (!id || Number.isNaN(epoch)) continue;
    ultima.set(id, accion);
    if (accion === "integrada") entro.set(id, epoch);
  }
  const abiertos = new Set<string>();
  for (const [id, e] of entro) if (ultima.get(id) !== "descartada" && ahoraS <= e + ven) abiertos.add(id);
  return abiertos;
}

/**
 * El texto de medicion.tsv con `integrada`, `retrabajo` e `is_error` en blanco en las escrituras cuya ventana no venció (un `--seguir`
 * comparte la de su corrida de origen, anotada en su `.hilo`). `estado`: la carpeta donde están integradas.tsv y los `.hilo`.
 */
export function sinVentanasAbiertas(texto: string, estado: string, env: Record<string, string | undefined>, ahora = new Date()): string {
  const abiertos = idsAbiertos(estado, env, Math.floor(ahora.getTime() / 1000));
  if (!abiertos.size) return texto;
  const lineas = texto.split("\n");
  const cols = new Map((lineas[0] ?? "").split("\t").map((k, i) => [k.trim(), i] as const));
  const blancos = ["integrada", "retrabajo", "is_error"].flatMap((k) => cols.get(k) ?? []);
  return lineas
    .map((linea, n) => {
      if (n === 0 || linea === "") return linea;
      const c = linea.split("\t");
      const v = (k: string) => c[cols.get(k) ?? -1] ?? "";
      if (v("leer") === "1") return linea;
      const id = v("id");
      const origen = v("seguir") === "1" ? /^origen=(.+)$/m.exec(leer(path.join(estado, v("proyecto"), `${id}.hilo`)))?.[1] : "";
      if (!abiertos.has(origen || id)) return linea;
      for (const i of blancos) if (i < c.length) c[i] = "";
      return c.join("\t");
    })
    .join("\n");
}
