// El entorno con el que una prueba lanza `pa`: el del proceso sin lo que un líder o un worker de `pa` dejan puesto. Quien corre las pruebas suele ser
// un worker, y con sus PA_* (el tipo, el jefe, los turnos) una prueba da verde ahí y falla en una terminal. scripts/test.mjs también las saca, pero
// un archivo corrido a mano con `node --test` no pasa por él. Lo que la prueba necesita (PA_STATE, PA_TIPO…) lo dice ella, en `propias`.
// Sin imports de electron/: las pruebas cargan este archivo antes de fijar su HILOS_STATE o su PA_STATE, y hay módulos que los leen al cargarse.
const DE_LA_SESION = new Set(["TRAMA_LOCAL", "TRAMA_LIDER_AGY", "TRAMA_WORKERS_REMOTOS", "TRAMA_LIDER_ETIQUETA"]);

export function entornoPa(propias: Record<string, string> = {}): Record<string, string> {
  const limpio = Object.entries(process.env).filter(([k, v]) => v !== undefined && !k.startsWith("PA_") && !DE_LA_SESION.has(k)) as [string, string][];
  // sin el slice de systemd (un worker de mentira no va al de la sesión real) ni el tope por carga: con la suite entera corriendo, el segundo
  // worker de una prueba salía 75 («la PC está muy ocupada»)
  return { ...Object.fromEntries(limpio), PA_SIN_SLICE: "1", PA_CARGA_MAX: "0", PA_PRESION_MAX: "0", ...propias };
}
