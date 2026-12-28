// «Probar sin gastar»: tres pedidos de ejemplo fijos y qué modelo haría cada parte hoy. No manda nada ni usa cupo.
import { useState } from "react";
import { Check } from "lucide-react";
import { t, type ClaveSola } from "../../i18n";
import type { Borrador } from "../modelos-borrador";
import { orqVista } from "./contrato";
import { EJEMPLOS, ensayo, modeloDelChat, modeloDeTarea, type Hoy } from "./equipo-logica";
import { LogoDe, nombreCorto } from "./ElegirModelo";
import { nombreTarea } from "./EquipoDibujo";

export function ProbarReparto({ b, hoy }: { b: Borrador; hoy: Hoy }) {
  const [cual, setCual] = useState<(typeof EJEMPLOS)[number]["id"]>("carrito");
  const ej = EJEMPLOS.find((e) => e.id === cual)!;
  const o = orqVista(b);
  const que = ensayo(o, ej.partes);
  const reparte = que === "reparte" || que === "regla";
  const chat = modeloDelChat(b, hoy).eleccion.modelo;
  const filas = reparte ? ej.partes.map((p) => ({ id: p.id, nombre: nombreTarea(p.tipo), modelo: modeloDeTarea(b, p.tipo, hoy).eleccion.modelo })) : [{ id: "chat", nombre: t("orq.tuChat"), modelo: chat }];
  return (
    <div className="orq-probar">
      <div className="orq-pedidos" role="group" aria-label={t("orq.probarPedidos")}>
        {EJEMPLOS.map((e) => (
          <button key={e.id} type="button" className="orq-pedido" aria-pressed={e.id === cual} onClick={() => setCual(e.id)}>
            <span>{t(`orq.ej.${e.id}` as ClaveSola)}</span>
            {e.id === cual ? <Check size={15} aria-hidden /> : null}
          </button>
        ))}
      </div>
      <p>{que === "regla" ? t("orq.ensayo.regla") : que === "reparte" ? t("orq.ensayo.reparte", { n: o.ayudantes }) : t(`orq.ensayo.${que}` as ClaveSola)}</p>
      {que === "propia" ? null : (
        <ul>
          {filas.map((f) => (
            <li key={f.id}>
              <span>{f.nombre}</span>
              <span className="orq-probar-modelo">
                <span className="orq-logo" aria-hidden>
                  <LogoDe id={f.modelo} />
                </span>
                {nombreCorto(f.modelo, b.locales)}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="orq-nota">{t("orq.probarNota")}</p>
    </div>
  );
}
