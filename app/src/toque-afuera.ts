// Con el dedo, tocar afuera de un menú lo cierra al apoyar (`pointerdown`) y, al levantar, el navegador manda el clic a lo que
// quedó debajo: abría un chat sin querer. `soloCierra` se come ese clic (y el foco que lo antecede). Con el mouse no hace nada.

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
    removeEventListener("mousedown", comer, true);
    removeEventListener("click", comer, true);
    removeEventListener("pointercancel", quitar, true);
    removeEventListener("pointerdown", quitar, true);
    soltar = null;
  };
  addEventListener("mousedown", comer, true);
  addEventListener("click", comer, true);
  addEventListener("pointercancel", quitar, true);
  addEventListener("pointerdown", quitar, true);
  soltar = quitar;
}
