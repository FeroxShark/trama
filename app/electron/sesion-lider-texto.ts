// La bitácora de la sesión de un líder (`pa --sesion`, cli/pa/sesion.ts) tal como la muestra el panel «Misión»: el objetivo, los pendientes,
// lo integrado y lo hecho. Puro (sin archivos): lo arma el main (sesion-lider.ts) y lo usan los fixtures. Lo cubre tests/mision.test.ts.
import { leerManual, pendientes } from "./cli/pa/sesion.ts";

export type PendienteSesion = {
  n: number;
  hecho: boolean;
  texto: string;
  /** El número del tablero que enlaza, o `null`. */
  tablero: number | null;
  /** Cuándo se cerró (epoch s); `null` si sigue abierto. */
  cerrado: number | null;
};
export type IntegradoSesion = { id: string; proyecto: string; titulo: string; /** epoch s; `null` si la línea no dice cuándo. */ cuando: number | null };
export type HechoSesion = { texto: string; cuando: number | null };

export type SesionLider = {
  /** Vacío si la sesión no anotó objetivo (o todavía no hay bitácora). */
  objetivo: string;
  /** Cuándo se anotó (epoch s); `null` en una bitácora vieja, que no lo dice. */
  objetivoEn: number | null;
  pendientes: PendienteSesion[];
  integrado: IntegradoSesion[];
  hecho: HechoSesion[];
};

export const SESION_VACIA: SesionLider = { objetivo: "", objetivoEn: null, pendientes: [], integrado: [], hecho: [] };

const SELLO = /(\d\d)-(\d\d) (\d\d):(\d\d)/;

/** «MM-DD HH:MM» (hora local, sin año) a epoch s: el año de `ahora`, o el anterior si caería en el futuro. */
export function epochDeSello(sello: string, ahora: Date): number | null {
  const x = SELLO.exec(sello);
  if (!x) return null;
  const [, mes, dia, h, m] = x.map(Number);
  let d = new Date(ahora.getFullYear(), mes! - 1, dia, h, m);
  if (d.getTime() > ahora.getTime() + 86_400_000) d = new Date(ahora.getFullYear() - 1, mes! - 1, dia, h, m);
  return Math.floor(d.getTime() / 1000);
}

const RE_PENDIENTE = /^- \[( |x)\] p(\d+) · (?:\d\d-\d\d \d\d:\d\d · )?(.*?)(?: · hecho (\d\d-\d\d \d\d:\d\d))?$/;
const RE_HECHO = /^- (?:(\d\d-\d\d \d\d:\d\d) · )?(.*)$/;
const RE_INTEGRADO = /^- (.+?) · (\d{8}-\d{6}-\d+) · (.*?) · integrada(?: (\d\d-\d\d \d\d:\d\d))?$/;

function seccion(texto: string, titulo: string): string[] {
  const res: string[] = [];
  let dentro = false;
  for (const linea of texto.split("\n")) {
    if (linea.startsWith("## ")) dentro = linea.slice(3).trim() === titulo;
    else if (dentro && linea.startsWith("- ")) res.push(linea.trimEnd());
  }
  return res;
}

export function leerSesionTexto(texto: string, ahora = new Date()): SesionLider {
  const m = leerManual(texto);
  const objetivo = RE_HECHO.exec(m.objetivo.at(-1) ?? "");
  return {
    objetivo: (objetivo?.[2] ?? "").trim(),
    objetivoEn: objetivo?.[1] ? epochDeSello(objetivo[1], ahora) : null,
    pendientes: pendientes(m).flatMap((p) => {
      const x = RE_PENDIENTE.exec(p.linea);
      if (!x) return [];
      const num = /\s*\(#(\d+)\)\s*$/.exec(x[3]!);
      return [{ n: p.n, hecho: p.hecho, texto: (num ? x[3]!.slice(0, num.index) : x[3]!).trim(), tablero: num ? Number(num[1]) : null, cerrado: x[4] ? epochDeSello(x[4], ahora) : null }];
    }),
    integrado: seccion(texto, "Integrado").flatMap((l) => {
      const x = RE_INTEGRADO.exec(l);
      return x ? [{ proyecto: x[1]!, id: x[2]!, titulo: x[3]!, cuando: x[4] ? epochDeSello(x[4], ahora) : null }] : [];
    }),
    hecho: m.hecho.flatMap((l) => {
      const x = RE_HECHO.exec(l);
      return x?.[2] ? [{ texto: x[2], cuando: x[1] ? epochDeSello(x[1], ahora) : null }] : [];
    }),
  };
}
