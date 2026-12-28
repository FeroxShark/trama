// El contrato del chat mientras el modelo trabaja («el logo sale a trabajar»): lo que arma `trabajando.ts` con los eventos
// del motor y lo que dibuja `LogoTrabaja.tsx`. Sin imports: lo leen las dos puntas y las pruebas.

/** Qué está haciendo ahora. Siempre se dice con palabra e ícono, nunca sólo con color. */
export type EstadoTrabajo = "pensando" | "leyendo" | "escribiendo" | "corriendo" | "buscando" | "mirando" | "delegando" | "sigue" | "esperando" | "termino";

/** Un renglón de la escena: igual, sacado, agregado, o de la salida de un comando (bien, mal o neutro). */
export type RenglonTrabajo = { k: "igual" | "menos" | "mas" | "bien" | "mal" | "salida"; texto: string };

export type WorkerTrabajo = { id: string; nombre: string; modelo: string | null; paso: string | null; volvio: boolean; fallo: boolean };

/** Una opción real de una pregunta (nunca inventada). */
export type OpcionTrabajo = { id: string; texto: string; recomendada?: boolean };

export type Trabajando = {
  /** Cambia cuando empieza otra cosa: la escena nueva entra y la anterior se va. */
  clave: string;
  estado: EstadoTrabajo;
  /** El archivo, el comando corto, lo que busca, o lo que sigue solo. Nunca un secreto. */
  que: string | null;
  /** Cuándo empezó el turno (trabajando) o cuándo terminó (termino, epoch ms). */
  desde: number;
  /** Los últimos renglones, con tope (`TOPE_RENGLONES`). Vacío si no hay nada para mostrar. */
  renglones: RenglonTrabajo[];
  /** El renglón de `renglones` donde está el logo mientras escribe; null si no se sabe. */
  punta: number | null;
  /** Páginas encontradas al buscar en internet. */
  paginas: { titulo: string; sitio: string }[];
  /** Ruta de la imagen que miró (la dibuja el mismo componente de imágenes del chat). */
  imagen: string | null;
  workers: WorkerTrabajo[];
  /** Al terminar: cuentas que salen de hechos («Cambió 6 líneas»). Lo que no se sabe, no se dice. */
  resumen: { lineas: number; archivos: number; comandos: number; workers: number } | null;
  /** Lista de tareas que el modelo llevó en este turno (`TodoWrite` / `TaskCreate`); ausente si no llevó ninguna. */
  tareas?: { hechas: number; total: number } | null;
  /** En `termino`: 1 a 3 renglones de lo hecho (de la lista de tareas del modelo; si no hay, la vista arma el resumen). */
  hechos?: string[];
  /** En `sigue`: cuántas cosas siguen corriendo solas (workers, fondo o programado). */
  pendientes?: number;
  /** En `sigue` por hora programada o cupo: cuándo retoma (epoch ms). */
  sigueCuando?: number | null;
  /** En `esperando`: opciones reales de la pregunta (nunca se inventan). */
  opciones?: OpcionTrabajo[];
};

export const TOPE_RENGLONES = 40;
export const TOPE_LARGO = 300;

/** Lo que el motor manda de a poco mientras el modelo escribe un archivo (Claude), y la salida de un comando al llegar. */
export type EventoTrabajo =
  | { tipo: "escribe"; id: string; herramienta: string; archivo: string | null; viejo: string[]; nuevo: string[]; entero: boolean }
  | { tipo: "salida"; id: string; lineas: string[]; error: boolean };
