// La muestra del logo que se hace cerebro (`captura=cerebro-demo`): todas las empresas en los tres tamaños, al lado del logo de
// siempre en la misma caja. Los botones cambian el estado de todas (los usa scripts/prueba-cerebro.mjs). Con `HILOS_VARIANTE=piensa`
// arranca pensando y con `veinte` muestra veinte mini pensando a la vez, como una lista llena de chats.
import { useState } from "react";
import { Logo } from "../Logos";
import { EMPRESAS, type Empresa } from "../modelos";
import { LogoCerebro, type EstadoCerebro } from "./LogoCerebro";
import "./cerebro-demo.css";

const TODAS: (Empresa | "agy")[] = ["anthropic", "google", "agy", "openai", "grok", "opencode", "local", "ollama", "dsh"];
const TAMS = ["grande", "chico", "mini"] as const;
const ESTADOS: EstadoCerebro[] = ["logo", "entra", "piensa", "sale", "vuelve"];
const nombre = (e: Empresa | "agy") => (e === "agy" ? "Antigravity" : EMPRESAS[e]);

export function CerebroDemo() {
  const variante = new URLSearchParams(location.search).get("variante");
  const [estado, setEstado] = useState<EstadoCerebro>(variante === "piensa" ? "piensa" : "logo");
  const [fines, setFines] = useState(0);
  if (variante === "veinte")
    return (
      <main className="cbdemo">
        <div className="cbdemo-veinte">
          {Array.from({ length: 20 }, (_, i) => (
            <span key={i} className="cbdemo-caja" data-tam="mini">
              <LogoCerebro empresa={TODAS[i % TODAS.length]!} tam="mini" estado="piensa" />
            </span>
          ))}
        </div>
      </main>
    );
  return (
    <main className="cbdemo">
      <div className="cbdemo-botones">
        {ESTADOS.map((e) => (
          <button key={e} type="button" data-estado={e} aria-pressed={e === estado} onClick={() => setEstado(e)}>
            {e}
          </button>
        ))}
        <output data-fines={fines}>{fines}</output>
      </div>
      {TODAS.map((empresa) => (
        <section key={empresa} className="cbdemo-fila" data-empresa={empresa}>
          <h2>{nombre(empresa)}</h2>
          {TAMS.map((tam) => (
            <span key={tam} className="cbdemo-caja" data-tam={tam} data-cerebro>
              <LogoCerebro empresa={empresa} tam={tam} estado={estado} onFin={() => setFines((n) => n + 1)} />
            </span>
          ))}
          {TAMS.map((tam) => (
            <span key={tam} className="cbdemo-caja cbdemo-ref" data-tam={tam}>
              <Logo empresa={empresa} />
            </span>
          ))}
        </section>
      ))}
    </main>
  );
}
