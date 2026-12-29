import { lazy, Suspense, useEffect } from "react";
import { Barra } from "./barra/Barra";
import { ActualizarCelu } from "./barra/ActualizarCelu";
import { abrirAjustes } from "./paneles/ajustes-nav";
import { Conexion } from "./Conexion";
import { Atajos } from "./paneles/Atajos";
import { PasoLanzar } from "./paneles/PasoLanzar";
import { Salir } from "./paneles/Salir";
import { Bienvenida } from "./paneles/Bienvenida";
import { MaquinasDialogo } from "./paneles/Maquinas";
import { Guia } from "./guia/Guia";
import { PreguntaPago } from "./hilo/PreguntaPago";
import { ApoyoDemo } from "./ui/ApoyoDemo";
import { BarraCupoDemo } from "./ui/BarraCupoDemo";
import { MODO } from "./modo";
import { PorteroQueCambio } from "./novedades/Portero";
import { traer } from "./perezoso";

// La pantalla de B0 queda detrás de `HILOS_GUION=b0` para volver a medir el motor pelado.
// Va en un chunk aparte: el import() sólo corre cuando se renderiza (sólo con MODO.guion === "b0").
const Bench = lazy(() => traer("Bench", () => import("./Bench")).then((m) => ({ default: m.Bench })));
const RecorridoMuestra = lazy(() => traer("RecorridoMuestra", () => import("./recorrido/muestra")).then((m) => ({ default: m.Muestra })));
const CerebroDemo = lazy(() => traer("CerebroDemo", () => import("./hilo/cerebro/CerebroDemo")).then((m) => ({ default: m.CerebroDemo })));
const AcopleDemo = lazy(() => traer("AcopleDemo", () => import("./barra/AcopleDemo")).then((m) => ({ default: m.AcopleDemo })));

export function App() {
  useEffect(() => {
    if (MODO.captura === "ajustes-tema") abrirAjustes("apariencia");
  }, []);
  if (MODO.guion === "b0")
    return (
      <Suspense fallback={null}>
        <Bench />
      </Suspense>
    );
  // La captura del cartel de error: el ErrorBoundary de la raíz lo atrapa, como a uno de verdad.
  if (MODO.captura === "error") throw new Error("Capture: this error is on purpose");
  if (MODO.captura === "apoyo-demo") return <ApoyoDemo />;
  if (MODO.captura === "barra-cupo-demo") return <BarraCupoDemo />;
  if (MODO.captura === "acople-demo" || MODO.captura === "acople-demo-movido")
    return (
      <Suspense fallback={null}>
        <AcopleDemo movido={MODO.captura === "acople-demo-movido"} />
      </Suspense>
    );
  if (MODO.captura === "cerebro-demo")
    return (
      <Suspense fallback={null}>
        <CerebroDemo />
      </Suspense>
    );
  // El Recorrido todavía no se abre solo en ningún lado: sólo la captura, con datos inventados.
  if (MODO.captura === "recorrido")
    return (
      <Suspense fallback={null}>
        <RecorridoMuestra />
      </Suspense>
    );
  return (
    <>
      <Barra />
      <Conexion />
      <Atajos />
      <Salir />
      <Bienvenida />
      <MaquinasDialogo />
      <Guia />
      <PasoLanzar />
      <ActualizarCelu />
      <PreguntaPago />
      <PorteroQueCambio />
    </>
  );
}
