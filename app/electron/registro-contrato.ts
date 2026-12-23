// El contrato de la pantalla «Registro»: qué se fue cambiando en cada proyecto y cuánto. Sólo tipos (la ventana los importa con
// `import type`). Los datos salen de git, de `pa` y del historial de tokens; NUNCA de un modelo. Ejemplo real: tests/datos/registro-ejemplo.json.
//
// Por la ventana (electron/preload.cts, `window.trama.registro`):
//   leer()                      -> Registro
//   cambios(proyecto, cuantos?) -> CambiosProyecto | null   (`proyecto` = `nombre` o `slug`; null: no está; hasta 100, 20 sin decir)
//   delChat(sid)                -> RenglonChat[]            (lo que integró cada worker de ese chat, lo más nuevo primero)
//   alCambio(cb)                -> cancelar                 (git terminó de leerse atrás: volvé a pedir `leer`)
// Por la línea de comandos: `pa --registro [proyecto] [--dias N] [--json]` (con --json sale lo mismo que acá).
//
// Todos los textos son códigos: la pantalla les pone la palabra en cada idioma (y ningún estado puede ir sólo con color).
// Los «cambios» son commits sin merges del HEAD de cada carpeta, sin los masivos (mismo día y mismo asunto 4 veces o más entre todos).

export const TIPOS_CAMBIO = ["nuevo", "arreglo", "aspecto", "seguridad", "sistema", "textos"] as const;
export type TipoCambio = (typeof TIPOS_CAMBIO)[number];
/** Cuántos cambios de cada tipo. `sinTipo`: nadie lo dijo y la regla no alcanza (no se adivina). */
export type ConteoTipos = Record<TipoCambio | "sinTipo", number>;

/** caliente: 100 o más en 7 días. tranquilo: menos de 25, o menos de la mitad que la semana anterior. movimiento: el resto. */
export type EstadoProyecto = "caliente" | "movimiento" | "tranquilo";

/** Tokens = entrada nueva + escritura de caché + salida (sin lo leído de caché). `parte`: de 0 a 1 sobre TODO lo gastado en esos días. */
export type UsoTokens = { tokens: number; parte: number; porRol: { lider: number; worker: number; subagente: number } };

export type ProyectoRegistro = {
  /** El del registry: lo que entiende `pa <proyecto>`. */
  nombre: string;
  slug: string;
  ruta: string;
  /** El `estado` del registry ("activo", "infra", "retirado"…), o null. */
  estadoRegistry: string | null;
  /** 30 números, uno por día: `dias[0]` es hace 29 días y `dias[29]` es hoy. */
  dias: number[];
  total7: number;
  total30: number;
  /** Los 7 días anteriores a los últimos 7. */
  anterior7: number;
  tipos7: ConteoTipos;
  tipos30: ConteoTipos;
  estado: EstadoProyecto;
  /** El primer commit de la carpeta es de los últimos 30 días. */
  nuevo: boolean;
  /** En milisegundos; null si la carpeta no tiene commits. */
  primerCambio: number | null;
  ultimoCambio: number | null;
  diasSinTocar: number | null;
  uso7: UsoTokens;
  uso30: UsoTokens;
};

/** Lo que no es un proyecto pero sí es un repo del registry: el server (`~/servicios`) y la configuración (`~/dotfiles`, `~/.config`). */
export type GrupoFuera = {
  dias: number[];
  total7: number;
  total30: number;
  lugares: { nombre: string; total7: number; total30: number; diasSinTocar: number | null }[];
  uso7: UsoTokens;
  uso30: UsoTokens;
};

/** De `/var/log/pacman.log` (sólo instalar y sacar, no actualizar). */
export type Paquetes = {
  puestos7: number;
  sacados7: number;
  puestos30: number;
  sacados30: number;
  /** Los últimos 40, lo más nuevo primero. `dia`: AAAA-MM-DD. */
  ultimos: { dia: string; accion: "puesto" | "sacado"; nombre: string }[];
};

export type Registro = {
  version: 1;
  /** Cuándo se armó (ms) y qué día es hoy para estas cuentas (AAAA-MM-DD, hora local): `dias[29]`. */
  generado: number;
  hoy: string;
  /** Hay repos cambiados que se están leyendo atrás: lo que se ve es lo último sabido (avisa `alCambio`). */
  actualizando: boolean;
  /** Sólo los proyectos (sin `fuera`). `tocados7`: cuántos tienen algún cambio en 7 días. */
  total: { total7: number; anterior7: number; total30: number; tocados7: number; tipos7: ConteoTipos; tipos30: ConteoTipos };
  /** Ordenados: más cambios en 7 días, después en 30, después el tocado hace menos. */
  proyectos: ProyectoRegistro[];
  fuera: {
    server: GrupoFuera;
    configuracion: GrupoFuera;
    /** null: esta máquina no tiene `pacman.log` (Windows, otra distro). */
    paquetes: Paquetes | null;
    /** Chats que no son de ninguna carpeta del registry (el home, temporales…). */
    sueltos: { uso7: UsoTokens; uso30: UsoTokens };
  };
  /** Carpetas del registry sin git o sin ningún commit, y repos que git no pudo leer. */
  sinGit: string[];
  rotos: string[];
};

/** El chat (sesión) que lanzó al worker. `nombre` es el de la sesión de Claude (`trama-7cf4`); el título visible sale de la lista de chats por `id`. */
export type ChatCambio = { id: string; nombre: string };

export type CambioProyecto = {
  /** El hash entero. */
  hash: string;
  ts: number;
  /** El asunto del commit. */
  asunto: string;
  tipo: TipoCambio | null;
  /** La frase del renglón `CAMBIO:` del worker que lo hizo, o null. Es de toda la corrida, no de este commit solo. */
  frase: string | null;
  /** null: no se sabe (commit a mano, o anterior al registro): nunca se adivina. */
  chat: ChatCambio | null;
  /** El id de la corrida de `pa` que lo trajo, o null. */
  corrida: string | null;
};

export type CambiosProyecto = { proyecto: string; cambios: CambioProyecto[] };

/** Un renglón para dibujar en el chat que lanzó al worker: qué entró cuando se integró. No se le manda nada al modelo. */
export type RenglonChat = {
  ts: number;
  corrida: string;
  /** El slug del proyecto. */
  proyecto: string;
  tipo: TipoCambio | null;
  frase: string | null;
  /** Hasta 5 asuntos de commit (para cuando no hay `frase`). */
  asuntos: string[];
  commits: number;
  /** Después se revirtió (`pa --revertir`). */
  revertido: boolean;
};
