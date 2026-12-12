// electron/privado/estado.ts: la única costura de Privado que importa el resto de la app. Sin imports ni datos del chat:
// sólo si hay una bóveda abierta en este proceso y cómo pedirle que se bloquee.

let abierta = false;
let bloquear: ((motivo: string) => void) | null = null;

/** ¿Hay una bóveda abierta en este proceso? Con `true`, nada de la ventana se captura ni se anota en un registro. */
export function privadoAbierta(): boolean {
  return abierta;
}

/** La marca quien abre y cierra la bóveda (privado/manejadores.ts). */
export function marcarPrivado(v: boolean): void {
  abierta = v;
}

/** Anota quién atiende un pedido de bloqueo (uno solo: el último gana; `null` lo saca). */
export function alPedirBloqueo(fn: ((motivo: string) => void) | null): void {
  bloquear = fn;
}

/** Pide bloquear la bóveda (ventana oculta, recarga, página caída). Sin nadie anotado no hace nada, y nunca tira. */
export function pedirBloqueo(motivo: string): void {
  try {
    bloquear?.(motivo);
  } catch {
    // El pedido no puede romper a quien avisa.
  }
}
