// Ajustes > General > «Memoria buscable» (docs/diseno/memoria-buscable.md, pedazo 13): interruptor, estado del índice con
// «Reindexar ahora», máquinas, carpetas extra y modelo. Apagada, sólo el interruptor y qué hace. El estado va siempre en palabras.
// El control (sin React) lee y escribe por `datos/fuente.ts`; la vista no usa hooks. Lo prueba tests/ajustes-memoria-buscable.test.ts.
import { useEffect, useState, useSyncExternalStore, type FormEvent } from "react";
import { X } from "lucide-react";
import {
  estadoMemoria,
  fuente,
  guardarConfigMemoria,
  leerConfigMemoria,
  reindexarMemoria,
  type Maquinas,
} from "../datos/fuente";
import { anotarSabido, sabido } from "../datos/sabido";
import { idioma, t, textoMain } from "../i18n";
import { useIdioma } from "../i18n/react";
import type { ConfigVistaMemoria, EstadoMemoria } from "../puente";
import { pintorHace } from "../tiempo";
import { Chip, Interruptor } from "../ui/componentes";
import { IcAtencion, IcOk, ICONO } from "../ui/iconos";
import type { FilaDato } from "./AjustesEditar";

const MODELOS: readonly ConfigVistaMemoria["modelo"][] = ["embeddinggemma-300m", "multilingual-e5-small"];
const FUENTES = [
  ["hilo", "memoria.fuente.hilos"],
  ["memoria", "memoria.fuente.notas"],
  ["tablero", "memoria.fuente.tablero"],
  ["doc", "memoria.fuente.documentos"],
] as const;

export type VistaDatos = {
  config: ConfigVistaMemoria | null;
  estado: EstadoMemoria | null;
  maquinas: Maquinas | null;
  /** Falló leer o guardar la config, o pedir el reindexado. */
  error: string | null;
  /** Falló leer el estado del índice. */
  errorEstado: string | null;
  /** La carpeta que se está escribiendo. */
  nueva: string;
  guardando: boolean;
  reindexando: boolean;
};

export type ControlMemoria = ReturnType<typeof crearControlMemoria>;

export function crearControlMemoria() {
  let v: VistaDatos = { config: sabido("memoria-config") ?? null, estado: sabido("memoria-estado") ?? null, maquinas: sabido("memoria-maquinas") ?? null, error: null, errorEstado: null, nueva: "", guardando: false, reindexando: false };
  const oyentes = new Set<() => void>();
  const poner = (mas: Partial<VistaDatos>) => {
    v = { ...v, ...mas };
    if (v.config && mas.config) v.config = anotarSabido("memoria-config", v.config);
    if (v.estado && mas.estado) v.estado = anotarSabido("memoria-estado", v.estado);
    if (v.maquinas && mas.maquinas) v.maquinas = anotarSabido("memoria-maquinas", v.maquinas);
    for (const f of oyentes) f();
  };

  const refrescar = async () => {
    const r = await estadoMemoria();
    if (r.ok) poner({ estado: r.datos, errorEstado: null });
    else poner({ errorEstado: r.error });
  };

  /** El cambio se ve al toque; si no se puede guardar, vuelve a como estaba. */
  const guardar = async (cambios: Partial<ConfigVistaMemoria>) => {
    const antes = v.config;
    if (!antes || v.guardando) return;
    poner({ config: { ...antes, ...cambios }, guardando: true, error: null });
    const r = await guardarConfigMemoria(cambios);
    if (!r.ok) return poner({ config: antes, guardando: false, error: r.error });
    poner({ config: r.datos, guardando: false });
    await refrescar();
  };

  return {
    leer: () => v,
    suscribir: (f: () => void) => {
      oyentes.add(f);
      return () => void oyentes.delete(f);
    },
    refrescar,
    ponerMaquinas: (maquinas: Maquinas) => poner({ maquinas }),
    cargar: async () => {
      const [c] = await Promise.all([
        leerConfigMemoria(),
        refrescar(),
        fuente.maquinas().then(
          (maquinas) => poner({ maquinas }),
          () => {},
        ),
      ]);
      if (c.ok) poner({ config: c.datos, error: null });
      else poner({ error: c.error });
    },
    activar: (activada: boolean) => void guardar({ activada }),
    elegirModelo: (modelo: ConfigVistaMemoria["modelo"]) => {
      if (modelo !== v.config?.modelo) void guardar({ modelo });
    },
    escribir: (nueva: string) => poner({ nueva }),
    agregarCarpeta: () => {
      const carpeta = v.nueva.trim();
      if (!carpeta || !v.config || v.guardando || v.config.carpetasExtra.includes(carpeta)) return;
      poner({ nueva: "" });
      void guardar({ carpetasExtra: [...v.config.carpetasExtra, carpeta] });
    },
    quitarCarpeta: (carpeta: string) => {
      if (v.config) void guardar({ carpetasExtra: v.config.carpetasExtra.filter((c) => c !== carpeta) });
    },
    reindexar: async () => {
      if (v.reindexando) return;
      poner({ reindexando: true, error: null });
      const r = await reindexarMemoria();
      if (!r.ok) return poner({ reindexando: false, error: r.error });
      await refrescar();
      poner({ reindexando: false });
    },
  };
}

const numero = (n: number) => n.toLocaleString(idioma());

/** Los renglones del estado del índice: qué hay, cómo busca y cuándo pasó por última vez. */
function renglones(v: VistaDatos, ahora: number) {
  const e = v.estado;
  const fallo = v.errorEstado ?? e?.servicio?.ultimoError ?? null;
  if (v.errorEstado) return <p className="pn-error">{t("memoria.ajustes.estado.error", { motivo: textoMain(v.errorEstado) })}</p>;
  if (!e) return <p className="pn-que">{t("maq.cargando")}</p>;
  if (!e.activa) return <p className="pn-que">{t("memoria.ajustes.estado.apagado")}</p>;

  const i = e.indice;
  const fragmentos = i?.fragmentos ?? 0;
  const enCurso = e.servicio?.enCurso === true;
  // Con todo vectorizado la búsqueda es híbrida aunque el servicio no haya embebido nada desde que arrancó.
  const hibrido = e.servicio?.modo === "hibrido" || (fragmentos > 0 && i?.sinVector === 0);
  const sinModelo = !hibrido && !enCurso && !!e.servicio?.ultimaPasada && (i?.sinVector ?? 0) > 0;
  const pasada = e.servicio?.ultimaPasada || e.ultima_barrida;
  const total = FUENTES.reduce((n, [f]) => n + (i?.documentos[f] ?? 0), 0);
  return (
    <>
      {fallo ? (
        <p className="pn-error">{t("memoria.ajustes.estado.error", { motivo: textoMain(fallo) })}</p>
      ) : (
        <p className="pn-que">
          {enCurso
            ? t("memoria.ajustes.estado.indexando", { n: numero(fragmentos - (i?.sinVector ?? 0)), total: numero(fragmentos) })
            : t("memoria.ajustes.estado.listo", { n: numero(fragmentos) })}
        </p>
      )}
      {sinModelo ? <p className="pn-que">{t("memoria.ajustes.estado.sinModelo")}</p> : null}
      <p className="pn-que">{t("memoria.modo", { modo: t(hibrido ? "memoria.modo.hibrido" : "memoria.modo.palabras") })}</p>
      {pasada ? <p className="pn-que">{t("riel.actualizado", { hace: pintorHace(Math.floor(pasada / 1000))(Math.floor(ahora / 1000)).texto })}</p> : null}
      <div className="pn-chips" role="group" aria-label={t("memoria.filtros")}>
        <Chip>{t("memoria.fuente.todas", { n: numero(total) })}</Chip>
        {FUENTES.map(([f, clave]) => (
          <Chip key={f}>{t(clave, { n: numero(i?.documentos[f] ?? 0) })}</Chip>
        ))}
      </div>
    </>
  );
}

export function VistaMemoria({ v, control, Dato, ahora }: { v: VistaDatos; control: ControlMemoria; Dato: FilaDato; ahora: number }) {
  const c = v.config;
  const trabajando = v.reindexando || v.estado?.servicio?.enCurso === true;
  const m = v.maquinas;
  return (
    <section className="pn-sec">
      <h2 className="pn-h">{t("memoria.ajustes.titulo")}</h2>
      <Dato nombre="memoria.ajustes.activar" que="memoria.ajustes.activarAyuda">
        <Interruptor activo={c?.activada === true} alCambiar={control.activar} disabled={!c || v.guardando} aria-label={t("memoria.ajustes.activar")} />
      </Dato>
      {v.error ? (
        <p className="pn-error" role="alert">
          {textoMain(v.error)}
        </p>
      ) : null}
      {c?.activada ? (
        <>
          <div className="pn-dato" data-opc="memoria.ajustes.estado">
            <div className="pn-dato-txt" role="status">
              <div className="pn-nom">{t("memoria.ajustes.estado")}</div>
              {renglones(v, ahora)}
            </div>
            <div className="pn-val">
              <button type="button" className="btn2" data-reindexar disabled={trabajando} onClick={() => void control.reindexar()}>
                {t(trabajando ? "memoria.ajustes.reindexando" : "memoria.ajustes.reindexar")}
              </button>
            </div>
          </div>
          {m ? (
            <div className="pn-dato">
              <div className="pn-dato-txt">
                <div className="pn-nom">{t("maq.titulo")}</div>
                <p className="pn-que">
                  {m.esta.nombre} · {t("maq.esta")}
                </p>
                {m.otras.map((o) => (
                  <p key={o.id} className="pn-que">
                    {o.nombre} · {t(o.estado === "sinConexion" ? "maq.sinConexion" : o.estado === "conectando" ? "maq.cargando" : "maq.enLinea")}
                  </p>
                ))}
                {m.otras
                  .filter((o) => o.estado === "sinConexion")
                  .map((o) => (
                    <p key={o.id} className="pn-que">
                      <Chip tono="aviso">
                        <IcAtencion {...ICONO} aria-hidden="true" />
                        {t("memoria.maquinaSinConexion", { maquina: o.nombre })}
                      </Chip>
                    </p>
                  ))}
              </div>
            </div>
          ) : null}
          <Dato nombre="memoria.ajustes.carpetas" que="memoria.ajustes.carpetasAyuda">
            <ul className="pn-disp" aria-label={t("memoria.ajustes.carpetas")}>
              {c.carpetasExtra.map((carpeta) => (
                <li key={carpeta}>
                  <span className="pn-disp-nom">{carpeta}</span>
                  <button
                    type="button"
                    className="pn-quitar"
                    disabled={v.guardando}
                    aria-label={t("memoria.ajustes.carpetaQuitar", { carpeta })}
                    data-tip={t("memoria.ajustes.carpetaQuitar", { carpeta })}
                    onClick={() => control.quitarCarpeta(carpeta)}
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
            <form
              className="pn-campo-fila"
              data-agregar
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                control.agregarCarpeta();
              }}
            >
              <input
                className="pn-campo"
                data-carpeta
                type="text"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="~/"
                aria-label={t("memoria.ajustes.carpetaAgregar")}
                value={v.nueva}
                onChange={(e) => control.escribir(e.target.value)}
              />
              <button type="submit" className="btn2" disabled={v.guardando || !v.nueva.trim()}>
                {t("memoria.ajustes.carpetaAgregar")}
              </button>
            </form>
          </Dato>
          <Dato nombre="memoria.ajustes.modelo" que="memoria.ajustes.modeloAyuda">
            <div className="pn-chips" role="group" aria-label={t("memoria.ajustes.modelo")}>
              {MODELOS.map((modelo) => (
                <button
                  key={modelo}
                  type="button"
                  className="pn-chip-f"
                  data-modelo={modelo}
                  aria-pressed={c.modelo === modelo}
                  disabled={v.guardando}
                  onClick={() => control.elegirModelo(modelo)}
                >
                  {c.modelo === modelo ? <IcOk {...ICONO} aria-hidden="true" /> : null}
                  {modelo}
                </button>
              ))}
            </div>
          </Dato>
        </>
      ) : null}
    </section>
  );
}

/** Cada cuánto se vuelve a leer el estado: seguido mientras indexa, tranquilo si no. */
const REFRESCO_INDEXANDO_MS = 1_500;
const REFRESCO_MS = 10_000;

export function MemoriaBuscable({ Dato }: { Dato: FilaDato }) {
  useIdioma();
  const [control] = useState(crearControlMemoria);
  const v = useSyncExternalStore(control.suscribir, control.leer);
  const activada = v.config?.activada === true;
  const enCurso = v.estado?.servicio?.enCurso === true;

  useEffect(() => {
    void control.cargar();
    return fuente.alCambiarMaquinas(control.ponerMaquinas);
  }, [control]);
  useEffect(() => {
    if (!activada) return;
    const id = setInterval(() => void control.refrescar(), enCurso ? REFRESCO_INDEXANDO_MS : REFRESCO_MS);
    return () => clearInterval(id);
  }, [control, activada, enCurso]);

  return <VistaMemoria v={v} control={control} Dato={Dato} ahora={Date.now()} />;
}
