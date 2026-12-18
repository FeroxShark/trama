// Con el dedo, tocar afuera de un menú lo cierra al apoyar (`pointerdown`) y, al levantar, el navegador manda el clic a lo que
// quedó debajo: abría un chat sin querer. `soloCierra` se come ese clic (y el foco que lo antecede). Con el mouse no hace nada.

/** Con objeto y no con `true`: Node 22 (el de las pruebas del CI) ignora el `true` al quitar y la trampa quedaba puesta. */
const CAPTURA = { capture: true };

/** El quitar de la trampa puesta, si hay una. */
let soltar: (() => void) | null = null;

/** Lo llama el «tocar afuera» de un menú cuando cierra: ese toque ya hizo lo suyo y no activa nada más. */
export function soloCierra(e: Event) {
  if ((e as PointerEvent).pointerType !== "touch") return;
  soltar?.();
  const comer = (x: Event) => {
    // Un clic del teclado o de `el.click()` (detail 0) no es de este toque.
    if (x.type === "click" && (x as MouseEvent).detail === 0) return;
    x.preventDefault();
    x.stopImmediatePropagation();
    if (x.type === "click") quitar();
  };
  // Si se arrastró (no hay clic) o no llegó, la trampa se va: con el gesto cancelado o con el próximo toque.
  const quitar = () => {
    removeEventListener("mousedown", comer, CAPTURA);
    removeEventListener("click", comer, CAPTURA);
    removeEventListener("pointercancel", quitar, CAPTURA);
    removeEventListener("pointerdown", quitar, CAPTURA);
    soltar = null;
  };
  addEventListener("mousedown", comer, CAPTURA);
  addEventListener("click", comer, CAPTURA);
  addEventListener("pointercancel", quitar, CAPTURA);
  addEventListener("pointerdown", quitar, CAPTURA);
  soltar = quitar;
}
