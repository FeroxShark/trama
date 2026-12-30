// Las escenas de «Qué cambió», la más nueva primero. Cada versión con algo que se ve suma la suya: scripts/version.sh lo exige.
import type { Escena } from "../tipos";
import { ayudante } from "./ayudante";
import { compactar } from "./compactar";
import { dormias } from "./dormias";
import { etapas } from "./etapas";
import { fijados } from "./fijados";
import { logo } from "./logo";
import { medio } from "./medio";
import { modelos } from "./modelos";
import { modos } from "./modos";
import { pantallitas } from "./pantallitas";
import { rayitas } from "./rayitas";
import { texto } from "./texto";

export const ESCENAS: readonly Escena[] = [pantallitas, fijados, dormias, medio, etapas, compactar, logo, ayudante, modelos, rayitas, modos, texto];
