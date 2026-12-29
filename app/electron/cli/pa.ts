// pa — el `pa` de TypeScript (dist-electron/cli/pa.js; en Windows lo busca binario.ts). Etapa 11: despacha cada modo a su pieza
// (lanzar en primer plano y --async, esperar, parar, matar, integrar, descartar, ramas, lecciones, auditar, estado). Lo que todavía
// vive sólo en motor/bin/pa (otros motores…) explica eso por stderr y sale 70 SIN haber hecho nada: el
// envoltorio de motor/bin/pa (TRAMA_PA=ts) vuelve entonces al bash.
import { spawnSync } from "node:child_process";
import { fijarAlmacenAgy } from "../binario.ts";
import { esPrincipal } from "./base/principal.ts";
import { cmdArchivar } from "./pa/archivar.ts";
import { cerrarRaices } from "./base/permisos.ts";
import { prepararAuditar } from "./pa/auditar.ts";
import { conCommit } from "./pa/auditoria.ts";
import { main, type Deps } from "./pa/cli.ts";
import { cmdEsperar, cmdEsperarTodos, cmdEstado } from "./pa/async.ts";
import { salir, type Env } from "./pa/entorno.ts";
import { cmdHilo } from "./pa/hilo.ts";
import { cmdHilos } from "./pa/hilos.ts";
import { cmdBien, cmdBienAuto } from "./pa/medicion.ts";
import { cmdLeccion, cmdLecciones, cmdLeccionesPodar } from "./pa/lecciones.ts";
import { cmdLimpiar } from "./pa/limpiar.ts";
import { cmdComprimir, cmdDescomprimir } from "./pa/comprimir.ts";
import { cmdParar, matarProyecto } from "./pa/matar.ts";
import { cmdAgentsMd, cmdUnificarMd } from "./pa/md-proyecto.ts";
import { lanzarProyecto } from "./pa/orquesta.ts";
import { motoresDe } from "./pa/otros-motores.ts";
import { cmdProyectoAlta, cmdProyectos, cmdRenombrar } from "./pa/proyectos.ts";
import { cmdDescartar, cmdDescartarId, cmdIntegrar, cmdNoIntegrar, cmdRamas, cmdRamasPodar } from "./pa/ramas.ts";
import { fijarProyecto, gs } from "./pa/ramas-base.ts";
import { cmdInstalado } from "./pa/instalar.ts";
import { prepararRevision, revisarCorrida } from "./pa/revisor.ts";
import { cmdRevertir } from "./pa/revertir.ts";
import { cmdTraspaso } from "./pa/traspaso.ts";
import { cmdRinde } from "./pa/rinde.ts";
import { cmdRegistro } from "./pa/registro.ts";
import { cmdCupoGemini, cmdGeminiProyectos, cmdModelos } from "./pa/tabla-modelos.ts";

/** Otro `pa` igual a éste (los intentos de -m a,b,c), con la salida a la vista. */
function relanzar(argv: string[], extra: Env): number {
  const r = spawnSync(process.execPath, [...process.execArgv, process.argv[1]!, ...argv], {
    env: { ...process.env, ...extra } as NodeJS.ProcessEnv,
    stdio: "inherit",
    // En Windows el runner de `--async` corre sin consola (detached): sin `windowsHide`, cada intento (un node.exe) abría una ventana visible.
    windowsHide: true,
  });
  return r.status ?? (r.signal ? 128 + 15 : 1);
}

export const deps: Deps = {
  relanzar,
  globales: {
    estado: async (_a, pa) => {
      await cmdEstado(pa);
      return 0;
    },
    esperar: (a, pa) => cmdEsperar(pa, a),
    esperarTodos: (a, pa) => cmdEsperarTodos(pa, a),
    parar: (a, pa) => cmdParar(pa, a[0]),
    descartarId: (a, pa) => cmdDescartarId(pa, a[0]),
    hilos: (a, pa) => cmdHilos(pa, a),
    hilo: (a, pa) => cmdHilo(pa, a),
    archivar: (a, pa) => cmdArchivar(pa, a[0]),
    revertir: (a, pa) => cmdRevertir(pa, a[0]),
    renombrar: (a, pa) => cmdRenombrar(pa, a),
    proyectoAlta: (a, pa) => cmdProyectoAlta(pa, a),
    traspaso: (_a, pa) => cmdTraspaso(pa),
    proyectos: (a, pa) => cmdProyectos(pa, a),
    limpiar: (a, pa) => cmdLimpiar(pa, a),
    comprimir: (a, pa) => cmdComprimir(pa, a),
    descomprimir: (a, pa) => cmdDescomprimir(pa, a),
    bien: (a, pa) => cmdBien(pa, a),
    bienAuto: (_a, pa) => cmdBienAuto(pa),
    rinde: (a, pa) => cmdRinde(pa, a),
    registro: (a, pa) => cmdRegistro(pa, a),
    modelos: (a, pa) => cmdModelos(pa, a),
    cupoGemini: (a, pa) => cmdCupoGemini(pa, a),
    geminiProyectos: (a, pa) => cmdGeminiProyectos(pa, a),
    revisarCorrida: (a, pa) => revisarCorrida(pa, a[0] ?? "", a[1] ?? ""),
  },
  proyecto: {
    matar: (l, pa, p) => matarProyecto(pa, l.proyecto, p.ruta, { runId: l.runId, leer: l.leer }),
    integrar: (l, pa, p) => cmdIntegrar(fijarProyecto(pa, l.proyecto, p.ruta), l.integrar, { tests: l.integrarTests, completos: l.testsCompletos }),
    noIntegrar: (l, pa, p) => cmdNoIntegrar(fijarProyecto(pa, l.proyecto, p.ruta), l.noIntegrar, { motivo: l.tarea, sacar: l.sacar }),
    descartar: (l, pa, p) => cmdDescartar(fijarProyecto(pa, l.proyecto, p.ruta), l.descartar),
    ramas: (l, pa, p) => cmdRamas(fijarProyecto(pa, l.proyecto, p.ruta)),
    ramasPodar: (l, pa, p) => cmdRamasPodar(fijarProyecto(pa, l.proyecto, p.ruta)),
    instalado: async (l, pa, p) => cmdInstalado(pa, l.proyecto, p.ruta),
    leccion: (l, pa, p) => cmdLeccion(fijarProyecto(pa, l.proyecto, p.ruta), l.leccion),
    lecciones: async (l, pa, p) => cmdLecciones(fijarProyecto(pa, l.proyecto, p.ruta)),
    leccionesPodar: async (l, pa, p) => cmdLeccionesPodar(fijarProyecto(pa, l.proyecto, p.ruta)),
    agentsMd: cmdAgentsMd,
    unificarMd: cmdUnificarMd,
    lanzar: lanzarProyecto({ ganchos: { revisar: prepararRevision } }),
  },
  auditar: async (l, pa, p) => {
    const x = fijarProyecto(pa, l.proyecto, p.ruta);
    const r = await prepararAuditar(x, l.auditar, l.decisiones, l.tarea);
    if (!r.ok) {
      pa.io.err(r.mensaje);
      return salir(r.codigo);
    }
    // la auditoría vale para el commit que mira: queda dicho en la tarea (auditoria.ts)
    l.auditarSha = await gs(x, x.ruta, ["rev-parse", `refs/heads/${r.rama}`]);
    return conCommit(r.tarea, l.auditarSha);
  },
  motores: motoresDe,
  // agents-md, unificar-md, hilos y el resto: siguen en el bash (70).
};

if (esPrincipal(import.meta.url)) {
  cerrarRaices(); // la configuración y las sesiones, sólo para su dueño (base/permisos.ts)
  fijarAlmacenAgy(); // agy lee la sesión siempre del archivo (ver binario.ts)
  const io = { out: (s: string) => void process.stdout.write(s), err: (s: string) => void process.stderr.write(s) };
  main(process.argv.slice(2), process.env, io, deps).then(
    (rc) => {
      process.exitCode = rc;
    },
    (e: unknown) => {
      process.stderr.write(`pa: ${(e as Error)?.stack ?? String(e)}\n`);
      process.exitCode = 1;
    },
  );
}
