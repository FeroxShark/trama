// Datos inventados para la captura `recorrido` (src/modo.ts) y scripts/prueba-recorrido.mjs: tres chats que preguntan y uno que
// sigue trabajando, armados con `armarPasos` como los reales. Lo que sale por las acciones queda en `window.__recorrido`.
// `HILOS_VARIANTE`: respuesta (escribiendo «rojo» en Otro) | destino (todo contestado y los dos caminos abiertos) | al-dia.
import { useState } from "react";
import { useAngosto } from "../angosto";
import type { Lider } from "../datos/contrato";
import { ponerBorrador } from "../hilo/borradores";
import { idioma } from "../i18n";
import { useIdioma } from "../i18n/react";
import { MODO } from "../modo";
import { MarcaModelo } from "../ui/MarcaModelo";
import type { ProyectoDestino } from "./destino";
import { armarPasos } from "./pasos";
import { CLAVE_PEDIDO } from "./Pedido";
import { Recorrido, type PropsRecorrido } from "./Recorrido";
import { claveOtro } from "./Respuesta";

const AHORA = 1_800_000_000_000;
const en = () => idioma() === "en";

// Las imágenes, dibujadas: la tienda de antes (tabla y formulario) y la de ahora.
const svg = (cuerpo: string) => `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 460 620" width="920" height="1240" font-family="IBM Plex Sans, sans-serif">${cuerpo}</svg>`)}`;
const txt = (x: number, y: number, t: string, tam = 14, color = "#1a1d22", extra = "") => `<text x="${x}" y="${y}" font-size="${tam}" fill="${color}" ${extra}>${t}</text>`;
const caja = (x: number, y: number, w: number, h: number, color: string, r = 0, extra = "") => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${color}" ${extra}/>`;
const boton = (color: string) => `${caja(250, 330, 186, 46, color, 9)}${txt(343, 359, "Pagar", 16, "#fff", 'text-anchor="middle" font-weight="600"')}`;

const antes = svg(
  `${caja(0, 0, 460, 620, "#fff")}${caja(0, 0, 460, 62, "#8d1f2d")}${txt(14, 30, "MI TIENDA ONLINE", 22, "#fff", 'font-family="serif" font-weight="700"')}${txt(14, 50, "Iluminacion y regaleria en gral.", 12, "#fff", 'font-family="serif" font-style="italic"')}` +
    `${caja(0, 62, 460, 28, "#dcd6c8")}${txt(14, 81, "Inicio   Productos   Ofertas   Contacto", 12, "#0000cc", 'font-family="serif"')}${txt(14, 122, "Carrito de compras", 17, "#111", 'font-family="serif" font-weight="700"')}` +
    ["Producto", "LAMP COLG TERRACOTA", "VELADOR CAMPANA AMAR", "LAMP GLOBO MESA"].map((p, i) => `${caja(14, 138 + i * 30, 432, 30, i ? "#fff" : "#e6e1d4", 0, 'stroke="#999"')}${txt(22, 158 + i * 30, p, 12, "#111", 'font-family="serif"')}${txt(380, 158 + i * 30, i ? "38000.00" : "Precio", 12, "#111", 'font-family="serif"')}`).join("") +
    `${caja(14, 274, 432, 30, "#fff6b8", 0, 'stroke="#c9b84c"')}${txt(22, 294, "ATENCION: para ver el total complete el formulario.", 12, "#111", 'font-family="serif"')}` +
    ["Provincia:", "Localidad:", "Cod. postal:", "Domicilio:", "Telefono:", "E-mail:"].map((p, i) => `${txt(14, 340 + i * 36, p, 12, "#111", 'font-family="serif"')}${caja(130, 322 + i * 36, 316, 26, "#fff", 0, 'stroke="#555" stroke-width="2"')}`).join(""),
);
const producto = (y: number, color: string, nombre: string, precio: string) => `${caja(22, y, 84, 84, color, 8)}<circle cx="64" cy="${y + 40}" r="22" fill="#fbf3df"/>${txt(118, y + 30, nombre, 13, "#1a1d22", 'font-weight="600"')}${txt(118, y + 66, precio, 13, "#1a1d22", 'font-weight="600"')}`;
const ahoraCon = (color: string) =>
  svg(
    `${caja(0, 0, 460, 620, "#eef0f4")}${txt(22, 36, "candil", 17, "#1a1d22", 'font-weight="700"')}${txt(22, 92, "Tu carrito", 28, "#1a1d22", 'font-weight="700"')}` +
      `${producto(114, "#c96449", "Colgante terracota", "$ 38.000")}${producto(212, "#2d5d62", "Velador campana", "$ 49.000")}${producto(310, "#d7a339", "Globo de mesa", "$ 31.000")}` +
      `${txt(250, 140, "Productos", 12, "#5b616b")}${txt(436, 140, "$ 118.000", 12, "#5b616b", 'text-anchor="end"')}${txt(250, 164, "Envío", 12, "#5b616b")}${txt(436, 164, "$ 6.200", 12, "#5b616b", 'text-anchor="end"')}${txt(250, 214, "Total", 13)}${txt(250, 258, "$ 124.200", 32, "#1a1d22", 'font-weight="700"')}` +
      boton(color).replaceAll('y="330"', 'y="286"').replaceAll('y="359"', 'y="315"'),
  );
// Las mismas dos, de teléfono.
const svgCel = (cuerpo: string) => `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 330 820" width="990" height="2460" font-family="IBM Plex Sans, sans-serif">${cuerpo}</svg>`)}`;
const antesCel = svgCel(
  `${caja(0, 0, 330, 820, "#fff")}${caja(0, 0, 330, 66, "#8d1f2d")}${txt(14, 32, "MI TIENDA ONLINE", 21, "#fff", 'font-family="serif" font-weight="700"')}${txt(14, 52, "Iluminacion y regaleria en gral.", 12, "#fff", 'font-family="serif" font-style="italic"')}` +
    `${caja(0, 66, 330, 30, "#dcd6c8")}${txt(14, 86, "Inicio   Productos   Ofertas", 12, "#0000cc", 'font-family="serif"')}${txt(14, 128, "Carrito de compras", 18, "#111", 'font-family="serif" font-weight="700"')}` +
    ["Producto", "LAMP COLG TERRACOTA", "VELADOR CAMPANA AMAR", "LAMP GLOBO MESA"].map((p, i) => `${caja(14, 144 + i * 32, 302, 32, i ? "#fff" : "#e6e1d4", 0, 'stroke="#999"')}${txt(22, 165 + i * 32, p, 12, "#111", 'font-family="serif"')}${txt(260, 165 + i * 32, i ? "38000.00" : "Precio", 12, "#111", 'font-family="serif"')}`).join("") +
    `${caja(14, 290, 302, 44, "#fff6b8", 0, 'stroke="#c9b84c"')}${txt(22, 309, "ATENCION: para ver el total", 12, "#111", 'font-family="serif"')}${txt(22, 325, "complete el formulario.", 12, "#111", 'font-family="serif"')}` +
    ["Provincia:", "Localidad:", "Cod. postal:", "Domicilio:", "Telefono:", "E-mail:", "Mensaje:"].map((p, i) => `${txt(14, 368 + i * 38, p, 12, "#111", 'font-family="serif"')}${caja(110, 350 + i * 38, 206, 28, "#fff", 0, 'stroke="#555" stroke-width="2"')}`).join(""),
);
const ahoraCel = svgCel(
  `${caja(0, 0, 330, 820, "#eef0f4")}${txt(18, 36, "candil", 17, "#1a1d22", 'font-weight="700"')}${txt(18, 90, "Tu carrito", 28, "#1a1d22", 'font-weight="700"')}` +
    `${producto(110, "#c96449", "Colgante terracota", "$ 38.000")}${producto(204, "#2d5d62", "Velador campana", "$ 49.000")}${producto(298, "#d7a339", "Globo de mesa", "$ 31.000")}` +
    `${txt(22, 420, "Envío", 13, "#5b616b")}${txt(308, 420, "$ 6.200", 13, "#5b616b", 'text-anchor="end"')}${txt(22, 456, "Total", 14)}${txt(22, 498, "$ 124.200", 34, "#1a1d22", 'font-weight="700"')}` +
    `${caja(22, 520, 286, 56, "#2459d6", 11)}${txt(165, 554, "Pagar", 17, "#fff", 'text-anchor="middle" font-weight="600"')}`,
);
const miniatura = (color: string) => `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 130" width="320" height="260" font-family="IBM Plex Sans, sans-serif">${caja(0, 0, 160, 130, "#eef0f4")}${caja(16, 44, 150, 42, color, 9)}${txt(92, 70, "Pagar", 15, "#fff", 'text-anchor="middle" font-weight="600"')}</svg>`)}`;
const IMAGENES_CEL: Record<string, string> = { antes: antesCel, ahora: ahoraCel };
const IMAGENES: Record<string, string> = { antes, ahora: ahoraCon("#2459d6"), azul: miniatura("#2459d6"), negro: miniatura("#13151a") };
const foto = (ruta: string) => ({ ruta, ancho: 920, alto: 1240 });

function chat(id: string, nombre: string, proyecto: string, hace: number, mas: Partial<Lider> = {}): Lider {
  return { id, nombre, proyecto, titulo: "Opus 5.6", actividad: (AHORA - hace) / 1000, creado: (AHORA - hace) / 1000 - 600, cache_ttl_s: null, cache_vence: null, origen: "app", pid: null, vivo: true, ocupado: false, modelo: "claude-opus-5-6", effort: "high", ...mas };
}

function datos() {
  const pregunta = (hace: number) => ({ espera: { motivo: "pregunta" as const, desde: AHORA - hace } });
  const chats = [
    chat("carrito", en() ? "new cart" : "carrito nuevo", "demo-tienda", 60_000, pregunta(60_000)),
    chat("luces", en() ? "lights" : "luces", "panel-casa", 120_000, { ...pregunta(120_000), effort: "medium" }),
    chat("alfa", en() ? "simulated trading bot" : "bot de trading simulado", "alfa", 180_000, pregunta(180_000)),
    chat("trama", en() ? "chat bar polish" : "mejoras barra de chat", "trama", 1000, { ocupado: true }),
  ];
  const op = (id: string, etiqueta: string, sugerida = false, conFoto = "") => ({ id, etiqueta, detalle: "", sugerida, ...(conFoto ? { foto: foto(conFoto) } : {}) });
  const tarjeta = (clave: string, texto: string, opciones: ReturnType<typeof op>[]) => [{ clave, origen: "modelo" as const, pregunta: texto, contexto: "", opciones, varias: false }];
  const recorrido = armarPasos({
    lideres: chats,
    preguntas: en()
      ? {
          carrito: tarjeta("c#0", "What color should the pay button be?", [op("azul", "Blue", true, "azul"), op("negro", "Black", false, "negro")]),
          luces: tarjeta("l#0", "Should it retry three times and tell you if it can't?", [op("si", "Yes, do it", true), op("no", "Leave it as is")]),
          alfa: tarjeta("a#0", "Keep it running another month before changing anything?", [op("si", "Yes, another month", true), op("no", "No, stop here")]),
        }
      : {
          carrito: tarjeta("c#0", "¿De qué color va el botón de pagar?", [op("azul", "Azul", true, "azul"), op("negro", "Negro", false, "negro")]),
          luces: tarjeta("l#0", "¿Hago que pruebe tres veces y te avise si no puede?", [op("si", "Sí, hacelo", true), op("no", "Dejalo como está")]),
          alfa: tarjeta("a#0", "¿Lo dejo otro mes antes de cambiarle algo?", [op("si", "Sí, otro mes", true), op("no", "No, pará acá")]),
        },
    ultimos: {
      carrito: { frase: en() ? "The new cart is ready. Before you had to fill in a form; now the total shows right away." : "El carrito nuevo quedó listo. Antes pedía un formulario; ahora se ve el total sin completar nada.", fotos: [foto("antes"), foto("ahora")] },
      luces: { frase: en() ? "The living room light didn't turn on at 7 pm. The plug didn't answer and nobody told you." : "La luz del living no se prendió a las 19. El enchufe no contestó y nadie te avisó." },
      alfa: { frase: en() ? "The bot ended the month with a gain. 30 days with pretend money; its worst day lost 0.8%." : "El bot terminó el mes en ganancia. En 30 días y con plata de mentira; su peor día perdió 0,8 %." },
    },
    vistoHasta: 0,
    ahora: AHORA,
  });
  const proyectos: ProyectoDestino[] = ["demo-tienda", "panel-casa", "alfa", "trama", "ideas", "shell", "dominio"].map((slug) => ({ slug, ruta: `/proyectos/${slug}`, nombre: slug }));
  return { ...recorrido, chats, proyectos };
}

type Registro = { respuestas: [string, string][]; pedidos: [unknown, string][]; abiertos: string[]; salteos: number };
const registro: Registro = { respuestas: [], pedidos: [], abiertos: [], salteos: 0 };
const acciones = {
  alResponder: (p: { id: string }, texto: string) => void registro.respuestas.push([p.id, texto]),
  alPedir: (destino: unknown, texto: string) => void registro.pedidos.push([destino, texto]),
  alAbrir: (sid: string) => void registro.abiertos.push(sid),
  alSaltear: () => void registro.salteos++,
};
(window as unknown as { __recorrido: Registro }).__recorrido = registro;

/** El estado forzado de cada variante de la captura. */
function arranque(): PropsRecorrido["inicial"] {
  const v = MODO.captura === "recorrido" ? MODO.variante : null;
  if (v === "respuesta") ponerBorrador(claveOtro("carrito"), { texto: en() ? "red" : "rojo" });
  if (v !== "destino" && v !== "al-dia") return undefined;
  const contestados = en() ? { carrito: "red", luces: "Yes, do it", alfa: "Yes, another month" } : { carrito: "rojo", luces: "Sí, hacelo", alfa: "Sí, otro mes" };
  if (v === "al-dia") return { paso: "fin", contestados };
  ponerBorrador(CLAVE_PEDIDO, { texto: en() ? "make the cart remember what you left when you come back" : "que el carrito se acuerde de lo que dejaste cuando volvés" });
  return { paso: "fin", contestados, vista: "grande" };
}

export function Muestra() {
  useIdioma();
  const angosto = useAngosto();
  const [inicial] = useState(arranque);
  const d = datos();
  return (
    <div className="rc-muestra">
      <aside aria-hidden="true" />
      <main>
        <Recorrido
          key={idioma()}
          {...d}
          {...acciones}
          inicial={inicial}
          srcDe={(f) => (angosto ? IMAGENES_CEL[f.ruta] : undefined) ?? IMAGENES[f.ruta] ?? null}
          maquinaDe={() => "PC"}
          herramientas={<MarcaModelo modelo="claude-opus-5-6" effort="high" tam="compacto" tip={false} />}
        />
      </main>
      <aside aria-hidden="true" />
    </div>
  );
}
