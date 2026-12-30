// Las pantallitas de Flujo: en una entra código, en otra la foto que mira, en otra salen las pruebas; la lista se desliza y hay más.
import type { ReactNode } from "react";
import { Check, ChevronDown, Image, Pencil, SquareTerminal, X, type LucideIcon } from "lucide-react";
import { t } from "../../i18n";
import { Logo } from "../../hilo/Logos";
import type { Empresa } from "../../hilo/modelos";
import type { DibujoProps, Escena } from "../tipos";
import { Celular, Lienzo, desde } from "./partes";
import "./nuevas.css";
import "./pantallitas-escena.css";

const ANCHO = 360;
const ALTO = 520;
/** Cuándo se desliza la lista y cuándo salen las pruebas y el cartel. */
const [DESLIZA, PRUEBAS, HAY_MAS] = [2, 2.5, 3.5];

const CODIGO = [
  ["", "function sortInbox(rows) {"],
  ["−", "  return rows.sort(byDate);"],
  ["+", "  const fresh = rows.filter(isNew);"],
  ["+", "  const read = rows.filter(isRead);"],
  ["+", "  return [...fresh, ...read];"],
] as const;

const PRUEBA = [
  ["qc.e.pantallitas.graba", Check],
  ["qc.e.pantallitas.habla", Check],
  ["qc.e.pantallitas.guarda", X],
  ["qc.e.pantallitas.reintenta", Check],
] as const;

type Datos = { empresa: Empresa; titulo: string; Icono: LucideIcon; haciendo: string; modelo: string; children?: ReactNode };

const Tarjeta = ({ empresa, titulo, Icono, haciendo, modelo, children }: Datos) => (
  <div className="qce-pv-tarjeta">
    <div className="qce-pv-cabeza">
      <span className="qce-pv-logo">
        <Logo empresa={empresa} />
      </span>
      <b>{titulo}</b>
      <small>
        <Icono size={13} />
        {haciendo}
      </small>
      <small>{modelo}</small>
    </div>
    <div className="qce-pv-pantalla">{children}</div>
  </div>
);

function Dibujo(p: DibujoProps) {
  return (
    <Lienzo {...p} id="pantallitas" ancho={ANCHO} alto={ALTO}>
      <Celular>
        <div className="qce-cab">
          <span>
            <b>{t("flujo.titulo")}</b>
            <small>{t("flujo.res.corriendo", { n: 5 })}</small>
          </span>
        </div>
        <div className="qce-pv-vista">
          <div className="qce-pv-lista" style={desde(DESLIZA)}>
            <Tarjeta empresa="anthropic" titulo={t("qc.e.pantallitas.bandeja")} Icono={Pencil} haciendo="inbox.ts" modelo="Sonnet 5.6 · high">
              {CODIGO.map(([signo, linea], i) => (
                <p key={linea} className="qce-sube" data-signo={signo || undefined} style={desde(0.2 + i * 0.22)}>
                  <i>{signo}</i>
                  {linea}
                </p>
              ))}
            </Tarjeta>
            <Tarjeta empresa="google" titulo={t("qc.e.pantallitas.tienda")} Icono={Image} haciendo="shop.png" modelo="Argon 4">
              <span className="qce-pv-foto qce-sube" style={desde(1.3)}>
                <i />
                <i />
                <i />
                <i />
                <i />
              </span>
            </Tarjeta>
            <Tarjeta empresa="openai" titulo={t("qc.e.pantallitas.dictado")} Icono={SquareTerminal} haciendo="npm test" modelo="GPT-6.2 Sol · high">
              <p>
                <i>$</i>
                <b>npm test voice</b>
              </p>
              {PRUEBA.map(([clave, Marca], i) => (
                <p key={clave} className="qce-sube" data-signo={Marca === X ? "−" : undefined} style={desde(PRUEBAS + i * 0.22)}>
                  <i>
                    <Marca size={13} />
                  </i>
                  {t(clave)}
                </p>
              ))}
            </Tarjeta>
            <Tarjeta empresa="anthropic" titulo={t("qc.e.pantallitas.celular")} Icono={Image} haciendo="phone.png" modelo="Haiku 5.5" />
          </div>
        </div>
        <span className="qce-pv-mas qce-sube" style={desde(HAY_MAS)}>
          <ChevronDown size={15} />
          {t("flujo.masAbajo", { n: 2 })}
        </span>
      </Celular>
    </Lienzo>
  );
}

export const pantallitas: Escena = {
  id: "pantallitas",
  version: "0.4.25",
  aparato: "ambos",
  frase: "qc.e.pantallitas.frase",
  ayuda: "qc.e.pantallitas.ayuda",
  destino: null,
  ancho: ANCHO,
  alto: ALTO,
  dura: 4,
  Dibujo,
};
