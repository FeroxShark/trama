// Las consultas a `opencode` (`auth list`, `models`, `providers list`). opencode 2.x, sin `--standalone`, levanta para cada una su servicio
// de fondo (`serve --service`, ~75 MB) que queda vivo al terminar; con varias a la vez, o con un HOME de prueba, se juntan varios (medido:
// 8 servidores sueltos tras una sola prueba de pantalla). Por eso van con servidor propio (muere con el comando), de a una, y la de login
// se recuerda un rato. opencode 1.x no conoce la bandera: se repite sin ella.

/** ¿El programa rechazó una bandera? */
export const banderaDesconocida = (texto: string): boolean => /unrecogni[sz]ed|unknown (flag|option|argument)|no such option/i.test(texto);

let fila: Promise<unknown> = Promise.resolve();
/** De a una: la siguiente arranca cuando terminó la anterior, ande o no. */
export function enFila<T>(f: () => Promise<T>): Promise<T> {
  const r = fila.then(f, f);
  fila = r.catch(() => {});
  return r;
}

const guardado = new Map<string, { hasta: number; valor: Promise<unknown> }>();
/** El resultado de `f` para esa clave, durante `ms`. Los pedidos a la vez comparten la consulta; una que falla no se guarda. */
export function recordar<T>(clave: string, ms: number, f: () => Promise<T>, ahora: () => number = Date.now): Promise<T> {
  const g = guardado.get(clave);
  if (g && g.hasta > ahora()) return g.valor as Promise<T>;
  const valor = f();
  guardado.set(clave, { hasta: ahora() + ms, valor });
  valor.catch(() => guardado.get(clave)?.valor === valor && guardado.delete(clave));
  return valor;
}
export const olvidarConsultas = (): void => guardado.clear();
