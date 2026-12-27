// La captura `lista-celular`: el teléfono con seis chats, sus workers (uno en cola por memoria) y el cupo de tres proveedores. `HILOS_VARIANTE`, que
// se juntan con guiones: `chat`, `mision` o `pregunta` muestran esa pantalla; `tres` esperan; `nada` falta; `vacia`; `muchos` (40 chats); `largos`
// (títulos larguísimos); `sin-abrir`, ningún chat abierto; `dosmaq`, dos máquinas (fixtures-maquinas.ts). Todo inventado.
// `fria`: la lista con todo quieto, que es como se la ve casi siempre: ningún chat caliente, un proyecto abierto con dos chats (el primero
// elegido y con un worker que no terminó; el segundo, para integrar) y 24 archivados, y ocho proyectos plegados con edades y cuentas distintas.
import type { ChatHistorial, Hilo, Lider, Mensaje, RespuestaHilos } from "./contrato";
import { MODO } from "../modo";
import { deActivas, hilo, imagenFija } from "./fixtures";

const AHORA = Math.floor(Date.now() / 1000);
const MIN = 60;
const HORA = 3600;
const DIA = 86400;
const con = (v: string) => MODO.variante?.includes(v) === true;

const pide = (hace: number): Partial<Lider> => ({ origen: "app", actividad: AHORA - hace, pide: true, espera: { motivo: "pide", desde: (AHORA - hace) * 1000 } });
const listo = (hace: number): Partial<Lider> => ({ actividad: AHORA - hace, espera: { motivo: "listo", desde: (AHORA - hace) * 1000 } });

const LARGO = "Comparar los seguros del auto de las cuatro compañías que mandaron presupuesto y armar una planilla con los precios, las franquicias y lo que cada una deja afuera";
const PEGADO = "exportar_planilla_de_turnos_confirmados_y_cancelados_del_ultimo_trimestre_version_definitiva_2.xlsx";

const tibio = (min: number): Partial<Lider> => ({ effort: "high", cache_vence: AHORA + min * MIN + 20 });

/** `fria`: el proyecto que queda abierto y el chat elegido. */
export const FRIA = con("fria");
export const PROYECTO_FRIO = "taller";
/** `muertos`: corridas sin líder que no terminaron, una en espera de cupo, una decisión y dos fallos bajo un líder vivo (`sin-terminar.ts`). */
export const MUERTOS = con("muertos");
export const PROYECTO_MUERTOS = "trama";
export const ELEGIDO_FRIO = "s-act-f1";
/** Los plegados: nombre, hace cuánto se movió el último chat y cuántos tiene. «turnos» guarda uno para integrar. */
const PLEGADOS: readonly [string, number, number][] = [
  ["apuntes", 20 * MIN, 1],
  ["Club de ajedrez", 11 * HORA, 2],
  ["vivero", 9 * DIA, 1],
  ["casa", 5 * HORA, 7],
  ["turnos", 2 * HORA, 4],
  ["recetas", 16 * HORA, 1],
  ["mudanza", 3 * DIA, 12],
  ["facturas", 40 * DIA, 3],
];
const TITULOS = ["Ordenar las facturas", "Carteles de la feria", "Mapa de las paradas", "Clases de guitarra", "Lista de libros", "Fotos del viaje", "Presupuesto del mes"];
const frios = (): Lider[] => [
  deActivas("f1", "Mejoras de la barra del chat", PROYECTO_FRIO, { origen: "app", actividad: AHORA - 5 * HORA }),
  deActivas("f2", "Captura de la pantalla", PROYECTO_FRIO, { origen: "app", actividad: AHORA - 7 * HORA }),
  ...PLEGADOS.flatMap(([proyecto, hace, n], p) => Array.from({ length: n }, (_, i) => deActivas(`p${p}-${i}`, `${TITULOS[(p + i) % TITULOS.length]}${i ? ` ${i + 1}` : ""}`, proyecto, { actividad: AHORA - hace - i * DIA }))),
];

const lideresMuertos = (): Lider[] => [
  deActivas("m1", "Lista del celular prolija", PROYECTO_MUERTOS, { origen: "app", actividad: AHORA - 4 * MIN, ocupado: true, ...tibio(48) }),
  deActivas("m2", "Portada del repositorio", PROYECTO_MUERTOS, { actividad: AHORA - 5 * HORA }),
];
const hilosMuertos = (): Hilo[] => {
  let i = 0;
  const corrida = (min: number, titulo: string, p: Partial<Hilo> & Pick<Hilo, "estado">): Hilo => {
    i++;
    return hilo({ id: `20261227-0917${String(i).padStart(2, "0")}-950${i}`, jefe: null, jefe_id: null, proyecto: PROYECTO_MUERTOS, tarea: titulo, titulo, modelo: "claude-opus-5-5", effort: "high", inicio: AHORA - min * MIN, duracion_s: 90, ...p });
  };
  const revision = (min: number, p: Partial<Hilo> & Pick<Hilo, "estado">) => corrida(min, "Revisión de una rama sensible", { leer: true, ...p });
  const delChat = { jefe: "Lista del celular prolija", jefe_id: "s-act-m1" };
  return [
    ...[1, 2, 3, 4, 5].map((n) => revision(30 + n, { estado: "entregado", fallo: true })),
    revision(50, { estado: "murio", murio_en: AHORA - 49 * MIN }),
    revision(55, { estado: "murio", murio_en: AHORA - 54 * MIN, frenado_en: AHORA - 54 * MIN }),
    corrida(70, "Ordenar las capturas viejas", { estado: "murio", murio_en: AHORA - 60 * MIN }),
    corrida(82, "Pasar los bocetos a la galería", { estado: "trabajando", en_cola: true, espera_cupo: new Date().setHours(new Date().getHours() + 2, 46, 0, 0) / 1000, duracion_s: 82 * MIN }),
    corrida(15, "Elegir cómo se archivan los chats", { estado: "decision", origen: "app", decision: "Archivar solos a la semana, o nunca.", decision_nada: false }),
    corrida(6, "Probar la lista con muchos chats", { ...delChat, estado: "trabajando" }),
    corrida(20, "Medir cuánto tarda en abrir", { ...delChat, estado: "murio", murio_en: AHORA - 2 * MIN }),
    corrida(25, "Revisar los textos en inglés", { ...delChat, estado: "entregado", fallo: true }),
  ];
};

const base = (): Lider[] => {
  if (con("vacia")) return [];
  if (FRIA) return frios();
  if (MUERTOS) return lideresMuertos();
  const nada = con("nada");
  const tres = con("tres");
  const largos = con("largos");
  const ls = [
    deActivas("c1", largos ? LARGO : "Turnos de la peluquería", "turnos", { ...(nada ? { actividad: AHORA - 6 * MIN, ocupado: true } : pide(6 * MIN)), ...tibio(50) }),
    deActivas("c2", largos ? PEGADO : "Catálogo de plantas", "vivero", { origen: "app", actividad: AHORA - 12 * MIN, ocupado: true, ...tibio(49) }),
    deActivas("c3", "Respaldo de las fotos", "casa", { ...(tres ? pide(3 * MIN) : { actividad: AHORA - 3 * MIN }), ...tibio(48) }),
    deActivas("c4", "Página del club de ajedrez", "ajedrez", { ...(tres ? pide(27 * MIN) : listo(27 * MIN)), ...tibio(21) }),
    deActivas("c5", largos ? `${LARGO}, y después avisarle a cada una` : "Comparar los seguros del auto y armar una planilla con los precios", "casa", { actividad: AHORA - 26 * HORA }),
    deActivas("c6", "Recetario de la abuela", "recetas", { actividad: AHORA - 3 * DIA }),
  ];
  if (con("muchos"))
    for (let i = 1; i <= 34; i++) ls.push(deActivas(`m${i}`, `${["Ordenar las facturas", "Carteles de la feria", "Mapa de las paradas", "Clases de guitarra", "Lista de libros"][i % 5]} ${i}`, ["casa", "vivero", "turnos", "ajedrez", "recetas"][i % 5], i % 9 === 0 ? listo(i * HORA) : { actividad: AHORA - i * 5 * HORA }));
  return ls;
};
export const LIDERES_CELULAR = base();

const PROYECTOS: Record<string, string> = { c1: "turnos", c2: "vivero", c3: "casa", c4: "ajedrez" };
let n = 0;
const de = (id: string, min: number, tarea: string, p: Partial<Hilo> = {}): Hilo => {
  n++;
  return hilo({ id: `20261222-1001${String(n).padStart(2, "0")}-9300${n}`, jefe: LIDERES_CELULAR.find((l) => l.id === `s-act-${id}`)?.nombre, jefe_id: `s-act-${id}`, proyecto: PROYECTOS[id], tarea, titulo: tarea, estado: "trabajando", effort: "high", inicio: AHORA - min * MIN, ...p });
};
/** Como lo escribe `pa` cuando no alcanza la memoria (electron/cli/pa/puestos.ts). */
const enCola = (disponible: number): Partial<Hilo> => ({ en_cola: true, cola_motivo: `RAM: disponible ${disponible} MB, reservada 2048 MB (workers recién admitidos), hacen falta 8192 MB (costo 2048 + reserva 6144)` });
/** `fria`: el worker que no terminó del chat elegido, y los dos que dejaron una rama para integrar (el de un chat a la vista y el de un proyecto plegado). */
const hilosFrios = (): Hilo[] => {
  const deJefe = (jefe: string, proyecto: string, min: number, tarea: string, p: Partial<Hilo> & Pick<Hilo, "estado">): Hilo =>
    hilo({ id: `20261222-1002${String(min).padStart(2, "0")}-94${String(min).padStart(3, "0")}`, jefe: LIDERES_CELULAR.find((l) => l.id === jefe)?.nombre, jefe_id: jefe, proyecto, tarea, titulo: tarea, effort: "high", inicio: AHORA - min * MIN, ...p });
  return [
    deJefe(ELEGIDO_FRIO, PROYECTO_FRIO, 40, "Pasar la barra al celular", { estado: "entregado", fallo: true, modelo: "opencode:deepseek-v4.1", duracion_s: 15 * MIN }),
    deJefe("s-act-f2", PROYECTO_FRIO, 90, "Recortar la captura", { estado: "listo", duracion_s: 20 * MIN, rama: "pa/taller/captura", commits: 2 }),
    deJefe("s-act-p4-0", "turnos", 55, "Avisar a los que no confirman", { estado: "listo", duracion_s: 12 * MIN, rama: "pa/turnos/avisos", commits: 1 }),
  ];
};
/** `fria`: lo archivado a mano del proyecto abierto. */
export const historialFrio = (): ChatHistorial[] =>
  Array.from({ length: 24 }, (_, i) => {
    const cuando = (AHORA - (i + 1) * DIA) * 1000;
    return { sid: `00000000-0000-4000-8000-${`f${i}`.padStart(12, "0")}`, titulo: `${TITULOS[i % TITULOS.length]} ${i + 1}`, ms: cuando, cuando, modelo: "claude-opus-5-5", cwd: `/home/ana/${PROYECTO_FRIO}`, proyecto: PROYECTO_FRIO, existe: true, ajena: false, como: "archivado" };
  });
/** `lista`: un líder con dos que nunca arrancaron: una la sacó `pa --parar` (frenada, sin rojo, fuera de la lista) y otra murió sola (en rojo). */
const enColaSacadas = (): Hilo[] => {
  const base = { jefe: LIDERES_CELULAR.find((l) => l.id === "s-act-c1")?.nombre, jefe_id: "s-act-c1", proyecto: "turnos", tarea: "", estado: "murio" as const, inicio: AHORA - 15 * MIN };
  return [
    hilo({ ...base, id: "20261222-100901-93901", sacada: true, frenado_en: AHORA - 9 * MIN, murio_en: AHORA - 9 * MIN }),
    hilo({ ...base, id: "20261222-100902-93902", sin_arrancar: true, murio_en: AHORA - 4 * MIN }),
  ];
};
export const HILOS_CELULAR: RespuestaHilos = {
  version: 1,
  hilos: con("vacia")
    ? []
    : FRIA
    ? hilosFrios()
    : MUERTOS
    ? hilosMuertos()
    : [
        de("c1", 6, "Ver quién no confirma"),
        de("c1", 2, "Página para pedir turno", enCola(6055)),
        de("c1", 23, "Mapa de las sucursales"),
        de("c2", 3, "Cargar las fichas que faltan"),
        de("c2", 1, "Fotos de las suculentas", { estado: "falta-info", modelo: "gemini-4-neon-high", duracion_s: 60 }),
        de("c2", 2, "Tres versiones de la tapa", enCola(5691)),
        de("c2", 13, "Armar el buscador"),
        de("c2", 20, "Etiquetas para imprimir"),
        de("c2", 26, "Revisar los nombres en latín"),
        de("c2", 31, "Calendario de riego", { estado: "listo", duracion_s: 11 * MIN }),
        de("c3", 9, "Copiar las fotos de 2025"),
        de("c3", 14, "Buscar las repetidas"),
        de("c3", 40, "Ordenar por año", { estado: "listo", duracion_s: 25 * MIN }),
        ...(MODO.variante === "lista" ? enColaSacadas() : []),
      ],
};

const PREGUNTA = con("largos")
  ? "¿Qué hacemos con los turnos que nadie confirma cuando el recordatorio ya salió dos veces, la persona no contestó y hay otra esperando ese mismo horario?"
  : "¿Qué hacemos con los turnos que nadie confirma?";
/** Lo que pregunta el primero; los otros piden un permiso. */
export const pendientesCelular = (sid: string) =>
  sid === "s-act-c1"
    ? [{ tipo: "permiso" as const, id: "f-celu", herramienta: "AskUserQuestion", detalle: null, plan: null, preguntas: [{ question: PREGUNTA, header: "Turnos", multiSelect: false, options: [{ label: "Avisar otra vez", description: "Le llega un segundo mensaje." }, { label: "Cancelarlos", description: "Se libera el lugar." }] }], tool_use_id: "toolu_celu" }]
    : !LIDERES_CELULAR.find((l) => l.id === sid)?.pide
      ? []
      : [{ tipo: "permiso" as const, id: "f-celu2", herramienta: "Bash", detalle: "Borrar las fotos repetidas", plan: null, preguntas: null, tool_use_id: "toolu_celu2" }];

/** Lo hablado en cualquiera de estos chats: un pedido, lo que hizo y lo que encontró. */
export const charlaDeLaLista = (): Mensaje[] => {
  const ts = (min: number) => new Date((AHORA - min * MIN) * 1000).toISOString();
  const yo = (i: number, texto: string, min: number): Mensaje => ({ i, rol: "user", texto, herramientas: [], ts: ts(min), modelo: null });
  const el = (i: number, texto: string, min: number): Mensaje => ({ i, rol: "assistant", texto, herramientas: [], ts: ts(min), modelo: "claude-opus-5-5" });
  return [
    yo(0, "Fijate cuántos turnos quedaron sin confirmar este mes", 22),
    el(1, "Son **14 de 96**. Casi todos caen en los mismos días:\n\n| Día | Sin confirmar | Vinieron igual |\n|---|---|---|\n| Martes | 6 | 5 |\n| Viernes | 5 | 2 |\n| Sábado | 3 | 3 |\n\nLos del viernes son los que más se pierden: el recordatorio sale el jueves a la noche y nadie lo mira.", 19),
    { ...yo(2, "Los dos avisos de ahora son estos", 15), imagenes: [imagenFija(960, 600, 210), imagenFija(960, 600, 30)] },
    yo(3, "¿Y si el recordatorio sale antes?", 12),
    el(4, "Lo probé con los datos de octubre: mandándolo **dos días antes, al mediodía**, confirma el doble de gente.\n\n- El mensaje queda igual.\n- El que ya confirmó no recibe nada.\n- Los del lunes salen el sábado.\n\nMe falta saber qué hacer con los que no contestan ni así.", 7),
  ];
};
