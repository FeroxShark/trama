// La muestra del logo que se hace cerebro (`captura=cerebro-demo`): todas las empresas en los tres tamaños, al lado del logo de
// siempre en la misma caja. Los botones cambian el estado de todas (los usa scripts/prueba-cerebro.mjs). Con `HILOS_VARIANTE=piensa`
// arranca pensando y con `veinte` muestra veinte mini pensando a la vez, como una lista llena de chats. Abajo va la consola
// (LogoConsola; `consola` y `consola-veinte`, sólo ella: scripts/prueba-consola-logo.mjs). `prensa`: la que compacta (LogoPrensa).
import { useState } from "react";
import { Logo } from "../Logos";
import { EMPRESAS, type Empresa } from "../modelos";
import { LogoCerebro, type EstadoCerebro } from "./LogoCerebro";
import { LogoConsola, type EstadoConsola } from "./LogoConsola";
import { LogoPrensa } from "./LogoPrensa";
import type { DesdePrensa, FasePrensa } from "./prensa-logica";
import "./cerebro-demo.css";

const TODAS: (Empresa | "agy")[] = ["anthropic", "google", "agy", "openai", "grok", "opencode", "local", "ollama", "dsh"];
const TAMS = ["grande", "chico", "mini"] as const;
const ESTADOS: EstadoCerebro[] = ["logo", "entra", "piensa", "sale", "vuelve"];
const nombre = (e: Empresa | "agy") => (e === "agy" ? "Antigravity" : EMPRESAS[e]);
const ESTADOS_CONSOLA: EstadoConsola[] = ["logo", "entra", "corre", "bien", "falla", "vuelve"];

const FASES: FasePrensa[] = ["logo", "entra", "compacta", "ok", "vuelve", "mal", "vmal", "suelta"];
const nada = () => {};

/** La prensa en cada momento (no pasa sola al que sigue) y desde cada forma del logo. */
function FilasPrensa() {
  const [fase, setFase] = useState<FasePrensa>("logo");
  const [desde, setDesde] = useState<DesdePrensa>("logo");
  return (
    <>
      <div className="cbdemo-botones">
        {FASES.map((f) => (
          <button key={f} type="button" data-prensa-demo={f} aria-pressed={f === fase} onClick={() => setFase(f)}>
            {f}
          </button>
        ))}
        {(["logo", "cerebro", "consola"] as const).map((d) => (
          <button key={d} type="button" data-desde-demo={d} aria-pressed={d === desde} onClick={() => setDesde(d)}>
            {d}
          </button>
        ))}
      </div>
      {TODAS.map((empresa) => (
        <section key={empresa} className="cbdemo-fila-consola" data-empresa={empresa}>
          <h2>{nombre(empresa)}</h2>
          {TAMS.map((tam) => (
            <span key={tam} className="cbdemo-caja" data-tam={tam}>
              <LogoPrensa empresa={empresa} tam={tam} prensa={{ fase, desde, base: null, cierre: null, alFin: nada }} />
            </span>
          ))}
          {TAMS.map((tam) => (
            <span key={tam} className="cbdemo-caja cbdemo-ref" data-tam={tam}>
              <Logo empresa={empresa} />
            </span>
          ))}
        </section>
      ))}
    </>
  );
}

/** La fila de la consola: los mismos tres tamaños al lado del logo. `HILOS_VARIANTE=consola` muestra sólo esto. */
function FilasConsola() {
  const [estado, setEstado] = useState<EstadoConsola>("logo");
  const [renglon, setRenglon] = useState(0);
  const [cerebro, setCerebro] = useState(false);
  const [fines, setFines] = useState(0);
  return (
    <>
      <div className="cbdemo-botones">
        {ESTADOS_CONSOLA.map((e) => (
          <button key={e} type="button" data-consola={e} aria-pressed={e === estado} onClick={() => setEstado(e)}>
            {e}
          </button>
        ))}
        <button type="button" data-renglon onClick={() => setRenglon((n) => n + 1)}>
          renglón
        </button>
        <button type="button" data-desde aria-pressed={cerebro} onClick={() => setCerebro((v) => !v)}>
          del cerebro
        </button>
        <output data-consola-fines={fines}>{fines}</output>
      </div>
      {TODAS.map((empresa) => (
        <section key={empresa} className="cbdemo-fila-consola" data-empresa={empresa}>
          <h2>{nombre(empresa)}</h2>
          {TAMS.map((tam) => (
            <span key={tam} className="cbdemo-caja" data-tam={tam}>
              <LogoConsola empresa={empresa} tam={tam} estado={estado} renglon={renglon} desde={cerebro ? "cerebro" : "logo"} onFin={() => setFines((n) => n + 1)} />
            </span>
          ))}
          {TAMS.map((tam) => (
            <span key={tam} className="cbdemo-caja cbdemo-ref" data-tam={tam}>
              <Logo empresa={empresa} />
            </span>
          ))}
        </section>
      ))}
    </>
  );
}

export function CerebroDemo() {
  const variante = new URLSearchParams(location.search).get("variante");
  const [estado, setEstado] = useState<EstadoCerebro>(variante === "piensa" ? "piensa" : "logo");
  const [fines, setFines] = useState(0);
  if (variante === "prensa")
    return (
      <main className="cbdemo">
        <FilasPrensa />
      </main>
    );
  if (variante === "consola")
    return (
      <main className="cbdemo">
        <FilasConsola />
      </main>
    );
  if (variante === "consola-veinte")
    return (
      <main className="cbdemo">
        <div className="cbdemo-veinte">
          {Array.from({ length: 20 }, (_, i) => (
            <span key={i} className="cbdemo-caja" data-tam="mini">
              <LogoConsola empresa={TODAS[i % TODAS.length]!} tam="mini" estado="corre" />
            </span>
          ))}
        </div>
      </main>
    );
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
      <FilasConsola />
    </main>
  );
}
