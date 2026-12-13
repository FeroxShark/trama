// Lo que cambia un Edit, por renglones: lo común al principio y al final queda como contexto; en el medio, lo que sale (−)
// y lo que entra (+). El signo va siempre: el color no alcanza. Puro.
export type Renglon = { signo: " " | "−" | "+"; texto: string };

export function diferencia(antes: string, despues: string): Renglon[] {
  const a = antes ? antes.split("\n") : [];
  const b = despues ? despues.split("\n") : [];
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  let f = 0;
  while (f < a.length - i && f < b.length - i && a[a.length - 1 - f] === b[b.length - 1 - f]) f++;
  const con = (signo: Renglon["signo"]) => (texto: string): Renglon => ({ signo, texto });
  return [
    ...a.slice(0, i).map(con(" ")),
    ...a.slice(i, a.length - f).map(con("−")),
    ...b.slice(i, b.length - f).map(con("+")),
    ...a.slice(a.length - f).map(con(" ")),
  ];
}
