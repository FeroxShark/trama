import type { Evento } from "../../electron/lider-arma.ts";
import type { PedidoPrivado } from "../../electron/privado/pedido.ts";
import type { Consulta, ModeloConsulta, RespuestaConsulta } from "../../electron/privado/delegar.ts";
import type { MotivoFiltro } from "../../electron/privado/filtro.ts";
import type { Modo } from "./modos.ts";

export type { PedidoPrivado, Consulta, ModeloConsulta, RespuestaConsulta, MotivoFiltro };
export type RespuestaPedido = { ok: boolean; mensaje?: string; respuestas?: Record<string, string> };

export type Pantalla = "negro" | "sin-soporte" | "moonlight";
export type EstadoPrivado = { disponible: boolean; falta: string[]; existe: boolean; abierta: boolean; pantalla: Pantalla | null; bloqueoMin: number };
export type AjustesPrivado = { bloqueoMin: number; pantallaNegra: boolean; local: string | null };
export type ArnesPrivado = "claude" | "dsh";
export type ChatPrivado = { id: string; titulo: string; proyecto: string; creado: number; tocado: number; turnos: number; arnes?: ArnesPrivado; modo?: Modo; effort?: string };
export type InfoModelo = {
  opciones: { id: string; nombre: string }[];
  elegido: string | null;
  nombre: string | null;
  estado: "apagado" | "cargando" | "listo" | "error";
  ctx: number | null;
  usados: number | null;
  /** Los niveles de effort que anuncia el servidor y el que rige sin elegir uno. */
  niveles?: string[];
  effort?: string;
  /** Desde cuándo carga (ms), si el motor lo informa; sin esto la ventana cuenta desde que lo vio. */
  desde?: number;
};
export type ItemPrivado = { t: "yo"; texto: string; ts: number } | { t: "ev"; e: Evento; ts: number };
export type EventoPrivado =
  | { tipo: "chat"; id: string; evento: Evento }
  | { tipo: "turno"; id: string; enCurso: boolean }
  | { tipo: "registro" }
  | { tipo: "pedido"; id: string; pedido: PedidoPrivado }
  | { tipo: "pedidoFuera"; id: string; pedido: string }
  | { tipo: "consulta"; id: string; consulta: Consulta }
  /** Con `estado`: el modelo local empezó o terminó de cargar (`desde`, cuándo, en ms). */
  | { tipo: "modelo"; estado?: "cargando" | "listo" | "error"; desde?: number }
  /** El chat quedó esperando a la persona (aprobación, plan, pregunta o consulta), o dejó de esperar. */
  | { tipo: "te-espera"; id: string; espera: boolean }
  | { tipo: "pantalla"; pantalla: Pantalla }
  | { tipo: "bloqueada"; motivo: "pedido" | "inactividad" | "tope" | "oculta" | "recarga" | "murio" };
export type Res<T = object> = ({ ok: true } & T) | { ok: false; error: string };
export interface PuentePrivado {
  estado(): Promise<EstadoPrivado>;
  crear(frase: string): Promise<Res<{ claveRescate: string }>>;
  abrir(frase: string): Promise<Res<{ pantalla: Pantalla | null }>>;
  bloquear(): Promise<void>;
  listar(): Promise<Res<{ proyectos: string[]; chats: ChatPrivado[]; apartado?: boolean; sinInternet?: boolean; esperan?: string[] }>>;
  crearProyecto(nombre: string): Promise<Res>;
  nuevo(proyecto: string, opciones?: { arnes: ArnesPrivado }): Promise<Res<{ id: string }>>;
  historial(id: string): Promise<Res<{ items: ItemPrivado[]; pedidos?: PedidoPrivado[]; consultas?: Consulta[] }>>;
  responderConsulta(id: string, consulta: string, respuesta: RespuestaConsulta): Promise<{ ok: true } | { ok: false; error: string; motivo?: MotivoFiltro }>;
  consultas(): Promise<Res<{ activa: boolean; prohibidas: string[]; disponible: boolean; internet: boolean }>>;
  ajustarConsultas(x: { activa?: boolean; prohibidas?: string[]; internet?: boolean }): Promise<Res>;
  modo(id: string, modo: Modo): Promise<Res>;
  effort(id: string, effort: string): Promise<Res>;
  permiso(id: string, pedido: string, respuesta: RespuestaPedido): Promise<Res>;
  enviar(id: string, texto: string): Promise<Res>;
  parar(id: string): Promise<void>;
  borrar(id: string): Promise<Res>;
  renombrar(id: string, titulo: string): Promise<Res<{ titulo: string }>>;
  adjuntar(id: string, nombre: string, datos: Uint8Array): Promise<Res<{ ruta: string }>>;
  transcribir(wav: Uint8Array): Promise<Res<{ texto: string }>>;
  tocar(): void;
  vista(visible: boolean, seleccion?: boolean): Promise<Res<{ pantalla: Pantalla | null }>>;
  ajustes(): Promise<AjustesPrivado & { locales?: { id: string; nombre: string }[] }>;
  ajustar(x: Partial<AjustesPrivado>): Promise<Res>;
  cambiarFrase(vieja: string, nueva: string): Promise<Res>;
  modeloInfo(chatId?: string | null): Promise<InfoModelo | { ok: false; error: string }>;
  alEvento(fn: (e: EventoPrivado) => void): () => void;
}
