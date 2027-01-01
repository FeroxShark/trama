// El contrato del chat mientras el modelo trabaja («el logo sale a trabajar»): lo que arma `trabajando.ts` con los eventos
// del motor y lo que dibuja `LogoTrabaja.tsx`. Sin imports: lo leen las dos puntas y las pruebas.

/** Qué está haciendo ahora. Siempre se dice con palabra e ícono, nunca sólo con color. */
export type EstadoTrabajo = "pensando" | "leyendo" | "escribiendo" | "corriendo" | "buscando" | "mirando" | "delegando" | "sigue" | "esperando" | "termino";

/** Un renglón de la escena: igual, sacado, agregado, o de la salida de un comando (bien, mal o neutro). */
export type RenglonTrabajo = { k: "igual" | "menos" | "mas" | "bien" | "mal" | "salida"; texto: string };

export type WorkerTrabajo = {
  id: string;
  nombre: string;
  modelo: string | null;
  paso: string | null;
  volvio: boolean;
  fallo: boolean;
  /** Frenó porque le falta un dato (`falta-info`): se queda en su lugar, como el que falló. */
  falta?: boolean;
  /** Al terminar: la frase de lo que trajo (equipo-logica.ts, `loQueTrajo`). */
  trajo?: string;
  /** Cuándo arrancó (epoch s), si se sabe: el que ya estaba al abrir el chat no sale volando. */
  desde?: number;
};

/** Una opción real de una pregunta (nunca inventada). */
export type OpcionTrabajo = { id: string; texto: string; recomendada?: boolean };

/** Algo que se hace, en palabras: la descripción que escribió el modelo (`d`) o una frase de `trabaja.f.<c>` que traduce la vista. */
export type Dicho = { d: string } | { c: string; v?: Record<string, string> };

/** Un paso que falló, o que falló y ahora salió (reacciones-logica.ts). `prueba`: el comando era de verdad una prueba. */
export type Golpe = { id: string; tipo: "fallo" | "pasa"; prueba: boolean; que: Dicho };

export type Trabajando = {
  /** Cambia cuando empieza otra cosa: la escena nueva entra y la anterior se va. */
  clave: string;
  estado: EstadoTrabajo;
  /** El archivo, el comando corto, lo que busca, o lo que sigue solo. Nunca un secreto. */
  que: string | null;
  /** Cuándo empezó el turno (trabajando) o cuándo terminó (termino, epoch ms). */
  desde: number;
  /** El comando de consola en renglones y tapado: lo muestra la pantalla de Flow mientras no hay otra cosa (las demás no lo miran). */
  comando?: readonly string[];
  /** Los últimos renglones, con tope (`TOPE_RENGLONES`). Vacío si no hay nada para mostrar. */
  renglones: RenglonTrabajo[];
  /** Lo que se está haciendo, en palabras (título y, sin nada más que mostrar, cuerpo). Con él, `que` es el dato crudo (el comando). */
  dicho?: Dicho | null;
  /** Pensando, sin resumen de lo que piensa: lo último que hizo (y si no salió). */
  recien?: { dicho: Dicho; fallo: boolean } | null;
  /** Escribiendo: cuántos renglones cambian, si ya se sabe. */
  cambia?: number | null;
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
  /** En `sigue` sin workers: la tarea de fondo cuya salida se puede mostrar (dónde escribe y su comando, para el tapado). */
  fondoSalida?: { salida: string; comando: string | null; que: string } | null;
  /** El líder ya cerró su turno y lo que se ve es el equipo: el título sigue siendo «Falta N, sigo solo». */
  faltan?: boolean;
  /** La escena es la de lo que hace ahora otro (un worker o una tarea de fondo) mientras el líder espera: de quién. `id` en null,
   *  no tiene chat que abrir. */
  vivo?: { id: string | null; nombre: string; modelo: string | null } | null;
  /** En `sigue` por hora programada o cupo: cuándo retoma (epoch ms). */
  sigueCuando?: number | null;
  /** Los ayudantes se ven en la franja de etapas, arriba: abajo queda el renglón del líder, sin ellos (etapas/etapas-logica.ts). */
  equipoArriba?: boolean;
  /** El último comando que terminó: cómo le fue según la herramienta (`null`: no se sabe). Lo marca la consola del logo. */
  cierre?: { id: string; como: "bien" | "falla" | null };
  /** Trabajando: el paso que falló y sigue sin salir, o el que por fin salió. */
  golpe?: Golpe | null;
  /** En `esperando`: opciones reales de la pregunta (nunca se inventan). */
  opciones?: OpcionTrabajo[];
};

export const TOPE_RENGLONES = 40;
export const TOPE_LARGO = 300;

/** Lo que el motor manda de a poco mientras el modelo escribe un archivo (Claude), y la salida de un comando al llegar. */
export type EventoTrabajo =
  | { tipo: "escribe"; id: string; herramienta: string; archivo: string | null; viejo: string[]; nuevo: string[]; entero: boolean }
  | { tipo: "salida"; id: string; lineas: string[]; error: boolean };
