// Datos inventados para la captura `lider-trabaja` (src/modo.ts): un solo trabajo, el del boceto aprobado, en cada estado.
import { useEffect, useMemo, useState } from "react";
import { escenaTecho } from "../datos/fuente";
import { MODO } from "../modo";
import { LogoTrabaja } from "./LogoTrabaja";
import { SidDelChat } from "./maquina-chat";
import { TarjetaPregunta, type PreguntaEscena } from "./Preguntas";
import { tarjetaDePregunta } from "./preguntas-logica";
import type { Senales } from "./reacciones-logica";
import type { EstadoTrabajo, RenglonTrabajo, Trabajando } from "./trabajando-tipos";

const ESTADOS: EstadoTrabajo[] = ["pensando", "leyendo", "escribiendo", "corriendo", "buscando", "mirando", "delegando", "sigue", "esperando", "termino"];

const igual = (texto: string): RenglonTrabajo => ({ k: "igual", texto });
const mas = (texto: string): RenglonTrabajo => ({ k: "mas", texto });
const salida = (k: "bien" | "mal" | "salida") => (texto: string): RenglonTrabajo => ({ k, texto });

const ARCHIVO = ["export function abrirCarrito() {", "  const carrito = []", "  dibujar(carrito)", "  return carrito", "}", "", "export function agregar(carrito, producto) {", "  carrito.push(producto)", "  dibujar(carrito)", "}", "", "export function vaciar(carrito) {", "  carrito.length = 0", "  dibujar(carrito)", "}"];
const CAMBIO: RenglonTrabajo[] = [
  igual("export function abrirCarrito() {"),
  { k: "menos", texto: "  const carrito = []" },
  mas("  const carrito = leerGuardado() ?? []"),
  igual("  dibujar(carrito)"),
  igual("  return carrito"),
  igual("}"),
  igual(""),
  igual("export function agregar(carrito, producto) {"),
  igual("  carrito.push(producto)"),
  mas("  guardar(carrito)"),
  igual("  dibujar(carrito)"),
  igual("}"),
  igual(""),
  mas("function guardar(carrito) {"),
  mas('  navegador.guardar("carrito", carrito) // un renglón muy largo, de esos que no entran a lo ancho y terminan en puntos suspensivos en cualquier pantalla'),
  mas("}"),
];
const PRUEBAS = ["abre vacío la primera vez", "guarda lo que agregaste", "vuelve con lo mismo al otro día", "suma bien el total", "saca lo que borraste", "respeta la cantidad", "avisa si algo ya no está", "se vacía al pagar"].map(salida("bien"));

const DATOS: Record<EstadoTrabajo, Partial<Trabajando>> = {
  pensando: { renglones: [salida("salida")("Primero miro dónde se guarda hoy el carrito. Si sólo vive en la pantalla, se pierde al cerrarla.")] },
  leyendo: { que: "carrito.ts", renglones: ARCHIVO.map((l, i) => igual(`${i + 1}\t${l}`)) },
  escribiendo: { que: "carrito.ts", renglones: CAMBIO, punta: 2 },
  corriendo: { que: "las pruebas", renglones: [...PRUEBAS, salida("bien")("8 pruebas, todas bien")] },
  buscando: {
    que: "en internet",
    paginas: [
      { titulo: "Guardar datos en el navegador", sitio: "developer.mozilla.org" },
      { titulo: "Cuánto espacio hay y cuánto dura", sitio: "web.dev" },
      { titulo: "Safari lo borra a los 7 días", sitio: "webkit.org" },
    ],
  },
  mirando: { que: "la captura", imagen: "/srv/demo-tienda/capturas/carrito.png", renglones: [salida("salida")("Se ve lo que habías dejado: la taza, la lámpara y la maceta.")] },
  delegando: {
    que: "a dos workers",
    workers: [
      { id: "w1", nombre: "Probarlo en el celular", modelo: "gemini-4-argon", paso: "cierra y vuelve a entrar", volvio: false, fallo: false },
      { id: "w2", nombre: "Revisar los textos", modelo: "claude-opus-5-5", paso: "dos frases más claras", volvio: true, fallo: false },
    ],
  },
  sigue: {
    que: "probando en el celular",
    pendientes: 1,
    tareas: { hechas: 2, total: 3 },
  },
  esperando: {
    renglones: [salida("salida")("¿Publico los cambios ahora?")],
    tareas: { hechas: 3, total: 3 },
    opciones: [
      { id: "si", texto: "Sí, publicar", recomendada: true },
      { id: "no", texto: "Esperar" },
    ],
  },
  termino: {
    hechos: ["Carrito guardado al volver", "Botón de pagar arreglado", "Probado en el celular sin fallas"],
    resumen: { lineas: 6, archivos: 1, comandos: 1, workers: 2 },
  },
};
const SEGUNDOS: Partial<Record<EstadoTrabajo, number>> = { pensando: 1, leyendo: 5, escribiendo: 11, corriendo: 23, buscando: 34, mirando: 47, delegando: 55 };

const MUCHOS: Partial<Record<EstadoTrabajo, Partial<Trabajando>>> = {
  buscando: { paginas: Array.from({ length: 10 }, (_, i) => ({ titulo: `Resultado ${i + 1}: cuánto dura lo que se guarda en el navegador y cuándo se borra solo`, sitio: "developer.mozilla.org" })) },
  delegando: {
    que: "a diez workers",
    workers: Array.from({ length: 10 }, (_, i) => ({ id: `m${i}`, nombre: `Probar la tienda en el teléfono número ${i + 1} con conexión lenta`, modelo: i % 2 ? "claude-opus-5-5" : "gemini-4-argon", paso: "cierra y vuelve a entrar con el carrito lleno", volvio: i === 1, fallo: i === 2 })),
  },
};

export type OpcionesMuestra = { vacio?: boolean; muchos?: boolean; clave?: string; modelo?: string; con?: Partial<Trabajando>; senales?: Senales; /** El volumen que «oye». */ nivel?: number; /** Muestra una pregunta real adentro de «Te necesita» (para prueba-reposo). */ pregunta?: boolean };

function armar(estado: EstadoTrabajo, o: OpcionesMuestra = {}): Trabajando {
  const seg = SEGUNDOS[estado] ?? 0;
  const base: Trabajando = { clave: o.clave ?? "a", estado, que: null, desde: Date.now() - seg * 1000, renglones: [], punta: null, paginas: [], imagen: null, workers: [], resumen: null };
  const d = DATOS[estado];
  return o.vacio ? { ...base, que: d.que ?? null } : { ...base, ...d, ...(o.muchos ? MUCHOS[estado] : null), ...o.con };
}

/** El logo del selector de modelos de la caja: de ahí sale y ahí vuelve. */
const casa = {
  get current() {
    return document.querySelector<HTMLElement>(".caja .marca-modelo .mm-logo");
  },
};

const tocar = (sel: string) => document.querySelector<HTMLButtonElement>(sel)?.click();

/** `escucha`: lo que el chat dice de la persona (dictando, escribiendo): la caja de la captura es la de verdad. */
export function TrabajaMuestra({ sid, escucha = null }: { sid: string; escucha?: Senales["escucha"] }) {
  const partes = useMemo(() => (MODO.variante ?? "").split("-"), []);
  const final = ESTADOS.find((e) => partes.includes(e)) ?? "escribiendo";
  const deEntrada = partes.includes("entrada");
  const modeloBase = partes.includes("agy") ? "agy:claude-opus-5-5" : partes.includes("gemini") ? "gemini-4-argon" : partes.includes("gpt") ? "codex:gpt-6.2-sol" : "claude-opus-5-5";
  const [modelo, setModelo] = useState(modeloBase);
  // Como en la app: el chat ya está dibujado y el trabajo empieza después, así se ve crecer el panel.
  // Con `entrada` arranca ya trabajando, como al volver a un chat en marcha.
  const [datos, setDatos] = useState<Trabajando | null>(() => (deEntrada ? armar(final, { vacio: partes.includes("vacio"), muchos: partes.includes("muchos"), clave: "a" }) : null));
  const [preguntaPanel, setPreguntaPanel] = useState<PreguntaEscena | null>(null);
  const [oye, setOye] = useState<{ senales: Senales | null; nivel: () => number | null }>({ senales: null, nivel: () => null });
  useEffect(() => {
    escenaTecho(sid);
    const o = { vacio: partes.includes("vacio"), muchos: partes.includes("muchos") };
    const ids: number[] = [];
    const luego = (ms: number, f: () => void) => ids.push(window.setTimeout(f, ms));
    const poner = (ms: number, e: EstadoTrabajo, clave: string) => luego(500 + ms, () => setDatos(armar(e, { ...o, clave })));
    if (!deEntrada) poner(0, partes.includes("vuelve") ? "escribiendo" : partes.includes("rafaga") ? "pensando" : final, "a");
    if (partes.includes("vuelve")) poner(900, final, "b");
    if (partes.includes("rafaga")) for (let i = 1; i <= 10; i++) poner(i * 200, i === 10 ? final : ESTADOS[i % 7]!, `r${i}`);
    if (partes.includes("abierto")) luego(700, () => tocar("[data-lt-mas]"));
    if (partes.includes("plegado")) luego(700, () => tocar('[data-lt-plegar][aria-expanded="true"]'));
    // scripts/prueba-escena-trabaja.mjs maneja el turno desde acá.
    (globalThis as { __trabaja?: (e: EstadoTrabajo | null, o?: OpcionesMuestra) => void }).__trabaja = (e, o) => {
      if (o?.modelo) setModelo(o.modelo);
      // Sube y baja como una voz.
      let vez = 0;
      setOye({ senales: o?.senales ?? null, nivel: () => (o?.nivel === undefined ? null : o.nivel * [0.3, 1, 0.6, 0.9][vez++ % 4]!) });
      if (o?.pregunta && e === "esperando") {
        const t = tarjetaDePregunta("muestra", {
          question: "¿Dónde va el botón de enviar?",
          header: "",
          multiSelect: false,
          options: [
            { label: "Abajo (Recommended)", description: "" },
            { label: "En la barra", description: "" },
          ],
        }, 0);
        setPreguntaPanel({
          clave: o.clave ?? t.clave,
          titulo: t.pregunta,
          total: 1,
          nodo: <TarjetaPregunta t={t} n={1} total={1} plegada={false} compacta enEscena alPlegar={() => {}} elegidas={[]} ocupada={false} alElegir={() => {}} campo={{ escribir: () => {} }} />,
        });
      } else {
        setPreguntaPanel(null);
      }
      setDatos(e && armar(e, { clave: e, ...o }));
    };
    return () => ids.forEach((id) => window.clearTimeout(id));
  }, [partes, final, deEntrada, sid]);
  const senales = useMemo(() => oye.senales ?? (escucha && { novedad: Date.now(), ritmo: null, escucha }), [oye.senales, escucha]);
  return (
    <SidDelChat.Provider value={sid}>
      <LogoTrabaja datos={datos} deEntrada={deEntrada} preguntaPanel={preguntaPanel} senales={senales} nivel={oye.nivel} modelo={modelo} casa={casa} alAbrirWorker={(id) => ((globalThis as { __abrio?: string }).__abrio = id)} />
    </SidDelChat.Provider>
  );
}
