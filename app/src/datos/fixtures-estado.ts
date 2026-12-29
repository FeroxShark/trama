// Los datos de la captura `lider-estado` (src/hilo/EstadoChat.tsx): 0, 1, 4 o 12 workers del líder de la app, su bitácora y lo que le toca a la
// persona. La variante dice cuáles: `uno`, `nueve`, `doce`, `largo` (nombres larguísimos), `cupo` (dos esperan que se renueve el cupo), `vacio` (nada de nada); sin ninguna, el caso de todos los días.
import type { Hilo } from "./contrato";
import type { SesionLider } from "../../electron/sesion-lider-texto";

const JEFE = { jefe: "ana-c7", jefe_id: "s-fix-c7" };
const MIN = 60;
const AHORA = Math.floor(Date.now() / 1000);
const con = (v: string | null, x: string) => !!v?.includes(x);

/** Los hilos de siempre sin los del líder que se mira: los suyos son sólo los de la variante. Con `flujo`, tampoco los que no tienen líder. */
export const conEstado = (hilos: readonly Hilo[], v: string | null): Hilo[] => [...hilos.filter((h) => h.jefe_id !== JEFE.jefe_id && !(con(v, "flujo") && !h.jefe_id)), ...hilosEstado(v)];

const w = (n: number, titulo: string, p: Partial<Hilo>): Hilo => ({
  id: `20261221-2259${String(n).padStart(2, "0")}-36424${n}`,
  proyecto: "atlas",
  tarea: titulo,
  titulo,
  modelo: "claude-sonnet-5-5",
  effort: "medium",
  origen: "jefe",
  ...JEFE,
  sigue_de: null,
  estado: "trabajando",
  en_cola: false,
  inicio: AHORA - 40 * MIN,
  duracion_s: null,
  puesto: null,
  rama: null,
  commits: 0,
  decision: null,
  decision_nada: null,
  resultado: null,
  archivado: false,
  leer: false,
  cache_ttl_s: null,
  cache_vence: null,
  cache_frio: null,
  cache_modelo: null,
  ...p,
});

export function hilosEstado(v: string | null): Hilo[] {
  if (con(v, "vacio")) return [];
  // Los dos del techo de la caja (`lider-techo`), el segundo en cola.
  if (v === "techo") return [w(1, "Buscador de mapas", { inicio: AHORA - 12 * MIN }), w(2, "Textos en inglés", { inicio: AHORA - 4 * MIN, en_cola: true, cola_motivo: "tope global: 5 workers vivos" })];
  if (con(v, "uno")) return [w(1, "Buscador de mapas", { inicio: AHORA - 12 * MIN })];
  // El mapa de flujo con todos en marcha (scripts/prueba-lugar-flujo.mjs).
  if (con(v, "nueve"))
    return ["Buscador de mapas", "Textos en inglés", "Prueba en Windows", "Exportar a PDF", "Íconos nuevos", "Orden de las capas", "Mapa sin conexión", "Colores del modo claro", "Guía de uso"].map((x, k) => w(1 + k, x, { inicio: AHORA - (12 - k) * MIN }));
  // Dos que cortó el límite de Claude y siguen solos cuando vuelve el cupo, al lado de uno que corre y uno que terminó.
  if (con(v, "cupo")) {
    const cupo = { inicio: AHORA - 50 * MIN, en_cola: true, espera_cupo: new Date().setHours(new Date().getHours() + 2, 0, 0, 0) / 1000 };
    return [w(1, "Buscador de mapas", { inicio: AHORA - 12 * MIN, modelo: "gemini-4-neon" }), w(2, "Textos en inglés", cupo), w(3, "Prueba en Windows", cupo), w(4, "Exportar a PDF", { inicio: AHORA - 35 * MIN, estado: "entregado", duracion_s: 26 * MIN })];
  }
  if (con(v, "largo"))
    return [
      w(1, "Revisar que el buscador de mapas encuentre las calles con tilde, con eñe y con abreviaturas en las tres provincias nuevas", {}),
      w(2, "Supercalifragilisticoespialidosoelectroencefalografistasinespacios", { en_cola: true, cola_motivo: "cupo: 3 workers vivos en claude (tope 3)" }),
      w(3, "Corregir `app/src/mapas/exportar.ts` y `app/src/mapas/leer.ts` en la rama pa/atlas/20261221-225901-364241 (#3059)", { estado: "murio", duracion_s: 20 * MIN }),
    ];
  const base = [
    w(1, "Buscador de mapas", { inicio: AHORA - 38 * MIN }),
    w(2, "Textos en inglés", { inicio: AHORA - 12 * MIN }),
    w(3, "Prueba en Windows", { inicio: AHORA - 4 * MIN, en_cola: true, cola_motivo: "tope global: 5 workers vivos" }),
    w(4, "Exportar a PDF", { inicio: AHORA - 35 * MIN, estado: "entregado", duracion_s: 26 * MIN }),
  ];
  if (!con(v, "doce")) return base;
  const nombres = ["Íconos nuevos", "Cache de imágenes", "Orden de las capas", "Mapa sin conexión", "Accesos rápidos", "Lectura de archivos viejos", "Colores del modo claro", "Guía de uso"];
  return [
    ...base,
    ...nombres.map((x, k) =>
      w(5 + k, x, k === 0 ? { estado: "murio", inicio: AHORA - 30 * MIN, duracion_s: 11 * MIN } : k === 1 ? { estado: "colgado", inicio: AHORA - 36 * MIN } : k < 5 ? { inicio: AHORA - (20 - k) * MIN } : { inicio: AHORA - 3 * MIN, en_cola: true, cola_motivo: k === 5 ? "RAM: disponible 900 MB" : "los 3 puestos ocupados" }),
    ),
  ];
}

export function sesionEstado(ahora: number, v: string | null): SesionLider {
  const hace = (min: number) => ahora - min * MIN;
  if (con(v, "vacio")) return { objetivo: "", objetivoEn: null, pendientes: [], integrado: [], hecho: [] };
  const p = (n: number, texto: string, tablero: number | null = null) => ({ n, hecho: false, texto, tablero, cerrado: null });
  return {
    objetivo: "Dejar lista la versión nueva de mapas",
    objetivoEn: hace(300),
    pendientes: [p(1, "Elegir dónde se guardan los mapas", 9101), p(2, "Escribir la guía"), p(3, "Sacar la versión")],
    integrado: [{ id: "20261221-201500-1001", proyecto: "atlas", titulo: "Los mapas se bajan sin trabar la ventana", cuando: hace(25) }],
    hecho: con(v, "uno")
      ? []
      : [
          { texto: "Publicada la 0.3.62 para Linux y Windows", cuando: hace(70) },
          { texto: con(v, "largo") ? "Pasados a palabras simples todos los avisos de error de la exportación, con su explicación y qué hacer en cada caso, en español y en inglés (commit 3400dfec, `errores.ts`)" : "Avisos de error en palabras simples", cuando: hace(95) },
          { texto: "Leído el formato viejo", cuando: hace(190) },
          { texto: "Elegido el nombre del archivo", cuando: hace(240) },
          { texto: "Armada la lista de provincias", cuando: hace(260) },
        ],
  };
}

export function tableroEstado(crudo: unknown, ahora: number, v: string | null): unknown {
  const t = crudo as { vista: { columnas: Record<string, unknown[]> } };
  if (con(v, "vacio") || con(v, "uno")) return t;
  const iso = (min: number) => new Date(ahora - min * 60_000).toISOString();
  const base = { columna: "espera-dueno", proyecto: "atlas", detalle: "", prueba: "", origen: "pa", head: null, creado: iso(30), tocado: iso(30), cerrado: null, hasta: null, opciones: [], por_defecto: null, contexto: "" };
  const largo = con(v, "largo");
  const mios = [
    { ...base, id: 9101, clave: "", tipo: "pregunta", titulo: "guardar", titulo_simple: largo ? "¿Los mapas que se bajan van a la carpeta de siempre, a una carpeta nueva por provincia o preguntamos cada vez que alguien baja uno por primera vez?" : "¿Dónde se guardan los mapas?" },
    { ...base, id: 9102, clave: "probar:atlas:linux", tipo: "prueba", titulo: "Probar atlas (Linux)", titulo_simple: "Probar atlas (Linux)", prueba: "1. [ ] Abrir un mapa en el celular", renglones: [{ texto: "Abrir un mapa en el celular", hecho: false, clave: "pa:20261221-225904-364244:p1", creado: iso(9) }] },
    ...(con(v, "doce") ? [1, 2, 3, 4, 5].map((n) => ({ ...base, id: 9110 + n, clave: `pa:20261221-225904-364244:${n}`, tipo: "pregunta", titulo: `Pregunta ${n}`, titulo_simple: `¿Dejo el paso ${n} como está en la captura?` })) : []),
  ];
  return { ...t, vista: { ...t.vista, columnas: { ...t.vista.columnas, "espera-dueno": [...mios, ...t.vista.columnas["espera-dueno"]!] } } };
}
