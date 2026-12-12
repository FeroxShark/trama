// Privado: avisa a los capturadores y protege las ventanas de Trama en Hyprland.
import { randomUUID } from "node:crypto";
import { mkdir, open, rename, rm } from "node:fs/promises";
import { dirname, join } from "node:path";

export type Deps = {
  ejecutar(cmd: string, args: string[]): Promise<string>;
  runtime: string;
  pid: number;
  hyprland: boolean;
  /** ¿Hay un cliente de Moonlight conectado? Sin detector (o si falla) se oscurece igual. */
  moonlight?(): Promise<boolean>;
};

export type Pantalla = "negro" | "sin-soporte" | "moonlight";

function rutaBandera(d: Deps): string {
  return join(d.runtime, "trama", "privado-visible");
}

export async function ponerBandera(d: Deps): Promise<void> {
  const ruta = rutaBandera(d);
  await mkdir(dirname(ruta), { recursive: true, mode: 0o700 });
  const temporal = `${ruta}.${randomUUID()}.tmp`;
  const archivo = await open(temporal, "wx", 0o600);
  try {
    try {
      await archivo.writeFile(`${d.pid}\n`);
    } finally {
      await archivo.close();
    }
    await rename(temporal, ruta);
  } catch (error) {
    await rm(temporal, { force: true }).catch(() => {});
    throw error;
  }
}

export async function sacarBandera(d: Deps): Promise<void> {
  await rm(rutaBandera(d), { force: true });
}

type Cliente = { address?: unknown; class?: unknown; pid?: unknown };

export async function direcciones(d: Deps): Promise<string[]> {
  if (!d.hyprland) return [];
  try {
    const clientes = JSON.parse(await d.ejecutar("hyprctl", ["clients", "-j"])) as (Cliente | null)[];
    const propios = clientes.filter((cliente) => cliente?.pid === d.pid);
    const ventanas = propios.length ? propios : clientes.filter((cliente) =>
      typeof cliente?.class === "string" && cliente.class.toLowerCase() === "trama");
    return ventanas.map((cliente) => cliente?.address).filter((address): address is string =>
      typeof address === "string" && /^0x[0-9a-f]+$/i.test(address));
  } catch {
    return [];
  }
}

async function cambiarPropiedad(d: Deps, direccion: string, negro: boolean): Promise<void> {
  const ventana = `address:${direccion}`;
  const valor = negro ? "on" : "off";
  const dispatcher = `hl.dsp.window.set_prop({ window = '${ventana}', prop = 'no_screen_share', value = '${valor}' })`;
  try {
    const salida = await d.ejecutar("hyprctl", ["dispatch", dispatcher]);
    if (salida.trim() === "ok") return;
  } catch {
    // Puede ser una versión que use la sintaxis anterior.
  }
  try {
    await d.ejecutar("hyprctl", ["dispatch", "setprop", ventana, "no_screen_share", negro ? "1" : "0"]);
  } catch {
    // En el encendido manda la confirmación posterior. Al apagar se hace el intento.
  }
}

export async function oscurecer(d: Deps): Promise<"negro" | "sin-soporte"> {
  const ventanas = await direcciones(d);
  let confirmadas = 0;
  for (const direccion of ventanas) {
    await cambiarPropiedad(d, direccion, true);
    try {
      const salida = (await d.ejecutar("hyprctl", ["getprop", `address:${direccion}`, "no_screen_share"])).trim();
      if (salida === "true" || salida === "1") confirmadas++;
    } catch {
      // Una ventana sin confirmar impide anunciar la protección.
    }
  }
  return confirmadas > 0 && confirmadas === ventanas.length ? "negro" : "sin-soporte";
}

export async function aclarar(d: Deps): Promise<void> {
  for (const direccion of await direcciones(d)) {
    await cambiarPropiedad(d, direccion, false);
  }
}

/**
 * La bandera se pone siempre. Con Moonlight conectado quien mira es la persona (con `no_screen_share` Sunshine le manda
 * negro): no se oscurece y se quita la propiedad si estaba. Sin Moonlight, según el ajuste (`negra`).
 */
export async function mostrar(d: Deps, negra = true): Promise<Pantalla> {
  await ponerBandera(d);
  if (d.moonlight && await d.moonlight().catch(() => false)) {
    await aclarar(d);
    return "moonlight";
  }
  return negra ? oscurecer(d) : "sin-soporte";
}

export async function ocultar(d: Deps): Promise<void> {
  await aclarar(d);
  await sacarBandera(d).catch(() => {});
}
