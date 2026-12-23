// «Ver en el Registro» (el pie del renglón del chat): qué proyecto hay que mostrar desplegado. Aparte de Registro.tsx, que va en un
// chunk que se carga al abrirlo: la barra escucha para abrir el panel y la pantalla toma el pedido cuando ya tiene datos.
let pedido: string | null = null;
const oyentes = new Set<() => void>();

/** `proyecto`: el slug (o el nombre) que trae el renglón. */
export function verEnRegistro(proyecto: string) {
  pedido = proyecto;
  for (const f of oyentes) f();
}
export const proyectoPedido = () => pedido;
export function pedidoAtendido() {
  pedido = null;
}
export function alPedirRegistro(fn: () => void): () => void {
  oyentes.add(fn);
  return () => void oyentes.delete(fn);
}

/** El proyecto pedido entre los del registro, por slug o nombre sin distinguir mayúsculas. */
export function hallarPedido<T extends { slug: string; nombre: string }>(proyectos: readonly T[], pedido: string): T | undefined {
  const k = pedido.toLowerCase();
  return proyectos.find((p) => p.slug.toLowerCase() === k) ?? proyectos.find((p) => p.nombre.toLowerCase() === k);
}
