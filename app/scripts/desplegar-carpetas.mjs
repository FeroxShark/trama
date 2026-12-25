// Abre todos los proyectos plegados de la lista, de a uno. En la computadora, tocar uno quieto abre su menú al costado
// (`src/barra/MenuProyecto.tsx`): ahí lo despliega «Ver todos los chats». En el teléfono, tocarlo lo despliega directo.
//   `en`: corre una función en la página y devuelve lo que da.
export async function desplegarCarpetas(en) {
  for (let i = 0; i < 80; i++) {
    const quedan = await en(() => {
      const b = document.querySelector(".mp-todos") ?? document.querySelector(`.gl-cab[aria-expanded="false"]`);
      b?.click();
      return !!b;
    });
    if (!quedan) return;
    await new Promise((r) => setTimeout(r, 40));
  }
  throw new Error("quedaron proyectos plegados en la lista");
}
