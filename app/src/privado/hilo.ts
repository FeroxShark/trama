import type { Comando, Hace } from "../../electron/lider-arma.ts";
import type { Consulta, ItemPrivado } from "./tipos.ts";

type Evento = Extract<ItemPrivado, { t: "ev" }>["e"];
type Propio = Extract<ItemPrivado, { t: "yo" }>;

/** Marca que deja `hilo.ts` cuando llega un `compact_boundary`: la vista la muestra traducida. */
export const NOTA_COMPACTADO = "privado:compactado";

export type LineaHerramienta = {
  t: "herramienta";
  id: string | null;
  nombre: string;
  entrada?: Record<string, unknown>;
  cortado?: boolean;
  resultado: { texto: string; error: boolean } | null;
};

export type LineaPrivada =
  | Propio
  | { t: "pensamiento"; texto: string }
  | { t: "asistente"; texto: string }
  | LineaHerramienta
  | { t: "aviso"; texto: string }
  | { t: "error"; texto: string }
  | { t: "consulta"; consulta: Consulta };

export type HiloPrivado = {
  lineas: readonly LineaPrivada[];
  parcial: string;
  pensando: string;
  hace: Hace | null;
  comandos: readonly Comando[];
};

export const vaciar = (): HiloPrivado => ({
  lineas: [],
  parcial: "",
  pensando: "",
  hace: null,
  comandos: [],
});

export function aplicar(estado: HiloPrivado, entrada: Evento | ItemPrivado): HiloPrivado {
  if ("t" in entrada && entrada.t === "yo") {
    return { ...estado, lineas: [...estado.lineas, entrada], parcial: "", pensando: "", hace: null };
  }
  const e = "t" in entrada ? entrada.e : entrada;
  switch (e.tipo) {
    case "parcial":
      return { ...estado, parcial: estado.parcial + e.texto };
    case "pensamiento":
      return { ...estado, pensando: estado.pensando + e.texto };
    case "hace":
      return { ...estado, hace: e.hace };
    case "comandos":
      return { ...estado, comandos: e.lista };
    case "mensaje": {
      const lineas = [...estado.lineas];
      const pensado = e.pensado?.trim() || estado.pensando.trim();
      if (pensado) lineas.push({ t: "pensamiento", texto: pensado });
      if (e.texto) lineas.push({ t: "asistente", texto: e.texto });
      for (const d of e.det) {
        const tieneEntrada = d.entrada && Object.keys(d.entrada).length > 0;
        lineas.push({
          t: "herramienta",
          id: d.id,
          nombre: d.nombre,
          ...(tieneEntrada ? { entrada: d.entrada } : {}),
          ...(d.cortado ? { cortado: true } : {}),
          resultado: d.resultado ? { texto: d.resultado.texto, error: d.resultado.error } : null,
        });
      }
      return { ...estado, lineas, parcial: "", pensando: "" };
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
      if (e.aviso.clase === "compacto") {
        return { ...estado, lineas: [...estado.lineas, { t: "aviso", texto: NOTA_COMPACTADO }] };
      }
      return estado;
    case "fin": {
      const lineas = [...estado.lineas];
      if (estado.pensando.trim()) lineas.push({ t: "pensamiento", texto: estado.pensando.trim() });
      if (estado.parcial) lineas.push({ t: "asistente", texto: estado.parcial });
      if (e.error !== null) lineas.push({ t: "error", texto: e.error });
      return { ...estado, lineas, parcial: "", pensando: "", hace: null };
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
