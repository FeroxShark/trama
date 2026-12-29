// «Reglas que sigue el modelo»: verlas, prenderlas, editarlas, volver a como venían y agregar propias. La de los avances se
// prende en modelos.json (`avances_vivo`), la misma de siempre. Se guardan con la barra de Guardar de Ajustes.
import { useState, type FormEvent } from "react";
import { ChevronDown, Plus, RotateCcw, Trash2 } from "lucide-react";
import { Interruptor } from "../../ui/componentes";
import { locale, t, type ClaveSola } from "../../i18n";
import type { ReglaLider } from "./contrato";
import { REGLA_AVANCES } from "./equipo-logica";

export const tituloRegla = (r: ReglaLider): string => r.titulo || (r.id === "cache" || r.id === REGLA_AVANCES ? t(`orq.regla.${r.id}` as ClaveSola) : r.id);

export function ReglasLider({ reglas, cambiar, avances, alAvances }: { reglas: ReglaLider[]; cambiar: (r: ReglaLider[]) => void; avances: boolean; alAvances: (v: boolean) => void }) {
  const [abierta, setAbierta] = useState<string | null>(null);
  const [nueva, setNueva] = useState<{ titulo: string; texto: string } | null>(null);
  const poner = (id: string, x: Partial<ReglaLider>) => cambiar(reglas.map((r) => (r.id === id ? { ...r, ...x } : r)));
  const agregar = (e: FormEvent) => {
    e.preventDefault();
    if (!nueva?.titulo.trim() || !nueva.texto.trim()) return;
    // Id único por aparato y momento: si la PC y el celular suman una regla a la vez, no chocan.
    let id = `mia-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    while (reglas.some((r) => r.id === id)) id = `mia-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    cambiar([...reglas, { id, titulo: nueva.titulo.trim(), texto: nueva.texto.trim(), activa: true, mia: true }]);
    setNueva(null);
  };
  return (
    <fieldset className="orq-reglas">
      <ul>
        {reglas.map((r) => {
          const activa = r.id === REGLA_AVANCES ? avances : r.activa;
          const titulo = tituloRegla(r);
          const ver = abierta === r.id;
          return (
            <li key={r.id} data-opc={r.id === REGLA_AVANCES ? "ajustes.mdlAvances" : undefined}>
              <div className="orq-regla-fila">
                <button type="button" className="orq-regla-nom" aria-expanded={ver} onClick={() => setAbierta(ver ? null : r.id)}>
                  <ChevronDown size={16} aria-hidden />
                  <span>{titulo}</span>
                </button>
                <span className="orq-regla-estado">{t(activa ? "orq.prendida" : "orq.apagada")}</span>
                <Interruptor activo={activa} alCambiar={(v) => (r.id === REGLA_AVANCES ? alAvances(v) : poner(r.id, { activa: v }))} aria-label={titulo} />
              </div>
              {r.celular ? <div className="orq-regla-estado">{t("orq.cambiadaCelular", { fecha: new Date(r.celular).toLocaleDateString(locale(), { dateStyle: "medium" }) })}</div> : null}
              {ver ? (
                <div className="orq-regla-cuerpo">
                  <textarea className="pn-campo" rows={3} value={r.texto} aria-label={t("orq.textoDe", { regla: titulo })} onChange={(e) => poner(r.id, { texto: e.target.value })} />
                  {r.mia ? (
                    <button type="button" className="orq-texto-b" onClick={() => cambiar(reglas.filter((x) => x.id !== r.id))}>
                      <Trash2 size={14} aria-hidden />
                      {t("orq.quitarRegla")}
                    </button>
                  ) : r.textoFabrica !== undefined && r.texto !== r.textoFabrica ? (
                    <button type="button" className="orq-texto-b" onClick={() => poner(r.id, { texto: r.textoFabrica! })}>
                      <RotateCcw size={14} aria-hidden />
                      {t("orq.comoVenia")}
                    </button>
                  ) : null}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      {nueva ? (
        <form className="orq-form" onSubmit={agregar}>
          <label htmlFor="orq-regla-titulo">{t("orq.reglaNombre")}</label>
          <input id="orq-regla-titulo" className="pn-campo" maxLength={80} value={nueva.titulo} autoFocus onChange={(e) => setNueva({ ...nueva, titulo: e.target.value })} />
          <label htmlFor="orq-regla-texto">{t("orq.reglaTexto")}</label>
          <textarea id="orq-regla-texto" className="pn-campo" rows={3} maxLength={600} value={nueva.texto} onChange={(e) => setNueva({ ...nueva, texto: e.target.value })} />
          <div className="orq-form-fila">
            <button type="submit" className="btn2" data-primario disabled={!nueva.titulo.trim() || !nueva.texto.trim()}>
              {t("orq.agregar")}
            </button>
            <button type="button" className="btn2" onClick={() => setNueva(null)}>
              {t("ajustes.cancelar")}
            </button>
          </div>
        </form>
      ) : (
        <button type="button" className="orq-texto-b" onClick={() => setNueva({ titulo: "", texto: "" })}>
          <Plus size={16} aria-hidden />
          {t("orq.agregarMia")}
        </button>
      )}
    </fieldset>
  );
}
