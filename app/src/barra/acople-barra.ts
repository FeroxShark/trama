import {
  CLAVE_ACOPLE,
  abrir,
  acopleClasico,
  acopleDeFabrica,
  alternarPlegado,
  cerrar,
  leerAcople,
  mover,
  redimensionar,
  zonaDe,
  type Acople,
} from "./acople-logica";

export type ParamsInicialAcople = {
  captura: string | null;
  variante: string | null;
  datosFijos: boolean;
  consumo: boolean;
  vueltaAbierta: boolean | undefined;
  ancho: number;
  storage: (clave: string) => string | null;
};

export function acopleInicialBarra(p: ParamsInicialAcople): Acople {
  if (p.datosFijos) {
    // Portada pública: columna única en la foto y sólo Contexto junto al chat en el GIF.
    if (p.variante === "portada-hero") return cerrar(acopleDeFabrica(), "mision");
    if (p.variante?.startsWith("portada-")) return cerrar(cerrar(cerrar(acopleClasico(), "chats"), "cupo"), "tablero");
    // De fábrica (columna única de 416 px y «Misión»): su captura, la de Privado y «normal»; las demás siguen con los paneles sueltos para
    // no cambiarles el lugar.
    const conMision = p.variante === "real" || p.captura === "mision" || p.captura === "privado" || p.captura === "normal";
    let a = conMision ? acopleDeFabrica() : acopleClasico();
    if (p.captura === "acople-app-tira") {
      a = cerrar(a, "contexto");
      return p.variante === "abierta" ? alternarPlegado(mover(a, "mision", "der"), "mision") : a;
    }
    if (p.captura === "acople-app-movido") a = mover(a, "contexto", "izq");
    else if (p.captura === "contexto-angosto" || ((p.captura === "contexto-auditoria" || p.captura === "contexto-prefacio-codex") && p.variante === "angosto")) a = redimensionar(mover(a, "contexto", "izq"), "izq", 320);
    else if (p.captura === "contexto-abajo") a = mover(a, "contexto", "abajo");
    else if (p.captura === "acople-cupo" && p.variante === "plegado") a = cerrar(a, "contexto");
    else if (p.captura === "acople-cupo") {
      a = alternarPlegado(a, "cupo");
      if (p.variante === "abajo") a = mover(a, "cupo", "abajo");
    } else if (p.captura === "oculta") a = cerrar(a, "chats");
    // La barra del dueño: 370 px la columna y 386 el panel de la derecha, en pantalla a letra 15 (acá van en px de letra 13).
    if (p.variante === "real") a = redimensionar(redimensionar(a, "izq", 321), "der", 335);
    if (p.variante?.endsWith("-angosta") || p.variante?.endsWith("-300")) a = redimensionar(a, "izq", p.ancho);
    // «Tablero» sólo se ve en su propia captura (abierto); en las demás se cierra para no cambiarles el lugar.
    if (conMision) {
      // nada: el acomodo de fábrica.
    } else if (p.captura === "acople-tablero") {
      a = alternarPlegado(a, "tablero");
      a = cerrar(a, "cupo");
    } else {
      a = cerrar(a, "tablero");
    }
    if (!p.consumo) {
      a = cerrar(a, "mision");
      a = cerrar(a, "contexto");
      a = cerrar(a, "cupo");
      a = cerrar(a, "tablero");
    }
    return a;
  }

  const tieneAcople = p.storage(CLAVE_ACOPLE) !== null;
  let a = leerAcople(p.storage);
  if (!tieneAcople) {
    a = p.consumo ? abrir(a, "mision") : cerrar(a, "mision");
  }
  if (p.vueltaAbierta !== undefined) {
    a = p.vueltaAbierta ? abrir(a, "chats") : cerrar(a, "chats");
  }
  return a;
}

export function chatsAbiertoEn(a: Acople): boolean {
  return zonaDe(a, "chats") !== null;
}

/** El panel de la derecha que manda el botón: «Misión» o, si alguien lo prefiere, «Contexto». */
export function contextoAbiertoEn(a: Acople): boolean {
  return zonaDe(a, "mision") !== null || zonaDe(a, "contexto") !== null;
}
