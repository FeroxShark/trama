// La pieza de abajo de la barra, sin React: UNA columna por suscripción conectada, con un número (lo más usado entre sus ventanas generales).
// Los límites de adentro (Fable en Claude; Argon y «Claude y GPT por Google» en Google) no tienen columna ni entran en el número: si uno se
// quedó sin cupo, su suscripción lleva la marca y la tira lo dice en un renglón. Lo que no informa uso dice «—» o «libre», nunca un 0 inventado.
// Los proveedores salen de lo conectado y se describen en `PROVEEDORES_USO` (datos/proveedores.ts): sumar uno es agregarlo ahí, acá no hay casos por proveedor.
// Puro: lo prueba `tests/suscripciones-tira.test.ts`.
import type { FilaSusc } from "../datos/cuentas.ts";
import { entradaDe, esLimiteDeAdentro, marcaDe } from "../datos/proveedores.ts";
import { t } from "../i18n/index.ts";
import { nombreGrupoDetalle } from "./cuposNombres.ts";
import type { AvisoMedidor } from "./cupos-riel-logica.ts";
import { peorUso, type ColumnaUso, type VentanaUso } from "./riel-lista-logica.ts";

/** Algo sin cupo, para el renglón de la tira. `hasta` en epoch s (0: no se sabe cuándo vuelve). */
export type SinCupo = { clave: string; nombre: string; hasta: number };

export type SuscripcionTira = {
  clave: string;
  proveedor: string;
  nombre: string;
  /** La ventana general más usada; `null`: no hay ninguna con dato. */
  manda: VentanaUso | null;
  /** Sin porcentaje porque no tiene tope publicado (y no porque falte la lectura). */
  libre: boolean;
  /** El estado de las ventanas generales: pinta el número y la barrita. */
  aviso: AvisoMedidor | null;
  /** El ícono de la columna: el de las generales o, con un límite de adentro agotado, el de sin cupo. */
  marca: AvisoMedidor | null;
  /** El nombre de la suscripción («Google AI Pro»): el del panel. */
  largo: string;
  /** De qué suscripción (id) sale: la cuenta en uso si hay varias. */
  id: string;
  /** Las ventanas generales, para el globo. */
  col: ColumnaUso;
  /** Los límites de adentro con dato, para el globo. */
  adentro: VentanaUso[];
  sinCupo: SinCupo[];
};

const agotada = (c: ColumnaUso): VentanaUso | null => {
  const llenas = [c.h5, c.sem].filter((v): v is VentanaUso => (v?.pct ?? 0) >= 100);
  // Con las dos llenas vuelve cuando vuelve la última.
  return llenas.length ? llenas.reduce((a, b) => (b.hasta > a.hasta ? b : a)) : null;
};

/** `preferidas`: la cuenta en uso de cada proveedor con varias; sin el dato, la primera (la de siempre). */
export function suscripcionesTira(columnas: readonly ColumnaUso[], filas: readonly FilaSusc[], preferidas: Readonly<Record<string, string>> = {}): SuscripcionTira[] {
  return [...new Set(columnas.map((c) => c.proveedor))].map((proveedor) => {
    const suyas = filas.filter((f) => f.proveedor === proveedor);
    const fila = proveedor === "claude" ? undefined : (suyas.find((f) => (f.s.cuenta ?? f.s.id) === preferidas[proveedor]) ?? suyas[0]);
    const base = fila ? `${fila.s.id}:` : "claude:";
    const nombre = marcaDe(proveedor, fila?.corto);
    const propias = columnas.filter((c) => c.proveedor === proveedor && (!fila || c.clave.startsWith(base)));
    const deAdentro = (c: ColumnaUso) => (fila ? esLimiteDeAdentro(proveedor, c.clave.slice(base.length)) : c.clave.startsWith("claude:modelo:"));
    const col = propias.find((c) => !deAdentro(c)) ?? { clave: base, proveedor, nombre, h5: null, sem: null, sinTope: true };
    // Un grupo que no es el general ni figura como de adentro (uno nuevo de Google) también es de adentro: no se pierde.
    const adentro = propias.filter((c) => c !== col);
    const manda = peorUso([col]);
    const niveles = [col.h5?.nivel, col.sem?.nivel];
    const aviso = niveles.includes("rojo") ? "rojo" : niveles.includes("ambar") ? "ambar" : null;
    const llena = agotada(col);
    // Con la suscripción entera sin cupo, lo de adentro no agrega nada: un renglón solo.
    const sinCupo: SinCupo[] = llena
      ? [{ clave: col.clave, nombre, hasta: llena.hasta }]
      : adentro.flatMap((c) => {
          const v = agotada(c);
          const g = fila?.s.grupos?.find((x) => `${base}${x.id}` === c.clave);
          return v ? [{ clave: c.clave, nombre: g ? nombreGrupoDetalle(g) : c.nombre, hasta: v.hasta }] : [];
        });
    return {
      clave: proveedor,
      proveedor,
      nombre,
      largo: fila && !suyas.some((f) => f !== fila) ? fila.s.nombre : nombre,
      id: fila?.s.id ?? "claude",
      manda,
      libre: manda === null && !!entradaDe(proveedor).sinTope,
      aviso,
      marca: sinCupo.length ? "rojo" : aviso,
      col,
      adentro: adentro.flatMap((c) => [c.h5, c.sem]).filter((v): v is VentanaUso => v !== null && v.pct !== null),
      sinCupo,
    };
  });
}

/** Lo que va arriba de la barrita: «57 %», «libre» o la raya de «sin lectura». */
export const cifraTira = (s: Pick<SuscripcionTira, "manda" | "libre">): string => (s.manda ? `${Math.round(s.manda.pct ?? 0)} %` : s.libre ? t("riel.sinTopeCorto") : "—");

const diceVentana = (v: VentanaUso) => t("riel.anilloTipSolo", { ventana: v.nombre, pct: Math.round(v.pct ?? 0) });

/** Los límites de adentro en palabras, un renglón cada uno (el globo). */
export const adentroTira = (s: Pick<SuscripcionTira, "adentro">): string[] => s.adentro.map(diceVentana);

/** Sin porcentaje: por qué, en palabras. */
export const sinPorcentaje = (s: Pick<SuscripcionTira, "nombre" | "libre">): string => (s.libre ? t("riel.sinTopeTip", { motor: s.nombre }) : t("riel.anilloSinDato", { ventana: s.nombre }));

/** Lo que lee un lector de pantalla de una columna. */
export function dichoTira(s: SuscripcionTira): string {
  const general = s.manda ? [s.col.h5, s.col.sem].filter((v): v is VentanaUso => v !== null && v.pct !== null).map(diceVentana).join("; ") : sinPorcentaje(s);
  const estado = s.aviso === "rojo" ? t("riel.anilloSinCupo") : s.aviso === "ambar" ? t("riel.anilloPoco") : "";
  const adentro = s.aviso === "rojo" ? [] : s.sinCupo.map((x) => `${x.nombre}: ${t("riel.anilloSinCupo")}`);
  return [general, estado, ...adentro].filter(Boolean).join(". ");
}
