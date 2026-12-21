// «El Opus / Sonnet / Haiku / Fable actual», en un solo lugar (pa, reparto y el canónico de las mediciones): la versión mayor de la
// sección `main` del catálogo de la cuenta (claude-catalogo.ts) y, si no hay catálogo o viene atrasado, la de la tabla fija.
import os from "node:os";
import { modelosClaudeCuenta, type ModeloClaudeCuenta } from "./claude-catalogo.ts";
import { CLAUDE_FIJO, masNuevo, partesClaude, type FamiliaClaude } from "./claude-familias.ts";

/** El catálogo se relee a los pocos segundos: canónico lo pide por cada fila de medicion.tsv y el motor vive días. */
const VIDA_MS = 5000;
const vistos = new Map<string, { t: number; lista: ModeloClaudeCuenta[] }>();

function catalogo(env: NodeJS.ProcessEnv, home: string): ModeloClaudeCuenta[] {
  const clave = `${env.CLAUDE_CONFIG_DIR ?? ""}\0${home}`;
  const v = vistos.get(clave);
  if (v && Date.now() - v.t < VIDA_MS) return v.lista;
  const lista = modelosClaudeCuenta(env, home) ?? [];
  vistos.set(clave, { t: Date.now(), lista });
  return lista;
}

export function claudeActual(familia: FamiliaClaude, env: NodeJS.ProcessEnv = process.env, home = os.homedir()): string {
  let mejor: string = CLAUDE_FIJO[familia];
  for (const m of catalogo(env, home)) if (m.principal && partesClaude(m.id)?.familia === familia && masNuevo(m.id, mejor)) mejor = m.id;
  return mejor;
}
