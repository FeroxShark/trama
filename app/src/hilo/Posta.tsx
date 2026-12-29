// Dos momentos de un líder que no son una herramienta más (B19): compactar
// ("Compactando conversación…", el logo que se vuelve prensa) y
// pasar la posta a un líder nuevo (`bin/relevo`: un testimonio que cruza de un
// punto al otro). Lo continuo lo mueve `latido.ts` (clases `posta` y
// `brillo`): nada de animaciones CSS infinitas. La conversación de verdad no se
// toca: se anima esta figurita.
import { useEffect, useMemo } from "react";
import { motion } from "motion/react";
import { ArrowRight, Repeat } from "lucide-react";
import { latir } from "../barra/latido";
import { Reloj } from "../barra/piezas";
import { pintorDura } from "../tiempo";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { LogoPrensa, usePrensa, type PrensaViva } from "./cerebro/LogoPrensa";
import { antesYDespues, type Prensa } from "./cerebro/prensa-logica";
import { empresaDe } from "./LogoTrabaja";
import { esRelevo, relevoHecho } from "./herramientas";
import type { Item } from "./turnos";

const ENTRA = { initial: { opacity: 0, y: 4 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.16, ease: "easeOut" } } as const;

/** Lo que se lee al lado de la prensa en cada momento; el antes y el después, sólo si el motor dio los dos. */
export function textoPrensa(p: Pick<Prensa, "fase" | "cierre">): { que: string; cuanto: string | null } {
  if (p.fase === "mal" || p.fase === "vmal") return { que: t("prensa.fallo"), cuanto: null };
  if (p.fase !== "ok" && p.fase !== "vuelve") return { que: t("hace.compactandoConv"), cuanto: null };
  const n = antesYDespues(p.cierre);
  return { que: t("prensa.listo"), cuanto: n ? t("prensa.deA", { a: n.antes, b: n.despues }) : null };
}

/**
 * La compactación en un renglón: la prensa chica y lo que pasa. `desde` (epoch, s): hace cuánto, si se sabe (lo dice la marca del
 * hook; el stream de un líder de la app, no). `prensa`: la de quien lo monta, que así ve el final; sin ella, sólo el ciclo.
 */
export function Compactando({ desde = null, modelo, prensa, soloTexto }: { desde?: number | null; modelo?: string | null; prensa?: PrensaViva; /** Con la prensa grande al lado (la pantalla de un worker), sólo la palabra. */ soloTexto?: boolean }) {
  useIdioma();
  const propia = usePrensa(true, null);
  const p = prensa ?? propia;
  const dura = useMemo(() => (desde !== null ? pintorDura(desde) : null), [desde]);
  const sigue = p.fase === "entra" || p.fase === "compacta" || p.fase === "suelta";
  const { que, cuanto } = textoPrensa(p);
  return (
    <motion.div className="hace pliegue" role="status" data-compactando={sigue ? "" : undefined} data-prensa={p.fase} {...ENTRA}>
      {soloTexto ? null : (
        <span className="pliegue-logo">
          <LogoPrensa empresa={empresaDe(modelo)} tam="mini" prensa={p} />
        </span>
      )}
      {/* Sin `brillo`: lo mueve el timer y recalcula el estilo en cada paso; acá ya se mueve la prensa. */}
      <span className="hace-v">{que}</span>
      {sigue && dura ? <Reloj pintor={dura} className="hace-x" /> : cuanto ? <span className="hace-x">{cuanto}</span> : null}
    </motion.div>
  );
}

/** Mientras corre `relevo`: el testimonio va del líder viejo al nuevo. */
export function Pasando() {
  useIdioma();
  useEffect(latir, []);
  return (
    <motion.div className="hace relevo" role="status" {...ENTRA}>
      <span className="relevo-f" aria-hidden>
        <span className="relevo-p" />
        <span className="posta" />
        <span className="relevo-p" />
      </span>
      <span className="hace-v brillo">{t("relevo.pasando")}</span>
    </motion.div>
  );
}

/** Ya pasó la posta: "Sigue en <nombre>"; con `alAbrir`, lleva al líder nuevo. */
export function Sigue({ nombre, alAbrir }: { nombre: string | null; alAbrir: (() => void) | null }) {
  useIdioma();
  const texto = nombre ? t("relevo.sigue", { n: nombre }) : t("relevo.sigueSin");
  return (
    <motion.div className="sis-div" {...ENTRA}>
      {alAbrir ? (
        <button type="button" className="sis-div-t sis-div-b" onClick={alAbrir}>
          <Repeat size={12} strokeWidth={2} />
          <span>{texto}</span>
          <ArrowRight size={11} strokeWidth={2} />
        </button>
      ) : (
        <span className="sis-div-t">
          <Repeat size={12} strokeWidth={2} />
          <span>{texto}</span>
        </span>
      )}
    </motion.div>
  );
}

/**
 * El último turno que corrió `relevo`: su posición en `items` y si ya salió (la
 * sesión nueva arrancó). Uno que falló cuenta como no hecho; si después hubo
 * otro turno, ya no importa (`null`).
 */
export function relevoEn(items: Item[]): { k: number; hecho: boolean } | null {
  let k = items.length - 1;
  while (k >= 0 && items[k].tipo !== "turno") k--;
  const x = items[k];
  if (!x || x.tipo !== "turno") return null;
  const usos = x.pasos.flatMap((p) => p.usos).filter((u) => esRelevo(u.det));
  if (!usos.length) return null;
  return { k, hecho: usos.some((u) => relevoHecho(u.det)) };
}
