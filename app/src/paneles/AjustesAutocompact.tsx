// Ajustes > Modelos > «Contexto antes de compactar»: un tope de tokens por familia (Haiku, Sonnet, Opus) que `pa` pasa como `--autocompact`
// a los workers de Claude. Nativo = no se pasa nada. Se guarda en `autocompact.por_modelo` de modelos.json (ajustes-autocompact.ts) y
// trabaja sobre el borrador de AjustesModelos: nada se escribe hasta Guardar. Los líderes usan el mismo tope salvo que se apague
// «Igual que los workers»: entonces tienen el suyo (`autocompact_lider`). Abajo va «Compactar con nota del modelo».
import { useState, type ReactNode } from "react";
import { t } from "../i18n";
import { Interruptor } from "../ui/componentes";
import { TOPES_CELULAR } from "../../electron/modelos-celular";
import type { Borrador } from "./modelos-borrador";
import {
  AUTOCOMPACT_FAMILIAS,
  COMPACTAR_MAX_K,
  COMPACTAR_MIN_K,
  COMPACTAR_PRESETS,
  esPredeterminado,
  kDeTope,
  ponerTope,
  topeDeK,
  topeEfectivo,
  separarLideres,
  separarOrquestador,
  type Familia,
  type Rol,
} from "./ajustes-autocompact";
import { ponerPresetContextoOrq, type Borrador as BorradorTipo } from "./modelos-borrador";
import {
  NOTA_PCT_DEFECTO,
  NOTA_PCT_MAX,
  NOTA_PCT_MIN,
  NOTA_TAREA_PCT_DEFECTO,
  NOTA_TAREA_PCT_MAX,
  NOTA_TAREA_PCT_MIN,
  pctNotaDe,
  ponerNotaCompactar,
  ponerNotaCompactarPct,
  ponerNotaCompactarTarea,
  ponerNotaCompactarTareaPct,
} from "./ajustes-nota-compactar";

import { CompactaA, CompactaAvisos, CompactaResumen, useCompacta } from "./AjustesCompactaReal";

const NOMBRE: Record<Familia, string> = { haiku: "Haiku", sonnet: "Sonnet", opus: "Opus", gemini: "Gemini", codex: "ChatGPT" };

/**
 * `real`: cuándo compacta de verdad con ese tope (sólo en los líderes, AjustesCompactaReal.tsx). `soloPc` (desde el celular): se elige de
 * la lista que acepta el motor (`TOPES_CELULAR`); escribir otro número es de la PC.
 */
function Fila({ fam, b, cambiar, rol, real, soloPc = false }: { fam: Familia; b: Borrador; cambiar: (b: Borrador) => void; rol: Rol; real?: ReactNode; soloPc?: boolean }) {
  const presets = soloPc ? TOPES_CELULAR : COMPACTAR_PRESETS;
  const valor = topeEfectivo(b, fam, rol);
  const preset = valor !== null && (presets as readonly number[]).includes(valor);
  const [abierto, setAbierto] = useState(false);
  const [texto, setTexto] = useState(valor !== null && !preset ? kDeTope(valor) : "");
  const otro = valor !== null && !preset ? true : abierto;
  const r = topeDeK(texto);
  const nombre = rol === "lideres" ? t("ajustes.mdlCompactarLider", { modelo: NOMBRE[fam] }) : NOMBRE[fam];
  const elegir = (v: number | null) => {
    setAbierto(false);
    setTexto("");
    cambiar(ponerTope(b, fam, v, rol));
  };
  const escribir = (x: string) => {
    setTexto(x);
    const c = topeDeK(x);
    if (c.valor !== null) cambiar(ponerTope(b, fam, c.valor, rol));
  };
  return (
    <div className="mdl-compactar-fila" role="group" aria-label={t("ajustes.mdlCompactarDe", { modelo: nombre })}>
      <span className="mdl-compactar-nom">
        {NOMBRE[fam]}
        {esPredeterminado(b, fam, rol) && valor !== null ? <span className="pn-unidad"> · {t("ajustes.mdlCompactarPorDefecto")}</span> : null}
      </span>
      <div className="pn-chips">
        <button type="button" className="pn-chip-f" aria-pressed={valor === null} onClick={() => elegir(null)}>
          {t("ajustes.mdlCompactarNativo")}
        </button>
        {presets.map((n) => (
          <button key={n} type="button" className="pn-chip-f" aria-pressed={valor === n} onClick={() => elegir(n)}>
            {kDeTope(n)} k
          </button>
        ))}
        <button type="button" className="pn-chip-f" aria-pressed={otro} disabled={soloPc} data-tip={soloPc ? t("ajustes.aaSoloPc") : undefined} onClick={() => setAbierto(true)}>
          {t("ajustes.mdlCompactarOtro")}
        </button>
      </div>
      {otro ? (
        <div className="pn-campo-fila">
          <input
            className="pn-campo pn-campo-num"
            type="number"
            inputMode="numeric"
            min={COMPACTAR_MIN_K}
            max={COMPACTAR_MAX_K}
            step={10}
            disabled={soloPc}
            value={texto}
            placeholder={valor === null ? "300" : kDeTope(valor)}
            aria-label={t("ajustes.mdlCompactarOtroDe", { modelo: nombre })}
            aria-invalid={!!r.error}
            onChange={(e) => escribir(e.target.value)}
          />
          <span className="pn-unidad">k</span>
        </div>
      ) : null}
      {r.error && otro ? (
        <div className="bv-error pn-campo-error" role="alert">
          {t("ajustes.errCompactarRango", { min: COMPACTAR_MIN_K, max: COMPACTAR_MAX_K })}
        </div>
      ) : null}
      {real}
    </div>
  );
}

function NotaCompactarFilas({ b, cambiar }: { b: Borrador; cambiar: (b: Borrador) => void }) {
  const activa = b.notaCompactar ?? true;
  const pctStr = b.notaCompactarPct ?? String(NOTA_PCT_DEFECTO);
  const tareaOn = b.notaCompactarTarea ?? true;
  const tareaStr = b.notaCompactarTareaPct ?? String(NOTA_TAREA_PCT_DEFECTO);
  const pctRes = pctNotaDe(pctStr, NOTA_PCT_MIN, NOTA_PCT_MAX);
  const tareaRes = pctNotaDe(tareaStr, NOTA_TAREA_PCT_MIN, NOTA_TAREA_PCT_MAX);
  const pctVista = pctRes.valor ?? NOTA_PCT_DEFECTO;
  const tareaVista = tareaRes.valor ?? NOTA_TAREA_PCT_DEFECTO;

  return (
    <>
      <div className="mdl-compactar-tit mdl-compactar-igual">
        <span>{t("ajustes.mdlNotaActiva")}</span>
        <Interruptor activo={activa} alCambiar={(v) => cambiar(ponerNotaCompactar(b, v))} aria-label={t("ajustes.mdlNotaActiva")} />
      </div>
      <p className="pn-alt">{t("ajustes.mdlNotaActivaQue")}</p>

      {activa ? (
        <>
          <div className="mdl-compactar-fila">
            <span className="mdl-compactar-nom">{t("ajustes.mdlNotaPct", { n: pctVista })}</span>
            <div className="pn-campo-fila">
              <input
                className="pn-campo pn-campo-num"
                type="number"
                inputMode="numeric"
                min={NOTA_PCT_MIN}
                max={NOTA_PCT_MAX}
                step={5}
                value={pctStr}
                aria-label={t("ajustes.mdlNotaPctLabel")}
                aria-invalid={pctRes.error}
                onChange={(e) => cambiar(ponerNotaCompactarPct(b, e.target.value))}
              />
              <span className="pn-unidad">%</span>
            </div>
            {pctRes.error ? (
              <div className="bv-error pn-campo-error" role="alert">
                {t("ajustes.errNotaPctRango", { min: NOTA_PCT_MIN, max: NOTA_PCT_MAX })}
              </div>
            ) : null}
          </div>
          <p className="pn-alt">{t("ajustes.mdlNotaPctQue")}</p>

          <div className="mdl-compactar-tit mdl-compactar-igual">
            <span>{t("ajustes.mdlNotaTarea", { n: tareaVista })}</span>
            <Interruptor activo={tareaOn} alCambiar={(v) => cambiar(ponerNotaCompactarTarea(b, v))} aria-label={t("ajustes.mdlNotaTareaLabel")} />
          </div>
          {tareaOn ? (
            <div className="mdl-compactar-fila">
              <span className="mdl-compactar-nom">{t("ajustes.mdlNotaTareaLabel")}</span>
              <div className="pn-campo-fila">
                <input
                  className="pn-campo pn-campo-num"
                  type="number"
                  inputMode="numeric"
                  min={NOTA_TAREA_PCT_MIN}
                  max={NOTA_TAREA_PCT_MAX}
                  step={5}
                  value={tareaStr}
                  aria-label={t("ajustes.mdlNotaTareaLabel")}
                  aria-invalid={tareaRes.error}
                  onChange={(e) => cambiar(ponerNotaCompactarTareaPct(b, e.target.value))}
                />
                <span className="pn-unidad">%</span>
              </div>
              {tareaRes.error ? (
                <div className="bv-error pn-campo-error" role="alert">
                  {t("ajustes.errNotaPctRango", { min: NOTA_TAREA_PCT_MIN, max: NOTA_TAREA_PCT_MAX })}
                </div>
              ) : null}
            </div>
          ) : null}
          <p className="pn-alt">{t("ajustes.mdlNotaTareaQue")}</p>
        </>
      ) : null}
      <p className="pn-alt">{t("ajustes.mdlNotaSinMotores")}</p>
    </>
  );
}

/** Lo que hace Trama para que retomar un chat largo no gaste de más (electron/compacta-quieto.ts y chat-limpio.ts). */
function ChatsLargosFilas({ b, cambiar }: { b: Borrador; cambiar: (b: Borrador) => void }) {
  return (
    <>
      <div className="mdl-compactar-tit mdl-compactar-igual">
        <span>{t("ajustes.mdlQuieto")}</span>
        <Interruptor activo={b.compactarQuieto ?? true} alCambiar={(v) => cambiar({ ...b, compactarQuieto: v })} aria-label={t("ajustes.mdlQuieto")} />
      </div>
      <p className="pn-alt">{t("ajustes.mdlQuietoQue")}</p>
      <div className="mdl-compactar-tit mdl-compactar-igual">
        <span>{t("ajustes.mdlLimpio")}</span>
        <Interruptor activo={b.chatLimpio ?? false} alCambiar={(v) => cambiar({ ...b, chatLimpio: v })} aria-label={t("ajustes.mdlLimpio")} />
      </div>
      <p className="pn-alt">{t("ajustes.mdlLimpioQue")}</p>
    </>
  );
}

export function AutocompactFilas({ b, cambiar, soloPc = false }: { b: Borrador; cambiar: (b: Borrador) => void; soloPc?: boolean }) {
  const igual = b.autocompactLider === null;
  const medidas = useCompacta(b);
  const igualOrquestador = b.autocompactOrquestador === null;
  const manual = b.orquestacion.presetContexto === "manual";
  const presets: { id: BorradorTipo["orquestacion"]["presetContexto"]; nota: string }[] = [
    { id: "ahorro", nota: t("ajustes.mdlPresetAhorroQue") },
    { id: "equilibrado", nota: t("ajustes.mdlPresetEquilibradoQue") },
    { id: "profundo", nota: t("ajustes.mdlPresetProfundoQue") },
    { id: "manual", nota: "" },
  ];
  return (
    <div className="mdl-compactar">
      <section className="mdl-compactar-grupo">
        <div className="mdl-compactar-tit">{t("ajustes.mdlCompactarOrquestadorWorkers")}</div>
        <div className="pn-chips" role="group" aria-label={t("ajustes.mdlPresetContexto")}>
          {presets.map((p) => <button key={p.id} type="button" className="pn-chip-f" aria-pressed={b.orquestacion.presetContexto === p.id} onClick={() => cambiar(ponerPresetContextoOrq(b, p.id))}>{t(`ajustes.mdlPreset${p.id[0]!.toUpperCase()}${p.id.slice(1)}` as never)}</button>)}
        </div>
        {!manual ? <p className="pn-alt">{presets.find((p) => p.id === b.orquestacion.presetContexto)?.nota}</p> : <>
          <div className="mdl-compactar-tit">{t("ajustes.mdlCompactarWorkers")}</div>
          {AUTOCOMPACT_FAMILIAS.map((f) => <Fila key={f} fam={f} b={b} cambiar={cambiar} rol="workers" soloPc={soloPc} />)}
          <div className="mdl-compactar-tit mdl-compactar-igual"><span>{t("ajustes.mdlCompactarOrquestadorIgual")}</span><Interruptor activo={igualOrquestador} alCambiar={(v) => cambiar(separarOrquestador(b, !v))} aria-label={t("ajustes.mdlCompactarOrquestadorIgual")} /></div>
          {igualOrquestador ? null : AUTOCOMPACT_FAMILIAS.map((f) => <Fila key={`o-${f}`} fam={f} b={b} cambiar={cambiar} rol="orquestador" soloPc={soloPc} />)}
        </>}
      </section>
      <section className="mdl-compactar-grupo">
        <div className="mdl-compactar-tit">{t("ajustes.mdlCompactarLideres")}</div>
      <div className="mdl-compactar-tit mdl-compactar-igual">
        <span>{t("ajustes.mdlCompactarIgual")}</span>
        <Interruptor activo={igual} alCambiar={(v) => cambiar(separarLideres(b, !v))} aria-label={t("ajustes.mdlCompactarIgual")} />
      </div>
      <CompactaAvisos medidas={medidas} />
      {igual ? <CompactaResumen b={b} medidas={medidas} /> : AUTOCOMPACT_FAMILIAS.map((f) => <Fila key={`l-${f}`} fam={f} b={b} cambiar={cambiar} rol="lideres" soloPc={soloPc} real={<CompactaA fam={f} medidas={medidas} />} />)}
      </section>
      {soloPc ? <p className="pn-solo-pc">{t("ajustes.aaSoloPc")}</p> : null}
      <fieldset disabled={soloPc} className={`mdl-compactar${soloPc ? " pn-cerrado" : ""}`}>
        <NotaCompactarFilas b={b} cambiar={cambiar} />
        <ChatsLargosFilas b={b} cambiar={cambiar} />
      </fieldset>
    </div>
  );
}
