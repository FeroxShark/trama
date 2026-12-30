// Los ayudantes arriba del chat: en la computadora, sus logos en la cabecera; en el celular, la franja de etapas.
import { useAngosto } from "../../angosto";
import { t } from "../../i18n";
import { Logo } from "../../hilo/Logos";
import type { Empresa } from "../../hilo/modelos";
import { ETAPAS, type Etapa } from "../../hilo/etapas/etapas-logica";
import { ICONO_LUGAR } from "../../hilo/etapas/iconos";
import "../../hilo/etapas/franja-estilos.css";
import "../../hilo/etapas/cabecera-equipo.css";
import type { DibujoProps, Escena } from "../tipos";
import { Celular, Lienzo, desde } from "./partes";

const DONDE: Record<Etapa, Empresa[]> = { busca: ["google"], escribe: ["anthropic"], prueba: ["openai"], revisa: [], listo: ["anthropic"] };

const EnLaCabecera = () => (
<div className="qce-cab qce-cab-equipo">
<span>
<b>{t("qc.e.pc.precios")}</b>
</span>
<span className="qce-estira" />
<span className="eqc-logos">
{ETAPAS.flatMap((e) => DONDE[e].map((x) => [e, x] as const)).map(([e, x], i) => {
const Icono = ICONO_LUGAR[e];
return <span key={e} className="eqc-uno qce-sube" style={desde(0.2 + i * 0.25)} data-lugar={e}>
<span className="eqc-logo"><span className="fr-logo"><Logo empresa={x} /></span></span>
<i className="eqc-paso"><Icono size={14} strokeWidth={2.5} /></i>
</span>;
})}
</span>
</div>
);

const EnLaFranja = () => (
<>
<div className="qce-cab">
<span>
<b>{t("qc.e.pc.precios")}</b>
</span>
</div>
<div className="franja qce-franja">
<div className="fr-cinta">
{ETAPAS.map((e, i) => {
const Icono = ICONO_LUGAR[e];
return <span key={e} className="fr-paso qce-sube" style={desde(0.2 + i * 0.25)} data-lugar={e} data-hay={DONDE[e].length ? "" : undefined}>
<span className="fr-nodo"><Icono size={14} strokeWidth={2.2} /></span>
<span className="fr-txt"><b>{t(`etapas.${e}`)}</b><span className="fr-logos">{DONDE[e].map((x, k) => <span key={k} className="fr-logo"><Logo empresa={x} /></span>)}</span></span>
</span>;
})}
</div>
</div>
</>
);

function Dibujo(p: DibujoProps) {
const angosto = useAngosto();
return (
<Lienzo {...p} id="etapas" ancho={360} alto={480}>
<Celular>
{angosto ? <EnLaFranja /> : <EnLaCabecera />}
<p className="qce-pidio">{t("qc.e.etapas.pedido")}</p>
</Celular>
</Lienzo>
);
}

export const etapas: Escena = {
id: "etapas",
version: "0.4.22",
aparato: "ambos",
frase: "qc.e.etapas.frase",
ayuda: "qc.e.etapas.ayuda",
destino: null,
ancho: 360,
alto: 480,
dura: 2,
Dibujo,
};
