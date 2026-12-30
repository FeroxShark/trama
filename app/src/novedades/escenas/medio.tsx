import { Play } from "lucide-react";
import { t } from "../../i18n";
import "../../hilo/reproductor.css";
import type { DibujoProps, Escena } from "../tipos";
import { Celular, Lienzo, desde } from "./partes";
function Dibujo(p: DibujoProps) {
return (
<Lienzo {...p} id="medio" ancho={360} alto={480}>
<Celular>
{["A", "B", "C"].map((letra, i) => (
<span key={letra} className="medio medio-audio qce-sube" style={desde(0.2 + i * 0.25)} data-estado={i ? "quieto" : "suena"}>
<span className="medio-play">
<Play size={18} />
</span>
<span className="medio-nombre">{t("qc.e.medio.toma", { letra })}</span>
<span className="medio-tiempo">0:32</span>
</span>
))}
</Celular>
</Lienzo>
);
}
export const medio: Escena = {
id: "medio",
version: "0.4.22",
aparato: "ambos",
frase: "qc.e.medio.frase",
ayuda: "qc.e.medio.ayuda",
destino: null,
ancho: 360,
alto: 480,
dura: 2,
Dibujo,
};
