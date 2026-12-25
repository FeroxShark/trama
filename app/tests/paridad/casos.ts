// Casos de paridad, declarativos. Ver «Cómo agregar un caso» en motor/docs/port-windows-plan.md.
// Cada caso corre en un sandbox nuevo (proyecto git `demo`, estado vacío, claude falso headless). El `pa` entero no tiene casos acá:
// lo que el TS hace igual que el bash se compara por partes (pa-cli, pa-async, lanzar.test.ts, ramas.test.ts) y el resto lo cubren
// las pruebas propias de app/tests (cli-pa*.test.ts, pa-*.test.ts).
import type { Caso } from "./arnes.ts";
import { casosHerramientas } from "./casos-herramientas.ts";
import { casosHooks } from "./casos-hooks.ts";
import { casosAsync } from "./casos-async.ts";
import { casosTablero } from "./casos-tablero.ts";
import { casosPaCli } from "./casos-pa-cli.ts";
import { casosReparto } from "./casos-reparto.ts";
import { casosMotores } from "./casos-motores.ts";

/** Todos los casos: las herramientas chicas (proyecto-ruta, trama-estado, workers), los hooks (.sh contra .mjs) y las partes de `pa`. */
export const casos: Caso[] = [...casosHerramientas, ...casosHooks, ...casosAsync, ...casosPaCli, ...casosReparto, ...casosMotores];

casos.push(...casosTablero);

// Los globales de la app (--hilos, --hilo, --archivar, --revertir, --proyectos, --renombrar, --traspaso, --limpiar): casos-globales.ts.
import { casosGlobales } from "./casos-globales.ts";
casos.push(...casosGlobales);

// Globales de medición y modelos (casos-medicion.ts).
import { casosMedicion } from "./casos-medicion.ts";
casos.push(...casosMedicion);

// agents-md y unificar-md (casos-md.ts).
import { casosMd } from "./casos-md.ts";
casos.push(...casosMd);

// falta de cupo con reparto (casos-cupo.ts).
import { casosCupo } from "./casos-cupo.ts";
casos.push(...casosCupo);
