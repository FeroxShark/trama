// Inventario del celular: cada función de la lista, el chat y «Misión», con dónde estaba antes del estilo nuevo y dónde queda. Las marcas salen del
// código (las de `main` y las de lo que el estilo suma): si una desaparece o se mueve, esto falla y hay que actualizar la fila a conciencia.
// El dibujo y los blancos para el dedo los miran `scripts/prueba-celular.mjs` y `prueba-filos.mjs`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src");

/** `[función, dónde estaba, dónde queda, [archivo en src/, texto que la sostiene]…]`. */
type Fila = readonly [string, string, string, ...(readonly [string, string])[]];
const IGUAL = "igual";

const INVENTARIO: Record<string, readonly Fila[]> = {
  lista: [
    ["Contador «Te necesita» (filtra)", "cabecera de la lista", IGUAL, ["barra/riel-lista-logica.ts", '"necesita"'], ["barra/Riel.tsx", "riel.res.necesita"]],
    ["Contador «Corriendo» (filtra)", "cabecera de la lista", IGUAL, ["barra/Riel.tsx", "riel.res.corriendo"]],
    ["Contador «Para integrar» (filtra)", "cabecera de la lista", IGUAL, ["barra/Riel.tsx", "riel.res.integrar"]],
    ["«Todo» (quita los filtros)", "tira de proyectos", IGUAL, ["barra/Riel.tsx", "riel-todos"]],
    ["Filtrar por proyecto, con su marca de estado", "tira de proyectos", IGUAL, ["barra/Riel.tsx", "riel.aria"], ["barra/Riel.tsx", "riel-mk"]],
    ["Menú de un proyecto", "mantener apretada su ficha", IGUAL, ["barra/Riel.tsx", "onContextMenu={(e) => alMenu"]],
    ["Buscar chats", "buscador", IGUAL, ["barra/Barra.tsx", "barra.buscarAria"]],
    ["Memoria", "al lado del buscador", IGUAL, ["barra/Barra.tsx", "<BotonMemoria"]],
    ["Chat nuevo", "al lado del buscador", IGUAL, ["barra/Barra.tsx", 'data-guia="nueva"']],
    ["Historial de chats", "renglón del primer título", IGUAL, ["barra/Barra.tsx", "historial-abrir"]],
    ["Orden de la lista y limpiar chats", "renglón del primer título", "al lado del buscador", ["barra/Barra.tsx", 'data-guia="limpiar-chats"'], ["barra/Barra.tsx", "limpiar.menu"]],
    ["«Calientes»: tiempo de caché", "isla de arriba", IGUAL, ["barra/Calientes.tsx", "cal-queda"]],
    ["«Calientes»: plegar los workers de un chat", "isla de arriba", IGUAL, ["barra/Calientes.tsx", "cal-wtog"]],
    ["Grupos por proyecto que se pliegan", "lista", "igual, con lo caliente siempre a la vista", ["barra/ListaGrupos.tsx", "gl-cab"]],
    ["Marca de chat manejado desde el celular", "fila del chat", IGUAL, ["barra/ListaPlana.tsx", "lider.celular"]],
    ["Menú de un chat (mover, archivar…)", "mantener apretada la fila", IGUAL, ["barra/Barra.tsx", "onContextMenu={abrirMenu}"], ["barra/Barra.tsx", "menu.moverAuto"]],
    ["Botones del pie: Tablero (con cuántos esperan)", "pie", IGUAL, ["barra/Barra.tsx", 'n={cual === "tablero" ? esperan : 0}']],
    ["«Más»: Ramas, Estadísticas, Privado", "pie", IGUAL, ["barra/Barra.tsx", 'data-panel="mas"']],
    ["Ajustes", "pie", IGUAL, ["barra/Barra.tsx", 'panel="ajustes"']],
    ["Cupos de cada motor", "lista", IGUAL, ["barra/Barra.tsx", "<CuposRiel"]],
    ["Avisos (actualización, novedades)", "logo de arriba", IGUAL, ["barra/Riel.tsx", "riel.av.ver"]],
    ["Deslizar entre la lista y el chat", "gesto en toda la pantalla", "igual, y además hasta «Misión»", ["barra/Barra.tsx", "alMostrarChat:"], ["barra/Barra.tsx", "alMostrarMision:"]],
    ["Atrás del teléfono", "cierra el chat", "igual; antes cierra la hoja y «Misión»", ["barra/Barra.tsx", "useAtras("], ["barra/Barra.tsx", "useAtrasHoja("]],
  ],
  chat: [
    ["Volver a la lista, con cuántos otros esperan", "flecha de la cabecera", "igual, más el número", ["hilo/Vista.tsx", "<Lado "], ["hilo/Lado.tsx", "lado-n"]],
    ["Título, proyecto y máquina", "cabecera", IGUAL, ["hilo/Vista.tsx", "cab-proy"], ["hilo/Vista.tsx", "<MaquinaMigas"]],
    ["Modelo y esfuerzo", "cabecera", "segundo renglón de la cabecera", ["hilo/Vista.tsx", "<CabeceraModelo"]],
    ["Estado: «Trabajando» y «Te espera»", "cabecera", IGUAL, ["hilo/Vista.tsx", "<ChipEspera"], ["hilo/Vista.tsx", "<PildoraTrabajando"]],
    ["Contexto (anillo)", "cabecera", IGUAL, ["hilo/Vista.tsx", "<ResumenLiderCab"]],
    ["«Cómo va»", "«⋯» y la tira de workers", IGUAL, ["hilo/MasCabecera.tsx", "abrirEstado(l.id)"], ["hilo/EstadoChat.tsx", "EstadoCelular"]],
    ["Dormir", "«⋯»", IGUAL, ["hilo/MasCabecera.tsx", "abrirDormir(l.id)"]],
    ["Flujo", "«⋯»", IGUAL, ["hilo/MasCabecera.tsx", 'clave: "flujo"']],
    ["Archivar y cerrar el líder", "«⋯»", IGUAL, ["hilo/MasCabecera.tsx", 'clave: "archivar"'], ["hilo/MasCabecera.tsx", "lider.cerrar"]],
    ["Caché y dónde corre", "«⋯»", IGUAL, ["hilo/MasCabecera.tsx", "wk.infoCache"], ["hilo/MasCabecera.tsx", "cab.corre"]],
    ["Permisos y planes (aprobar, negar, revisar)", "tarjetas arriba de la caja", "hoja desde abajo, con píldora para reabrirla", ["hilo/Lider.tsx", "<PedidosCelular"], ["hilo/Lider.tsx", "plan.revisar"]],
    ["Preguntas del líder", "tarjetas arriba de la caja", "el logo trae la pregunta arriba de la caja, plegable a un renglón", ["hilo/Lider.tsx", "preguntaPanel"], ["hilo/LogoTrabaja.tsx", "PanelNecesita"]],
    ["Claves de sudo", "tarjetas arriba de la caja", IGUAL, ["hilo/Lider.tsx", "<TarjetasSudo"]],
    ["Botones de un mensaje", "al tocarlo", IGUAL, ["hilo/Lider.tsx", "onClick={tocarMensaje}"]],
    ["Ver la lista o «Misión» desde el borde", "no estaba", "filos a los costados", ["hilo/Vista.tsx", "<Filos "]],
  ],
  mision: [
    ["Abrir y cerrar «Misión»", "botón de la cabecera y flecha", "igual, y además deslizando", ["paneles/PanelMision.tsx", "mision.ocultar"], ["paneles/PanelMision.tsx", "comun.alChat"]],
    ["Responder lo que espera", "resumen y «Te toca»", IGUAL, ["paneles/PanelMision.tsx", "ms-responder"]],
    ["Ver el Tablero", "«Te toca»", IGUAL, ["paneles/PanelMision.tsx", "alVerTablero"]],
    ["Objetivo y tareas (hechas, esperan, faltan)", "cuerpo", IGUAL, ["paneles/PanelMision.tsx", "ms-objetivo"], ["paneles/PanelMision.tsx", "mision.tareas.aria"]],
    ["Ver y deshacer una tarea", "cada tarea", IGUAL, ["paneles/PanelMision.tsx", "mision.verDe"], ["paneles/PanelMision.tsx", "data-armado="]],
    ["Workers en marcha (cuántos y lista)", "sección del equipo", IGUAL, ["paneles/PanelMision.tsx", "ms-workers"], ["paneles/PanelMision.tsx", "ms-lista-workers"]],
    ["Imágenes del chat y carpeta", "sección de imágenes", IGUAL, ["paneles/PanelMision.tsx", "ms-imagenes-pie"], ["paneles/PanelMision.tsx", "carpetaAbrir"]],
    ["Cupo", "abajo", IGUAL, ["paneles/PanelMision.tsx", "ms-cupo"]],
  ],
};

const leidos = new Map<string, string>();
const leer = (f: string) => leidos.get(f) ?? leidos.set(f, readFileSync(path.join(SRC, f), "utf8")).get(f)!;

for (const [zona, filas] of Object.entries(INVENTARIO))
  test(`en el celular no falta ninguna función: ${zona}`, () => {
    const faltan = filas.flatMap(([funcion, , , ...marcas]) => marcas.filter(([f, m]) => !leer(f).includes(m)).map(([f, m]) => `${funcion}: falta «${m}» en ${f}`));
    assert.deepEqual(faltan, []);
  });
