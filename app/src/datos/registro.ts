// De dónde saca los datos la pantalla «Registro»: el main (`window.hilos.registro`, que en el celular es el de la compu a la que está
// conectado) o, sin main (capturas y pruebas), un ejemplo inventado. `globalThis.__registroPrueba` deja que un script de captura
// ponga datos propios ({ registro, cambios: { nombre: CambiosProyecto }, chats?: { id: título } }) antes de cargar la página.
import type { CambiosProyecto, ProyectoRegistro, Registro, UsoTokens } from "../../electron/registro-contrato";
import { MODO } from "../modo";
import { main } from "../puente";

export type FuenteRegistro = {
  leer(): Promise<Registro>;
  cambios(proyecto: string, cuantos?: number): Promise<CambiosProyecto | null>;
  alCambio(fn: () => void): () => void;
  /** Sólo en el ejemplo: títulos de chats que la barra no tiene. */
  titulos?(): Readonly<Record<string, string>>;
};

export type DatosPrueba = { registro: Registro; cambios: Record<string, CambiosProyecto>; chats?: Record<string, string> };
const prueba = () => (globalThis as { __registroPrueba?: DatosPrueba }).__registroPrueba;

const uso = (parte: number): UsoTokens => ({ tokens: Math.round(parte * 1e8), parte, porRol: { lider: 0, worker: Math.round(parte * 1e8), subagente: 0 } });
const sinTipos = { nuevo: 0, arreglo: 0, aspecto: 0, seguridad: 0, sistema: 0, textos: 0, sinTipo: 0 };

function proyecto(nombre: string, semilla: number, peso: number, parte: number, o: Partial<ProyectoRegistro> = {}): ProyectoRegistro {
  const dias = Array.from({ length: 30 }, (_, i) => (peso === 0 ? 0 : Math.round((((i + 1) * semilla) % 13) * peso * (i > 22 ? 1.6 : 0.6))));
  const suma = (d: number[]) => d.reduce((a, b) => a + b, 0);
  const total7 = suma(dias.slice(-7));
  const tipos = (n: number) => ({ ...sinTipos, arreglo: Math.floor(n / 3), sistema: Math.floor(n / 4), sinTipo: n - Math.floor(n / 3) - Math.floor(n / 4) });
  return {
    nombre, slug: nombre, ruta: `/home/usuario/Proyectos/${nombre}`, estadoRegistry: "activo", dias, total7, total30: suma(dias),
    anterior7: suma(dias.slice(-14, -7)), tipos7: tipos(total7), tipos30: tipos(suma(dias)),
    estado: total7 >= 100 ? "caliente" : total7 < 25 ? "tranquilo" : "movimiento",
    nuevo: false, primerCambio: 1, ultimoCambio: 1, diasSinTocar: total7 ? 0 : 40, uso7: uso(parte), uso30: uso(parte), ...o,
  };
}

function ejemplo(): DatosPrueba {
  const proyectos = [
    proyecto("atlas", 5, 6, 0.39), proyecto("faro", 7, 2.5, 0.07), proyecto("norte", 3, 1.2, 0.12, { nuevo: true }),
    proyecto("delta", 11, 0.3, 0.004), proyecto("boreal", 9, 0, 0, { diasSinTocar: 68 }),
  ];
  const suma = (f: (p: ProyectoRegistro) => number) => proyectos.reduce((a, p) => a + f(p), 0);
  const grupo = (n: number) => ({ dias: Array<number>(30).fill(0), total7: n, total30: n * 3, lugares: [], uso7: uso(0), uso30: uso(0) });
  return {
    registro: {
      version: 1, generado: 1, hoy: "2026-12-23", actualizando: false,
      total: { total7: suma((p) => p.total7), anterior7: suma((p) => p.anterior7), total30: suma((p) => p.total30), tocados7: 4, tipos7: sinTipos, tipos30: sinTipos },
      proyectos,
      fuera: {
        server: grupo(12), configuracion: grupo(3),
        paquetes: { puestos7: 1, sacados7: 4, puestos30: 9, sacados30: 4, ultimos: [] },
        sueltos: { uso7: uso(0.18), uso30: uso(0.16) },
      },
      sinGit: [], rotos: [],
    },
    cambios: {
      atlas: {
        proyecto: "atlas",
        cambios: [
          { hash: "a", ts: 1798022667000, asunto: "Ajustes ya no tarda en volver a abrir", tipo: "arreglo", frase: null, chat: null, corrida: null },
          { hash: "b", ts: 1798002667000, asunto: "El motor gasta menos memoria con los chats largos", tipo: "sistema", frase: null, chat: null, corrida: null },
        ],
      },
    },
  };
}

let fijo: DatosPrueba | null = null;
const datos = () => prueba() ?? (fijo ??= ejemplo());

const deEjemplo: FuenteRegistro = {
  leer: async () => datos().registro,
  cambios: async (nombre) => datos().cambios[nombre] ?? { proyecto: nombre, cambios: [] },
  alCambio: () => () => undefined,
  titulos: () => datos().chats ?? {},
};

export const fuenteRegistro: FuenteRegistro =
  MODO.fixtures || !main || prueba()
    ? deEjemplo
    : {
        leer: async () => (await main!.registro.leer()) as Registro,
        cambios: async (nombre, cuantos) => (await main!.registro.cambios(nombre, cuantos)) as CambiosProyecto | null,
        alCambio: (fn) => main!.registro.alCambio(fn),
      };
