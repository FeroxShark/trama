import "./reloj-fijo";
import "./cuenta";
import "./apariencia";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { armarActualizando } from "./actualizando";
import { AvisarDibujada } from "./avisar-dibujada";
import { registrarCompartir } from "./compartir/registrar";
import { App } from "./App";
import { pedirDueno } from "./datos/dueno-pedir";
import { arrancarModelosVivos } from "./datos/modelos-vivos";
import { Cartel, ErrorBoundary } from "./ErrorBoundary";
import { armarErrores } from "./errores";
import { t } from "./i18n";
import "./index.css";
import "./popovers-vidrio.css";
import "./ui/ui.css";
import "./barra/riel-estilos.css";
import "./barra/suscripciones-hoja.css";
import "./paneles/conectar-grok.css";
import "./barra/riel-lista.css";
import "./barra/celular-lista.css";
import "./barra/lista-cajas.css";
import "./hilo/celular-chat.css";
import "./hilo/barra-chat.css";
import "./paneles/celular-paneles.css";
import "./movimiento-estilos.css";
import "./estilos-ventana.css";
import "./fondo-celular.css";
import { fondoListo } from "./fondo";
import { MODO } from "./modo";
import { traerVuelta } from "./volver";

// Soltar un archivo donde nadie lo espera no hace nada (sin esto, Chromium lo abre y la app se va; B26).
for (const ev of ["dragover", "drop"] as const) document.addEventListener(ev, (e) => e.preventDefault());

armarErrores();
armarActualizando();
registrarCompartir();

// El renderer murió varias veces seguidas y el main no lo recarga más: sólo el cartel, sin la app (que es lo que se cae).
const pintar = () =>
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      {MODO.cartel !== null ? (
        <Cartel linea={t("error.cartelMuertes")} detalle={MODO.cartel} />
      ) : (
        <ErrorBoundary>
          <App />
          <AvisarDibujada />
        </ErrorBoundary>
      )}
    </StrictMode>,
  );

// Tras el reinicio que pidió el usuario (o una recarga en el celular) arranca como estaba: se espera, apenas, a saber cómo.
// Antes, los modelos de modelos.json (Gemini, Ollama, el líder por defecto): los selectores se arman con ellos y después se mantienen vivos (modelos-vivos.ts).
const vuelta = MODO.cartel === null ? traerVuelta() : null;
void (MODO.cartel === null ? Promise.all([arrancarModelosVivos(), pedirDueno(), fondoListo()]) : Promise.resolve()).then(() => (vuelta ? vuelta.then(pintar) : pintar()));
