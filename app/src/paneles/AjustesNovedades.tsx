// Ajustes > Actualizaciones > Novedades: qué trajo cada versión de Trama (CHANGELOG.md del build), la más nueva arriba y cada una
// plegable (`<details>`: entra con teclado y lector de pantalla sin código extra). La de ahora viene abierta y dice «instalada» con
// palabra. Lee por `fuente.novedades()` (ventana y celular); sin historial en esta instalación, lo dice. Aparte del aviso del pie
// (`AvisoNovedades.tsx`), que cierra con «Listo»: esto no se cierra ni se borra nunca.
import { useEffect, useState } from "react";
import { fuente } from "../datos/fuente";
import { useSabido } from "../datos/sabido";
import { parsearCambios, versionNormal, type Entrada } from "../../electron/novedades-cambios";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { hayQueVer, verQueCambio } from "../novedades/control";
import { ponerSola, useRecorridoEstado } from "../recorrido/control";
import { Interruptor } from "../ui/componentes";
import { Vinetas } from "../ui/Vinetas";
import type { FilaDato } from "./AjustesEditar";
import "./novedades-ajustes.css";

export function Novedades({ Dato }: { Dato: FilaDato }) {
  const id = useIdioma();
  const [lista, setLista] = useSabido<{ entradas: Entrada[]; actual: string | null } | null>("novedades", null);
  const [abiertas, setAbiertas] = useState<ReadonlySet<string>>(new Set());
  const abrir = (v: string) => setAbiertas((a) => (a.has(v) ? a : new Set(a).add(v)));
  useEffect(() => {
    let vivo = true;
    void fuente.novedades(id).then((n) => vivo && setLista({ entradas: parsearCambios(n.texto), actual: versionNormal(n.actual) }));
    return () => {
      vivo = false;
    };
  }, [id]);

  const { sola } = useRecorridoEstado();
  const [hay, setHay] = useState(false);
  useEffect(() => {
    let vivo = true;
    void hayQueVer().then((h) => vivo && setHay(h));
    return () => {
      vivo = false;
    };
  }, []);

  return (
    <section className="pn-sec nov-sec">
      {hay ? (
        <Dato nombre="qc.nombre" que="qc.verQue">
          <button type="button" className="btn2" onClick={() => void verQueCambio()}>
            {t("qc.ver")}
          </button>
        </Dato>
      ) : null}
      <Dato nombre="recorrido.solaNombre" que="recorrido.solaQue">
        <Interruptor activo={sola} alCambiar={ponerSola} aria-label={t("recorrido.solaNombre")} />
      </Dato>
      <Dato nombre="nov.titulo" que="nov.tituloQue">
        {lista && lista.entradas.length > 0 ? t(lista.entradas.length === 1 ? "nov.versiones1" : "nov.versiones", { n: lista.entradas.length }) : lista === null ? t("ajustes.locMirando") : null}
      </Dato>
      {lista === null ? null : lista.entradas.length === 0 ? (
        <div className="nov-vacio" role="status">
          {t("nov.vacio")}
        </div>
      ) : (
        <div className="nov-lista" role="list" aria-label={t("nov.titulo")}>
          {lista.entradas.map((e, i) => (
            <details key={e.version} className="nov-ver" role="listitem" open={i === 0} onToggle={(ev) => ev.currentTarget.open && abrir(e.version)}>
              {/* Los cambios de cada versión se arman al abrirla: son cientos y casi nunca se miran. */}
              <summary onClick={() => abrir(e.version)}>
                <span className="nov-v">v{e.version}</span>
                {e.version === lista.actual ? <span className="nov-ahora">{t("nov.instalada")}</span> : null}
                <span className="nov-n">{t(e.items.length === 1 ? "nov.cambio1" : "nov.cambios", { n: e.items.length })}</span>
              </summary>
              {i === 0 || abiertas.has(e.version) ? <Vinetas items={e.items} /> : null}
            </details>
          ))}
        </div>
      )}
    </section>
  );
}
