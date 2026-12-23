// Ajustes > Modelos > «Contexto antes de compactar», en los líderes: con cuántos tokens compacta de verdad un chat con el tope elegido, medido
// con Claude Code (electron/compacta-real.ts), y un aviso si algo de afuera lo pisa o lo apaga. Un tope que todavía no se guardó también se mide.
// Sin medición no se dice ningún número: queda sólo el tope elegido.
import { useEffect, useRef } from "react";
import { TriangleAlert } from "lucide-react";
import type { Compacta } from "../../electron/compacta-real";
import { fuentePaneles } from "../datos/paneles";
import { useSabido } from "../datos/sabido";
import { modeloVigente } from "../hilo/opciones";
import { locale, t } from "../i18n";
import { kDeTope, topeEfectivo, type Familia } from "./ajustes-autocompact";
import { avisosDe, claveDe, dichoDe, FAMILIAS_MEDIDAS, pedidosDe, type AvisoCompacta, type FamiliaMedida } from "./compacta-vista";
import type { Borrador } from "./modelos-borrador";
import "./compacta-real.css";

/** Lo que se espera a que se termine de escribir un tope antes de medirlo. */
const ESPERA_MS = 500;
export const NOMBRE_FAMILIA: Record<FamiliaMedida, string> = { haiku: "Haiku", sonnet: "Sonnet", opus: "Opus" };
const cifra = (n: number) => new Intl.NumberFormat(locale(), { maximumFractionDigits: 0 }).format(n);

/** El modelo de esa familia con que arrancaría un chat: el líder de siempre si es de ella; si no, el vigente de la cuenta. */
const modeloDe = (b: Borrador) => (f: FamiliaMedida) => (b.lider?.modelo.startsWith(`claude-${f}-`) ? b.lider.modelo : modeloVigente(`claude-${f}-`));

export type Medidas = { fam: FamiliaMedida; r: Compacta | undefined }[];

/** Lo medido para cada familia con los topes del borrador; `r` sin definir: todavía no contestó. Al volver a la ventana se pregunta de nuevo. */
export function useCompacta(b: Borrador): Medidas {
  const [hay, setHay] = useSabido<Record<string, Compacta>>("compacta", {});
  const lista = pedidosDe(b, modeloDe(b));
  const clave = lista.map((x) => claveDe(x.pedido)).join(" ");
  const primera = useRef(true);
  useEffect(() => {
    let vivo = true;
    const pedir = () => {
      const pedidos = lista.map((x) => x.pedido);
      if (!pedidos.length) return;
      const anotar = (rs: readonly Compacta[]) => {
        if (vivo) setHay((x) => ({ ...x, ...Object.fromEntries(pedidos.map((p, i) => [claveDe(p), rs[i] ?? { ok: false, motivo: "sin-respuesta" }])) }));
      };
      void fuentePaneles.compactaModelos(pedidos).then(anotar, () => anotar([]));
    };
    const reloj = window.setTimeout(pedir, primera.current ? 0 : ESPERA_MS);
    primera.current = false;
    window.addEventListener("focus", pedir);
    return () => {
      vivo = false;
      window.clearTimeout(reloj);
      window.removeEventListener("focus", pedir);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave]);
  return lista.map(({ fam, pedido }) => ({ fam, r: hay[claveDe(pedido)] }));
}

/** «Compacta a los 347.000», al lado del tope de esa familia; nada si no se pudo medir. */
export function CompactaA({ fam, medidas }: { fam: Familia; medidas: Medidas }) {
  const m = medidas.find((x) => x.fam === fam);
  const d = m ? dichoDe(m.r) : null;
  return d ? (
    <span className="cmp-real" data-tipo={d.tipo}>
      {d.tipo === "midiendo" ? t("ajustes.mdlCompactaMidiendo") : d.tipo === "compacta" ? t("ajustes.mdlCompactaA", { n: cifra(d.n) }) : t("ajustes.mdlCompactaNo")}
    </span>
  ) : null;
}

/** Los líderes con el mismo tope que los workers: el tope de cada familia y cuándo compacta, sólo para mirar. */
export function CompactaResumen({ b, medidas }: { b: Borrador; medidas: Medidas }) {
  return (
    <ul className="cmp-resumen" aria-label={t("ajustes.mdlCompactaResumen")}>
      {FAMILIAS_MEDIDAS.map((f) => {
        const tope = topeEfectivo(b, f, "lideres");
        return (
          <li key={f}>
            <span>{NOMBRE_FAMILIA[f]}</span>
            <span className="cmp-tope">{tope === null ? t("ajustes.mdlCompactarNativo") : `${kDeTope(tope)} k`}</span>
            <CompactaA fam={f} medidas={medidas} />
          </li>
        );
      })}
    </ul>
  );
}

function textoAviso(a: AvisoCompacta): string {
  if (a.tipo === "limite") return t("ajustes.mdlCompactaLimite", { modelo: NOMBRE_FAMILIA[a.fam], n: cifra(a.ventana) });
  if (a.que === null) return t("ajustes.mdlCompactaApagaSin");
  const donde = a.archivo ? t("ajustes.mdlCompactaEnArchivo", { archivo: a.archivo }) : t("ajustes.mdlCompactaEnEntorno");
  return `${t(a.tipo === "apaga" ? "ajustes.mdlCompactaApaga" : "ajustes.mdlCompactaPisa", { que: a.que })} ${donde}`;
}

export function CompactaAvisos({ medidas }: { medidas: Medidas }) {
  const l = avisosDe(medidas);
  return l.length ? (
    <div className="cmp-avisos" role="status">
      {l.map((a) => {
        const texto = textoAviso(a);
        return (
          <p key={texto}>
            <TriangleAlert size={15} strokeWidth={1.75} aria-hidden="true" />
            <span>{texto}</span>
          </p>
        );
      })}
    </div>
  ) : null;
}
