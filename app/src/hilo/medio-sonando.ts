// Suena uno solo: el audio o video al que se le da play pausa al que estaba sonando. Aparte de Medio.tsx para que la barra
// pueda cortarlo al irse del chat (la vista se esconde sin desmontarse) sin arrastrar el reproductor.
let sonando: HTMLMediaElement | null = null;

export function tomarSonido(el: HTMLMediaElement) {
  if (sonando && sonando !== el) sonando.pause();
  sonando = el;
}

export function pausarMedios() {
  sonando?.pause();
}
