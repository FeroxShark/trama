// Lo último que contestó el motor, por clave: un panel se dibuja enseguida con eso y se refresca atrás. En la ventana sobrevive además a
// cerrarla (`localStorage`), atado a la versión de Trama: con otra versión la forma del dato puede ser otra y no se usa. Lo delicado
// (`SOLO_MEMORIA`) y lo del navegador del celular viven sólo mientras la página está abierta. En las capturas y el bench no recuerda nada.
// Es para mostrar: lo que se guarda solo a partir de un dato (el plan detectado) espera a la lectura nueva. Lo prueba tests/ajustes-inmediato.test.ts.
import { useCallback, useRef, useState } from "react";
import { MODO } from "../modo";
import { esVentana } from "../puente";

const PREFIJO = "hilos:sabido:";
/** No se escribe en disco: comandos de sudo, los dispositivos y direcciones del acceso desde el celular, y los argumentos de los servidores MCP. */
const SOLO_MEMORIA = new Set(["sudo", "remoto", "mcp"]);
/** Más grande que esto no se guarda en disco (se escribe sincrónico). */
const TOPE = 300_000;

type Caja = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** Sin React ni globales, para las pruebas. Sin `caja`, sólo en memoria. */
export function crearSabido(version = "", caja: Caja | null = null) {
  const memoria = new Map<string, { texto: string; valor: unknown }>();
  const sello = `${version}\n`;
  const deDisco = (clave: string) => (SOLO_MEMORIA.has(clave) ? null : caja);
  const buscar = (clave: string) => {
    const ya = memoria.get(clave);
    if (ya) return ya;
    try {
      const crudo = deDisco(clave)?.getItem(PREFIJO + clave);
      if (!crudo?.startsWith(sello)) return undefined;
      const texto = crudo.slice(sello.length);
      const x = { texto, valor: JSON.parse(texto) as unknown };
      memoria.set(clave, x);
      return x;
    } catch {
      return undefined;
    }
  };
  return {
    /** Lo último que se supo, o `undefined` si nunca se supo nada. */
    leer: <T>(clave: string): T | undefined => buscar(clave)?.valor as T | undefined,
    /** Lo anota y lo devuelve; si dice lo mismo que antes, devuelve el objeto de antes: quien lo tenga en su estado no redibuja nada. */
    anotar: <T>(clave: string, valor: T): T => {
      const texto = JSON.stringify(valor);
      if (texto === undefined) return valor;
      const antes = buscar(clave);
      // «No se pudo leer» (`null`) no borra lo último bueno: la próxima vez se abre con eso.
      if (valor === null && antes && antes.valor !== null) return valor;
      if (antes?.texto === texto) return antes.valor as T;
      memoria.set(clave, { texto, valor });
      try {
        const c = deDisco(clave);
        if (texto.length <= TOPE) c?.setItem(PREFIJO + clave, sello + texto);
        else c?.removeItem(PREFIJO + clave);
      } catch {
        // Sin lugar o sin permiso: queda en memoria.
      }
      return valor;
    },
  };
}

let almacen = crearSabido();

/** Lo llama Ajustes al cargarse, con la versión de Trama: desde ahí la ventana también lee y escribe en disco. */
export function recordarEnDisco(version: string) {
  if (typeof localStorage !== "undefined" && esVentana()) almacen = crearSabido(version, localStorage);
}

export const sabido = <T>(clave: string): T | undefined => (MODO.datosFijos ? undefined : almacen.leer<T>(clave));
export const anotarSabido = <T>(clave: string, valor: T): T => (MODO.datosFijos ? valor : almacen.anotar(clave, valor));

/** Un `useState` para lo que contesta el motor: nace con lo último sabido (o `inicial`) y lo que se le pone queda anotado. */
export function useSabido<T>(clave: string, inicial: T): [T, (v: T | ((antes: T) => T)) => void] {
  const [v, setV] = useState<T>(() => {
    const x = sabido<T>(clave);
    return x === undefined ? inicial : x;
  });
  const actual = useRef(v);
  const poner = useCallback(
    (x: T | ((antes: T) => T)) => {
      const nuevo = typeof x === "function" ? (x as (antes: T) => T)(actual.current) : x;
      actual.current = anotarSabido(clave, nuevo);
      setV(() => actual.current);
    },
    [clave],
  );
  return [v, poner];
}
