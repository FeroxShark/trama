// La captura `lista-celular`: la lista del teléfono en cada situación (`HILOS_VARIANTE`, se pueden juntar con guiones). Sin variante, un chat con
// una pregunta; `tres` esperan; `nada` falta; `sin-conexion`; `vacia`; `muchos` (40 chats); `largos` (títulos larguísimos). `mas-lista` abre el
// «⋯», `pildora` la píldora crecida y `workers` muestra los de cada chat. Todo inventado.
import type { Hilo, Lider, Mensaje, RespuestaHilos } from "./contrato";
import { MODO } from "../modo";
import { deActivas, hilo } from "./fixtures";

const AHORA = Math.floor(Date.now() / 1000);
const MIN = 60;
const HORA = 3600;
const DIA = 86400;
const con = (v: string) => MODO.variante?.includes(v) === true;

const pide = (hace: number): Partial<Lider> => ({ origen: "app", actividad: AHORA - hace, pide: true, espera: { motivo: "pide", desde: (AHORA - hace) * 1000 } });
const listo = (hace: number): Partial<Lider> => ({ actividad: AHORA - hace, espera: { motivo: "listo", desde: (AHORA - hace) * 1000 } });

const LARGO = "Comparar los seguros del auto de las cuatro compañías que mandaron presupuesto y armar una planilla con los precios, las franquicias y lo que cada una deja afuera";
const PEGADO = "exportar_planilla_de_turnos_confirmados_y_cancelados_del_ultimo_trimestre_version_definitiva_2.xlsx";

const base = (): Lider[] => {
  if (con("vacia")) return [];
  const nada = con("nada");
  const tres = con("tres");
  const largos = con("largos");
  const ls = [
    deActivas("c1", largos ? LARGO : "Turnos de la peluquería", "turnos", nada ? { actividad: AHORA - 6 * MIN, ocupado: true } : pide(6 * MIN)),
    deActivas("c2", largos ? PEGADO : "Catálogo de plantas", "vivero", { actividad: AHORA - 12 * MIN, ocupado: true }),
    deActivas("c3", "Respaldo de las fotos", "casa", tres ? pide(3 * MIN) : { actividad: AHORA - 3 * MIN, ocupado: true }),
    deActivas("c4", "Página del club de ajedrez", "ajedrez", tres ? pide(27 * MIN) : listo(27 * MIN)),
    deActivas("c5", largos ? `${LARGO}, y después avisarle a cada una` : "Comparar los seguros del auto y armar una planilla con los precios", "casa", { actividad: AHORA - 26 * HORA }),
    deActivas("c6", "Recetario de la abuela", "recetas", { actividad: AHORA - 3 * DIA }),
  ];
  if (con("muchos"))
    for (let i = 1; i <= 34; i++) ls.push(deActivas(`m${i}`, `${["Ordenar las facturas", "Carteles de la feria", "Mapa de las paradas", "Clases de guitarra", "Lista de libros"][i % 5]} ${i}`, ["casa", "vivero", "turnos", "ajedrez", "recetas"][i % 5], i % 9 === 0 ? listo(i * HORA) : { actividad: AHORA - i * 5 * HORA }));
  return ls;
};
export const LIDERES_CELULAR = base();

const de = (n: number, id: string, jefe: string, proyecto: string, tarea: string, p: Partial<Hilo> = {}): Hilo =>
  hilo({ id: `20261222-1001${String(n).padStart(2, "0")}-9300${n}`, jefe, jefe_id: `s-act-${id}`, proyecto, tarea, titulo: tarea, estado: "trabajando", inicio: AHORA - n * 4 * MIN, ...p });
export const HILOS_CELULAR: RespuestaHilos = {
  version: 1,
  hilos: con("vacia")
    ? []
    : [
        de(1, "c2", "Catálogo de plantas", "vivero", "Cargar las fichas que faltan"),
        de(2, "c2", "Catálogo de plantas", "vivero", "Armar el buscador"),
        de(3, "c3", "Respaldo de las fotos", "casa", "Copiar las fotos de 2025", con("tres") ? { estado: "listo" } : {}),
      ],
};

const PREGUNTA = con("largos")
  ? "¿Qué hacemos con los turnos que nadie confirma cuando el recordatorio ya salió dos veces, la persona no contestó y hay otra esperando ese mismo horario?"
  : "¿Qué hacemos con los turnos que nadie confirma?";
/** Lo que pregunta el primero; los otros piden un permiso. */
export const pendientesCelular = (sid: string) =>
  sid === "s-act-c1"
    ? [{ tipo: "permiso" as const, id: "f-celu", herramienta: "AskUserQuestion", detalle: null, plan: null, preguntas: [{ question: PREGUNTA, header: "Turnos", multiSelect: false, options: [{ label: "Avisar otra vez", description: "Le llega un segundo mensaje." }, { label: "Cancelarlos", description: "Se libera el lugar." }] }], tool_use_id: "toolu_celu" }]
    : [{ tipo: "permiso" as const, id: "f-celu2", herramienta: "Bash", detalle: "Borrar las fotos repetidas", plan: null, preguntas: null, tool_use_id: "toolu_celu2" }];

/** Lo hablado en cualquiera de estos chats: un pedido, lo que hizo y lo que encontró. */
export const charlaDeLaLista = (): Mensaje[] => {
  const ts = (min: number) => new Date((AHORA - min * MIN) * 1000).toISOString();
  const yo = (i: number, texto: string, min: number): Mensaje => ({ i, rol: "user", texto, herramientas: [], ts: ts(min), modelo: null });
  const el = (i: number, texto: string, min: number): Mensaje => ({ i, rol: "assistant", texto, herramientas: [], ts: ts(min), modelo: "claude-opus-5-5" });
  return [
    yo(0, "Fijate cuántos turnos quedaron sin confirmar este mes", 22),
    el(1, "Son **14 de 96**. Casi todos caen en los mismos días:\n\n| Día | Sin confirmar | Vinieron igual |\n|---|---|---|\n| Martes | 6 | 5 |\n| Viernes | 5 | 2 |\n| Sábado | 3 | 3 |\n\nLos del viernes son los que más se pierden: el recordatorio sale el jueves a la noche y nadie lo mira.", 19),
    yo(2, "¿Y si el recordatorio sale antes?", 12),
    el(3, "Lo probé con los datos de octubre: mandándolo **dos días antes, al mediodía**, confirma el doble de gente.\n\n- El mensaje queda igual.\n- El que ya confirmó no recibe nada.\n- Los del lunes salen el sábado.\n\nMe falta saber qué hacer con los que no contestan ni así.", 7),
  ];
};
