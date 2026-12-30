// Abrir un chat no lleva animación propia: en la computadora cambia en el acto y en el celular la lista y el chat se deslizan juntos
// (index.css, `.app > .hilo`). Hubo una, «se abre» (0.4.23): el renglón crecía hasta ser el chat. Se sacó porque el chat se arma en el mismo
// momento en que tenía que moverse: se perdían cuadros, y quedaban huecos negros, el chat encimado con la lista y el título suelto en el
// medio. Lo cuidan tests/abrir-chat.test.ts y scripts/prueba-abrir-chat.mjs.

/** El que volvió a la lista fue el dedo, deslizando. Ya no hay animación que frenar: queda para quien la llama (Barra.tsx). */
export function volverSinAnimar() {}
