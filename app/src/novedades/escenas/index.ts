// Las escenas de «Qué cambió», la más nueva primero. Cada versión con algo que se ve suma la suya: scripts/version.sh lo exige.
import type { Escena } from "../tipos";
import { abrir } from "./abrir";
import { ayudante } from "./ayudante";
import { compactar } from "./compactar";
import { dormias } from "./dormias";
import { estilos } from "./estilos";
import { etapas } from "./etapas";
import { logo } from "./logo";
import { medio } from "./medio";
import { modelos } from "./modelos";
import { modos } from "./modos";
import { rayitas } from "./rayitas";
import { teclado } from "./teclado";
import { texto } from "./texto";
import { usos } from "./usos";

export const ESCENAS: readonly Escena[] = [dormias, abrir, medio, etapas, compactar, logo, ayudante, modelos, rayitas, modos, texto, estilos, usos, teclado];
