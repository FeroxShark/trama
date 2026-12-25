// Lo que el líder dejó corriendo de fondo, una fila por tarea en el techo de la caja (Techo.tsx), con su salida en vivo al desplegarla.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ChevronRight } from "lucide-react";
import { Reloj } from "../barra/piezas";
import { fuente } from "../datos/fuente";
import { t } from "../i18n";
import { pintorDura } from "../tiempo";
import { Parar } from "./Parar";
import { type SalidaTarea, type TareaFondo } from "./fondo-logica";
import { alScroll, bajar, seguidor, seguir } from "./seguir";

/** Cada cuánto se vuelve a leer el final de la salida de una tarea desplegada (sólo con la vista a la vista; plegada o desmontada no se lee). */
const SALIDA_MS = 2000;

/**
 * Las últimas líneas de lo que escribe una tarea. Existe sólo mientras la tarea está desplegada: al plegar, al desmontarse la vista o al
 * terminar la tarea (sale de la lista) el efecto se va y con él la lectura. Sin ruta, o sin archivo todavía, una línea corta.
 */
export function Salida({ ruta, que }: { ruta: string | null; que: string }) {
  const [sal, setSal] = useState<SalidaTarea | null>(null);
  const caja = useRef<HTMLPreElement>(null);
  const seg = useRef(seguidor()).current;
  useEffect(() => {
    if (!ruta) return;
    let vivo = true;
    let espera: ReturnType<typeof setTimeout> | undefined;
    const paso = async () => {
      espera = undefined;
      // Con la ventana escondida no se lee; `visibilitychange` retoma.
      if (document.hidden) return;
      const r = await fuente.tareaSalida(ruta).catch(() => null);
      if (!vivo) return;
      setSal((p) => (p && r && p.texto === r.texto && p.recortado === r.recortado ? p : r));
      espera = setTimeout(paso, SALIDA_MS);
    };
    const volvio = () => {
      if (!document.hidden && vivo && espera === undefined) void paso();
    };
    document.addEventListener("visibilitychange", volvio);
    void paso();
    return () => {
      vivo = false;
      if (espera !== undefined) clearTimeout(espera);
      document.removeEventListener("visibilitychange", volvio);
    };
  }, [ruta]);
  const texto = sal?.texto ?? "";
  const hay = texto.trim() !== "";
  const primera = useRef(true);
  useLayoutEffect(() => {
    const z = caja.current;
    if (!z) return void (primera.current = true);
    if (primera.current) {
      primera.current = false;
      bajar(z, seg);
    } else seguir(z, seg);
  }, [texto, hay, seg]);
  if (!hay) return <p className="techo-vacia">{t("fondo.sinSalida")}</p>;
  return (
    <pre className="techo-salida" ref={caja} tabIndex={0} aria-label={t("fondo.salida", { que })} aria-live="off" onScroll={(e) => alScroll(e.currentTarget, seg)}>
      {texto}
    </pre>
  );
}

/** Una tarea de fondo en el techo de la caja (Techo.tsx): tocarla muestra u oculta su salida en vivo. `alParar`: sin él no se puede parar desde acá. */
export function FilaFondo({ x, abierta: abierta0, alParar }: { x: TareaFondo; abierta: boolean; alParar?: () => Promise<unknown> }) {
  const [abierta, setAbierta] = useState(abierta0);
  const pintor = useMemo(() => (x.desde === null ? null : pintorDura(x.desde / 1000)), [x.desde]);
  return (
    <li>
      <div className="techo-f">
        <button type="button" className="techo-f-b" aria-expanded={abierta} aria-label={t("fondo.ver", { que: x.que })} onClick={() => setAbierta((v) => !v)}>
          <ChevronRight className="techo-f-c" size={14} strokeWidth={2} aria-hidden="true" />
          <span className="techo-f-n">{x.que}</span>
        </button>
        {pintor ? <Reloj className="techo-t" pintor={pintor} /> : null}
        {alParar ? <Parar parar={alParar} nombre={t("hoja.pararDe", { nombre: x.que })} texto={t("accion.parar")} clase="techo-parar" claseError="techo-error" /> : null}
      </div>
      {abierta ? (
        <div className="techo-det">
          {x.comando && x.comando !== x.que ? <code>{x.comando}</code> : null}
          <Salida ruta={x.salida} que={x.que} />
        </div>
      ) : null}
    </li>
  );
}
