export function crearBloqueo({ inactividadMs, topeTurnoMs, bloquear }: {
  inactividadMs: number;
  topeTurnoMs: number;
  bloquear: (motivo: string) => void;
}) {
  let inactividad: ReturnType<typeof setTimeout> | undefined;
  let tope: ReturnType<typeof setTimeout> | undefined;
  let enTurno = false;
  let parado = false;
  let pendiente: string | undefined;

  function parar() {
    parado = true;
    clearTimeout(inactividad);
    clearTimeout(tope);
  }

  function ejecutar(motivo: string) {
    parar();
    bloquear(motivo);
  }

  function pedir(motivo: string) {
    if (parado || pendiente !== undefined) return;
    if (!enTurno) {
      ejecutar(motivo);
      return;
    }

    pendiente = motivo;
    clearTimeout(inactividad);
    tope = setTimeout(() => ejecutar("tope"), topeTurnoMs);
  }

  function tocar() {
    if (parado || pendiente !== undefined) return;
    clearTimeout(inactividad);
    inactividad = setTimeout(() => pedir("inactividad"), inactividadMs);
  }

  tocar();
  return {
    tocar, pedir, parar,
    turnoEmpieza() { enTurno = true; },
    turnoTermina() {
      enTurno = false;
      if (!parado && pendiente !== undefined) ejecutar(pendiente);
    },
  };
}
