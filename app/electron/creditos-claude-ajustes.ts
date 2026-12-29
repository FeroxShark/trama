// Ajustes > Plan y cupos > Créditos de Claude, del lado del proceso principal: qué se muestra, guardar la clave y elegir cuándo se usan.
// El gasto lo decide el motor (cli/pa/creditos-claude.ts); acá no se paga nada. La clave entra, se escribe en claves.env y no vuelve:
// ningún valor de retorno ni error la lleva. Quién puede llamar cada cosa lo decide nucleo.ts.
import {
  claveCreditos, cuentaDe, desdeCiclo, desdeConteo, leerLibro, MINIMO_USD, TOPE_CICLO_USD, VENTANA_MS, CLAVE_CREDITOS, type Ctx, type Libro, reiniciarLibro } from "./cli/pa/creditos-claude.ts";
import { Modelos } from "./cli/pa/modelos.ts";
import { guardarLineaSuelta, rutaClaves } from "./claves.ts";
import { FORMA_CLAVE_CREDITOS, MODOS_CREDITOS, type EstadoCreditos, type ModoCreditos } from "./creditos-claude-tipos.ts";
import { errorT } from "./errores.ts";
import { ponerCreditosClaude, rutaModelos } from "./modelos-config.ts";

const DIA_MS = 86_400_000;

const conectado = (x: Ctx) => FORMA_CLAVE_CREDITOS.test(claveCreditos(x));
const modelos = (x: Ctx) => new Modelos(x.env, x.io, x.home, x.plat);

/** La próxima fecha de renovación (mediodía UTC, para que la fecha se lea igual en cualquier huso); el día 31 de un mes corto es el último. */
export function proximaRenovacion(dia: number, ahora: number): number {
  const a = new Date(ahora);
  for (let i = 0; ; i++) {
    const d = new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth(), a.getUTCDate() + i, 12));
    if (d.getUTCDate() === Math.min(dia, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate())) return d.getTime();
  }
}

/** Con los créditos agotados, desde cuándo el motor los vuelve a usar: cuando salga de la cuenta lo gastado y se levante el corte. */
function cuandoVuelven(libro: Libro, dia: number | null, c: ReturnType<typeof cuentaDe>, ahora: number): number | null {
  const desde = desdeConteo(dia, ahora);
  const gastos = [...libro.cargos, ...Object.values(libro.reservas)].filter((g) => g.t >= desde).sort((a, b) => a.t - b.t);
  let libre = TOPE_CICLO_USD - c.gastado - c.reservado;
  let porGasto = ahora;
  for (const g of gastos) {
    if (libre >= MINIMO_USD) break;
    libre += g.usd;
    porGasto = g.t + VENTANA_MS;
  }
  let porCorte = ahora;
  if (c.corte) {
    const k = c.corte.t;
    for (porCorte = Math.floor(k / DIA_MS) * DIA_MS; desdeCiclo(dia, porCorte) <= k; porCorte += DIA_MS);
  }
  const v = Math.max(porGasto, porCorte);
  return libre >= MINIMO_USD && v > ahora ? v : null;
}

export function estadoCreditos(x: Ctx, soloPc: boolean, ahora = Date.now()): EstadoCreditos {
  const m = modelos(x);
  const modo = m.creditosClaude();
  const dia = m.creditosClaudeDia();
  const hayClave = conectado(x);
  const libro = leerLibro(x.state);
  const c = libro ? cuentaDe(x, libro, ahora) : null;
  const problema = !hayClave
    ? null
    : !c
      ? "sin-cuenta"
      : c.corte?.motivo === "clave"
        ? "clave"
        : c.corte || TOPE_CICLO_USD - c.gastado < MINIMO_USD
          ? "agotado"
          : null;
  const vuelve = problema === "agotado" ? cuandoVuelven(libro!, dia, c!, ahora) : null;
  return {
    conectado: hayClave,
    modo,
    gastado: c?.gastado ?? null,
    reservado: c?.reservado ?? null,
    quedan: c ? c.libre : null,
    tope: TOPE_CICLO_USD,
    dia,
    renueva: dia === null ? null : Math.floor(proximaRenovacion(dia, ahora) / 1000),
    problema,
    vuelve: vuelve === null ? null : Math.floor(vuelve / 1000),
    soloPc,
  };
}

/**
 * Guarda la clave pegada en claves.env. Conectar no prende el gasto: si no había una clave, queda en «nunca» aunque el archivo dijera
 * otra cosa (primero eso, así no hay un instante con clave y gasto prendido). Si ya había una, cambiarla (esté rota o no) conserva lo elegido.
 */
export async function conectarCreditos(x: Ctx, clave: unknown): Promise<void> {
  const v = typeof clave === "string" ? clave.trim() : "";
  if (!FORMA_CLAVE_CREDITOS.test(v)) throw errorT("main.creditosClave");
  try {
    if (!conectado(x)) await ponerCreditosClaude({ modo: "nunca" }, rutaModelos());
    await guardarLineaSuelta(CLAVE_CREDITOS, v, rutaClaves(x.env));
  } catch {
    // el motivo del disco no se pasa: ningún error de este canal puede arrastrar lo que se pegó
    throw errorT("main.creditosNoGuardo");
  }
}

export async function ponerModoCreditos(x: Ctx, modo: unknown): Promise<void> {
  if (!(MODOS_CREDITOS as readonly unknown[]).includes(modo)) throw errorT("main.modelosForma");
  if (modo !== "nunca" && !conectado(x)) throw errorT("main.creditosSinClave");
  await ponerCreditosClaude({ modo: modo as ModoCreditos }, rutaModelos());
}

/**
 * Con la anotación del gasto perdida o rota: empieza de cero, y queda en «nunca» hasta que la persona lo vuelva a prender (primero eso,
 * así no hay un instante con la cuenta en cero y el gasto prendido). Con la anotación sana no toca nada.
 */
export async function empezarCuentaCreditos(x: Ctx): Promise<void> {
  if (leerLibro(x.state)) return;
  await ponerCreditosClaude({ modo: "nunca" }, rutaModelos());
  if (!(await reiniciarLibro(x))) throw errorT("main.creditosNoGuardo");
}

export async function ponerDiaCreditos(dia: unknown): Promise<void> {
  if (dia !== null && !(typeof dia === "number" && Number.isInteger(dia) && dia >= 1 && dia <= 31)) throw errorT("main.modelosForma");
  await ponerCreditosClaude({ dia: dia as number | null }, rutaModelos());
}
