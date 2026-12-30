// Los proyectos quietos van dentro de «Demás proyectos» (`.gl-dem`), que nace plegado: mientras lo esté, no están en la página.
//   `en`: corre una función en la página y devuelve lo que da.

/** Abre «Demás proyectos» si está plegado y espera a que se dibujen los quietos. Devuelve si hay algo ahí adentro. */
export async function abrirDemas(en) {
  for (let i = 0; i < 80; i++) {
    const como = await en(() => {
      const b = document.querySelector(".gl-dem");
      if (!b) return "no hay";
      if (b.getAttribute("aria-expanded") === "true") return document.querySelector(".gl-quietos .gl-cab") ? "abierto" : "abriendo";
      b.click();
      return "abriendo";
    });
    if (como !== "abriendo") return como === "abierto";
    await new Promise((r) => setTimeout(r, 40));
  }
  throw new Error("«Demás proyectos» no se abrió");
}

/** Abre «Demás proyectos» y todos los proyectos plegados. */
export async function desplegarCarpetas(en) {
  await abrirDemas(en);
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
