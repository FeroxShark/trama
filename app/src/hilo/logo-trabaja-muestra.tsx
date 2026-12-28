// Datos inventados para la captura `lider-trabaja` (src/modo.ts): un solo trabajo, el del boceto aprobado, en cada estado.
import { useEffect, useMemo, useState } from "react";
import { MODO } from "../modo";
import { LogoTrabaja } from "./LogoTrabaja";
import type { EstadoTrabajo, RenglonTrabajo, Trabajando } from "./trabajando-tipos";

const ESTADOS: EstadoTrabajo[] = ["pensando", "leyendo", "escribiendo", "corriendo", "buscando", "mirando", "delegando", "esperando", "termino"];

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
  esperando: { renglones: [salida("salida")("¿Cuántos días guardo el carrito?")] },
  termino: { resumen: { lineas: 6, archivos: 1, comandos: 1, workers: 2 } },
};
const SEGUNDOS: Partial<Record<EstadoTrabajo, number>> = { pensando: 1, leyendo: 5, escribiendo: 11, corriendo: 23, buscando: 34, mirando: 47, delegando: 55 };

function armar(estado: EstadoTrabajo, vacio: boolean, clave: string): Trabajando {
  const base: Trabajando = { clave, estado, que: null, desde: Date.now() - (SEGUNDOS[estado] ?? 0) * 1000, renglones: [], punta: null, paginas: [], imagen: null, workers: [], resumen: null };
  const d = DATOS[estado];
  return vacio ? { ...base, que: d.que ?? null } : { ...base, ...d };
}

/** El logo del selector de modelos de la caja: de ahí sale y ahí vuelve. */
const casa = {
  get current() {
    return document.querySelector<HTMLElement>(".caja .marca-modelo .mm-logo");
  },
};

export function TrabajaMuestra() {
  const partes = useMemo(() => (MODO.variante ?? "").split("-"), []);
  const final = ESTADOS.find((e) => partes.includes(e)) ?? "escribiendo";
  const vacio = partes.includes("vacio");
  const modelo = partes.includes("gemini") ? "gemini-4-argon" : partes.includes("gpt") ? "codex:gpt-6.2-sol" : "claude-opus-5-5";
  // En la app el trabajo empieza con el chat ya dibujado. Montada en el mismo instante que el chat, los mensajes todavía miden
  // de mentira (`content-visibility`) y el seguidor del fondo puede creer que el lector subió.
  const [lista, setLista] = useState(false);
  useEffect(() => {
    const id = window.setTimeout(() => setLista(true), 500);
    return () => window.clearTimeout(id);
  }, []);
  const [datos, setDatos] = useState(() => armar(partes.includes("vuelve") ? "escribiendo" : partes.includes("rafaga") ? "pensando" : final, vacio, "a"));
  useEffect(() => {
    if (!lista) return;
    const ids: number[] = [];
    if (partes.includes("vuelve")) ids.push(window.setTimeout(() => setDatos(armar(final, vacio, "b")), 900));
    if (partes.includes("rafaga")) for (let i = 1; i <= 10; i++) ids.push(window.setTimeout(() => setDatos(armar(i === 10 ? final : ESTADOS[i % 7]!, vacio, `r${i}`)), i * 200));
    if (partes.includes("abierto")) ids.push(window.setTimeout(() => document.querySelector<HTMLButtonElement>("[data-lt-mas]")?.click(), 100));
    return () => ids.forEach((id) => window.clearTimeout(id));
  }, [partes, final, vacio, lista]);
  return !lista ? null : <LogoTrabaja datos={datos} modelo={modelo} casa={casa} />;
}
