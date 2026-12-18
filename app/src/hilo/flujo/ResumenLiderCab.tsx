// El contexto (el anillo de `Contexto`: la cifra en su tooltip, el detalle con clic) y el caché ("⚡ 4m" o "⚡ ?") de la cabecera del chat
// del líder. Es el único lugar de los dos: con esta cabecera, ni la caja ni la línea de arriba del chat los repiten.
// Se actualiza por frame vía `contextoVivo` sin repintar durante el streaming.
import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import type { Lider } from "../../datos/contrato";
import { cacheAplica, cacheSinTtlDe } from "../../../electron/cache";
import { CacheSinTtl, Reloj } from "../../barra/piezas";
import { tokens as tokensCorto } from "../../paneles/resumen";
import { useIdioma } from "../../i18n/react";
import { t as tr } from "../../i18n";
import { IcCelular } from "../../ui/iconos";
import { pintorCache } from "../../tiempo";
import { MODO } from "../../modo";
import { Contexto } from "../Contexto";
import { cuenta, umbralDeLider, ventanaDe, ventanaDicha } from "../contexto-logica";
import { contextoDe, escucharContexto, leerUmbral, suscribirContexto, suscribirUmbral, umbralLeido } from "../contextoVivo";

escucharContexto();

export function useResumenContextoLider(lider: Lider | null) {
  const sid = lider?.id ?? "";
  const vivo = useSyncExternalStore(
    useCallback((fn: () => void) => (sid ? suscribirContexto(sid, fn) : () => {}), [sid]),
    () => (sid ? contextoDe(sid) : contextoDe("")),
  );
  const { autoCompact, tope } = useSyncExternalStore(suscribirUmbral, umbralLeido);
  useEffect(leerUmbral, []);

  return useMemo(() => {
    if (!lider) return { usados: 0, pct: 0, nivel: "normal" as const, textoCorto: "" };
    const ventana = ventanaDicha(vivo.ventanas, lider.modelo) ?? ventanaDe(lider.modelo);
    const c = cuenta(vivo.usage, umbralDeLider(lider.modelo, tope, autoCompact, ventana));
    const textoCorto = vivo.usage && c.usados > 0 ? tokensCorto(c.usados) : "";
    return { usados: c.usados, pct: c.pct, nivel: c.nivel, textoCorto };
  }, [lider, vivo.usage, vivo.ventanas, tope, autoCompact]);
}

/** El caché de un líder quieto: su cuenta regresiva, o que su motor no informa vencimiento (`sinTtl`). */
export function useCacheLider(lider: Lider | null) {
  const cache = useMemo(() => {
    if (!lider || lider.ocupado) return null;
    if (lider.cache_vence === null || !cacheAplica(lider.modelo)) return null;
    return pintorCache(lider.id, lider.cache_vence, lider.cache_ttl_s, false);
  }, [lider]);
  const sinTtl = Boolean(lider && !lider.ocupado && !lider.caido && lider.actividad > 0 && !cache && cacheSinTtlDe(lider.modelo));
  return { cache, sinTtl };
}

/** `soloAnillo`: en el celular el caché y «Desde el celular» van en el «⋯» (src/hilo/MasCabecera.tsx). */
export function ResumenLiderCab({ lider, soloAnillo = false }: { lider: Lider | null; soloAnillo?: boolean }) {
  useIdioma();
  const { cache, sinTtl } = useCacheLider(lider);

  if (!lider) return null;

  return (
    <span className="lider-resumen-cab">
      <Contexto key={lider.id} sid={lider.id} modelo={lider.modelo} vence={lider.cache_vence ?? null} abierto={MODO.captura === "contexto-abierto"} />
      {soloAnillo ? null : cache ? <Reloj pintor={cache} className="cache" /> : sinTtl ? <CacheSinTtl modelo={lider.modelo} /> : null}
      {lider.remota && !soloAnillo ? (
        <span className="cab-celular" role="img" aria-label={tr("lider.celular")} data-tip={tr("lider.celular")}>
          <IcCelular size={14} strokeWidth={1.8} aria-hidden />
          <span>{tr("lider.celular")}</span>
        </span>
      ) : null}
    </span>
  );
}
