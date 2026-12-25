// Las escenas de «Qué cambió», la más nueva primero.
import type { Escena } from "../tipos";
import { estilos } from "./estilos";
import { teclado } from "./teclado";
import { texto } from "./texto";
import { usos } from "./usos";

export const ESCENAS: readonly Escena[] = [texto, estilos, usos, teclado];
