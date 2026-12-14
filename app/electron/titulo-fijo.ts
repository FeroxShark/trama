// La instancia de la app del almacén de títulos mostrados (`titulo-estable.ts`): `titulos-fijos.json` en el estado de la app.
import path from "node:path";
import { ESTADO, escribirAtomico } from "./pa.ts";
import { almacenNombres } from "./nombres.ts";
import { almacenTitulos } from "./titulo-estable.ts";

export const titulosFijos = almacenTitulos(path.join(ESTADO, "titulos-fijos.json"), escribirAtomico);

/** Lo puesto a mano desde Trama (`nombres.json`). Una sola instancia: guarda de a una escritura. */
export const nombresChats = almacenNombres(path.join(ESTADO, "nombres.json"), escribirAtomico);
