import type { Consulta, ItemPrivado } from "./tipos.ts";

type Evento = Extract<ItemPrivado, { t: "ev" }>["e"];
type Propio = Extract<ItemPrivado, { t: "yo" }>;

export type LineaPrivada =
  | Propio
  | { t: "asistente"; texto: string }
  | { t: "herramienta"; id: string | null; nombre: string; resultado: { texto: string; error: boolean } | null }
  | { t: "aviso"; texto: string }
  | { t: "error"; texto: string }
  | { t: "consulta"; consulta: Consulta };

export type HiloPrivado = { lineas: readonly LineaPrivada[]; parcial: string };

export const vaciar = (): HiloPrivado => ({ lineas: [], parcial: "" });

export function aplicar(estado: HiloPrivado, entrada: Evento | ItemPrivado): HiloPrivado {
  if ("t" in entrada && entrada.t === "yo") {
    return { lineas: [...estado.lineas, entrada], parcial: "" };
  }
  const e = "t" in entrada ? entrada.e : entrada;
  switch (e.tipo) {
    case "parcial":
      return { ...estado, parcial: estado.parcial + e.texto };
    case "mensaje": {
      const lineas = [...estado.lineas];
      if (e.texto) lineas.push({ t: "asistente", texto: e.texto });
      for (const d of e.det) {
        lineas.push({
          t: "herramienta", id: d.id, nombre: d.nombre,
          resultado: d.resultado ? { texto: d.resultado.texto, error: d.resultado.error } : null,
        });
      }
      return { lineas, parcial: "" };
    }
    case "resultado": {
      const indice = estado.lineas.findLastIndex((l) => l.t === "herramienta" && l.id === e.id);
      if (indice < 0) return estado;
      const herramienta = estado.lineas[indice];
      if (herramienta.t !== "herramienta") return estado;
      const lineas = estado.lineas.slice();
      lineas[indice] = { ...herramienta, resultado: { texto: e.texto, error: e.error } };
      return { ...estado, lineas };
    }
    case "aviso":
      if (e.aviso.clase === "nota" && e.aviso.texto) {
        return { ...estado, lineas: [...estado.lineas, { t: "aviso", texto: e.aviso.texto }] };
      }
      return estado;
    case "fin": {
      const lineas = [...estado.lineas];
      if (estado.parcial) lineas.push({ t: "asistente", texto: estado.parcial });
      if (e.error !== null) lineas.push({ t: "error", texto: e.error });
      return { lineas, parcial: "" };
    }
    default:
      return estado;
  }
}

/** Una consulta a Claude terminada entra al hilo; la que todavía espera tiene su tarjeta aparte. */
export const terminada = (c: Consulta) => c.estado !== "pendiente" && c.estado !== "enviando";

export function sumarConsulta(estado: HiloPrivado, consulta: Consulta): HiloPrivado {
  if (!terminada(consulta) || estado.lineas.some((l) => l.t === "consulta" && l.consulta.id === consulta.id)) return estado;
  return { ...estado, lineas: [...estado.lineas, { t: "consulta", consulta }] };
}

/** El final del historial puede incluir eventos recibidos mientras se lo pedía. */
export function reconstruir(items: readonly ItemPrivado[], enVivo: readonly Evento[], consultas: readonly Consulta[] = []): HiloPrivado {
  // Cada consulta va donde pasó: antes del primer evento posterior.
  const hechas = consultas.filter(terminada).sort((a, b) => a.ts - b.ts);
  let n = 0;
  let hilo = vaciar();
  for (const item of items) {
    while (n < hechas.length && hechas[n].ts < item.ts) hilo = sumarConsulta(hilo, hechas[n++]);
    hilo = aplicar(hilo, item);
  }
  while (n < hechas.length) hilo = sumarConsulta(hilo, hechas[n++]);
  if (!enVivo.length) return hilo;
  const guardados = items.slice(-enVivo.length).map((item) => item.t === "ev" ? JSON.stringify(item.e) : null);
  const recientes = enVivo.map((evento) => JSON.stringify(evento));
  let repetidos = guardados.length;
  while (repetidos > 0 && !guardados.slice(-repetidos).every((e, i) => e === recientes[i])) repetidos--;
  return enVivo.slice(repetidos).reduce(aplicar, hilo);
}
