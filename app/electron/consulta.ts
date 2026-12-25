// La query con que carga el frontend (la ventana, y quien entra por red): los modos y lo de
// preferencias.json. La arma main.ts para la ventana y motor.ts para el celular.
import os from "node:os";
import path from "node:path";
import { ESTADO } from "./estado.js";
import { identidadDe, type Identidad } from "./identidad.js";
import { leerMaquinas, SOLA } from "./maquinas-config.js";
import { aparienciaGuardada, avisarEsperaGuardado, avisarWorkersGuardado, avisoLiderGuardado, consumoGuardado, idiomaGuardado, terminalAgentesGuardada, tiernosGuardados, vidrioGuardado } from "./preferencias.js";
import { plataformaActual } from "./rutas.ts";
import { compilacionDe, soportaVidrio, ventanaTranslucida } from "./vidrio.js";

/** Lo fijo: si hay fixtures, y con datos de verdad el nombre de esta máquina (ficha de cada worker) y el usuario (la carpeta del home en la barra). */
export function baseConsulta(fixtures: boolean): Record<string, string> {
  const q: Record<string, string> = { fixtures: fixtures ? "1" : "0" };
  if (fixtures) return q;
  q.maquina = os.hostname();
  try {
    q.usuario = os.userInfo().username;
  } catch {}
  return q;
}

/** `base` con lo que se elige en Ajustes, leído en cada carga (el idioma o la letra pudieron cambiar). `modo`: bench o captura, que no leen preferencias. */
export function crearConsulta(base: Record<string, string>, modo: boolean): () => Record<string, string> {
  return () => {
    const q = { ...base };
    // El idioma va en la query como los modos: el primer render ya sale en el bueno.
    const env = process.env.HILOS_IDIOMA;
    q.idioma = env === "en" || env === "es" ? env : modo ? "en" : (idiomaGuardado() ?? "en");
    // Los mensajes tiernos, igual: sólo viajan cuando están apagados.
    const tiernos = process.env.HILOS_TIERNOS;
    if (tiernos ? tiernos === "0" : !modo && !tiernosGuardados()) q.tiernos = "0";

    // El aviso de "te espera", igual: sólo viaja cuando está apagado.
    const avisar = process.env.HILOS_AVISAR;
    if (avisar ? avisar === "0" : !modo && !avisarEsperaGuardado()) q.avisar = "0";
    // El de los workers, igual (`avisarw`).
    const avisarW = process.env.HILOS_AVISAR_WORKERS;
    if (avisarW ? avisarW === "0" : !modo && !avisarWorkersGuardado()) q.avisarw = "0";
    // El aviso al líder (por tanda o por worker), igual: sólo viaja cuando es por worker (el default es la tanda).
    if (!modo && avisoLiderGuardado() === "worker") q.avisolider = "worker";
    // La terminal de los agentes (Ajustes > General, sólo en Windows): `plataforma` dice que el ajuste se muestra; `terminal=gitbash` sólo cuando es Git Bash.
    if (plataformaActual() === "win32") {
      q.plataforma = "win32";
      if (!modo && terminalAgentesGuardada() === "gitbash") q.terminal = "gitbash";
    }

    // El tamaño de letra y las fuentes, igual (el renderer valida: src/tipografia.ts).
    const guardada = modo ? {} : aparienciaGuardada();
    const letra = process.env.HILOS_LETRA ?? guardada.letra;
    const fuente = process.env.HILOS_FUENTE ?? guardada.fuente;
    const mono = process.env.HILOS_MONO ?? guardada.mono;
    const tema = process.env.HILOS_TEMA ?? guardada.tema;
    const acento = process.env.HILOS_ACENTO ?? guardada.acento;
    const estilo = process.env.HILOS_ESTILO ?? guardada.estilo;
    if (tema) q.tema = tema;
    if (acento) q.acento = acento;
    if (!process.env.HILOS_TEMA && guardada.mio) q.mio = JSON.stringify(guardada.mio);
    // Capturas: `HILOS_TEMA=mio` con `HILOS_MIO='{"fondo":…,"superficie":…,"texto":…,"acento":…}'` (el renderer valida: src/temas.ts).
    if (modo && tema === "mio" && process.env.HILOS_MIO) q.mio = process.env.HILOS_MIO;
    if (estilo) q.estilo = estilo;
    if (letra) q.letra = String(letra);
    if (fuente) q.fuente = fuente;
    if (mono) q.mono = mono;
    // La ventana translúcida elegida (Ajustes > Apariencia), sólo donde la sesión la soporta; lo real lo agrega main.ts al cargar (`vidrio=si`) o lo dice la carcasa de Windows (`carcasa.vidrio`).
    const compilacion = compilacionDe(os.release());
    if (!modo && soportaVidrio(plataformaActual(), compilacion)) {
      q.vidrioaj = ventanaTranslucida({ plataforma: plataformaActual(), env: process.env, ajuste: vidrioGuardado(), compilacion }) ? "si" : "no";
    }
    // El panel de consumo, igual: sólo viaja cuando está a la vista.
    const consumo = process.env.HILOS_CONSUMO;
    if (consumo ? consumo === "1" : !modo && consumoGuardado()) q.consumo = "1";
    return q;
  };
}

/**
 * Quién es esta máquina para el celular (título, color, manifest, ícono de la página que se sirve), leído de
 * `maquinas.json` en cada pedido de la página: un archivo chico, y sólo cuando alguien abre trama por la red.
 * Sin el archivo (o roto: no se adivina) es la de siempre.
 */
export function identidadEsta(): Identidad {
  const c = leerMaquinas(path.join(ESTADO, "maquinas.json"));
  return identidadDe("error" in c ? SOLA : c);
}
