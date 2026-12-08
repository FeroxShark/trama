// Las otras máquinas de trama (maquinas.json) sin tocar JSON: cómo se llama esta máquina y de qué color sale, y las otras de la tailnet,
// que se eligen con un toque de la lista de `tailscale status` (o se cargan a mano). Es el mismo formulario en el paso «Tus máquinas»
// de la bienvenida y en Ajustes (un diálogo, `abrirMaquinas`). Lo guarda el main, que vuelve a validar con el parser de maquinas.json.
// La lógica pura está en maquinas-logica.ts; los textos son maq.* (es.ts y en.ts). Se aplica al reiniciar Trama.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import type { Equipos } from "../../electron/maquinas-equipos";
import type { VistaMaquinas } from "../../electron/maquinas-escribir";
import { fuentePaneles } from "../datos/paneles";
import { useFoco } from "../foco";
import { MODO } from "../modo";
import { t, textoMain, type ClaveSola } from "../i18n";
import { useIdioma } from "../i18n/react";
import { mensaje } from "../puente";
import { Boton, Chip } from "../ui/componentes";
import { IcCerrar, IcOk, ICONO } from "../ui/iconos";
import {
  agregarFila,
  aEntrada,
  alternarEquipo,
  cambiarFila,
  conNombre,
  COLORES,
  desdeVista,
  estaEnLista,
  primerError,
  quitarFila,
  validar,
  type Errores,
  type Form,
} from "./maquinas-logica";
import "./maquinas-panel.css";

/** El estado del formulario y lo que pasa con él (la carga, el guardado). `guardar` lanza con el motivo si no se puede. */
export type Maquinas = {
  vista: VistaMaquinas | null;
  form: Form | null;
  equipos: Equipos | null;
  cargaError: string | null;
  intento: boolean;
  errores: Errores | null;
  ocupado: boolean;
  cambiar: (fn: (f: Form) => Form) => void;
  guardar: () => Promise<void>;
};

export function useMaquinas(activo: boolean): Maquinas {
  const [vista, setVista] = useState<VistaMaquinas | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [equipos, setEquipos] = useState<Equipos | null>(null);
  const [cargaError, setCargaError] = useState<string | null>(null);
  const [intento, setIntento] = useState(false);
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    if (!activo) return;
    let vivo = true;
    fuentePaneles.maquinasConfig().then(
      (v) => {
        if (!vivo) return;
        setVista(v);
        setForm(desdeVista(v));
      },
      (e) => vivo && setCargaError(textoMain(mensaje(e))),
    );
    // Los equipos de la tailnet van aparte: si no contestan, se ofrece cargar a mano.
    fuentePaneles.equiposTailnet().then(
      (e) => vivo && setEquipos(e),
      () => vivo && setEquipos({ estado: "sinTailscale" }),
    );
    return () => void (vivo = false);
  }, [activo]);

  const cambiar = (fn: (f: Form) => Form) => setForm((f) => (f ? fn(f) : f));
  const errores = form ? validar(form) : null;

  const guardar = async () => {
    if (!form) throw new Error(t("bv.noCarga"));
    setIntento(true);
    const primero = primerError(validar(form));
    // Lo que no vale se dice aquí, sin mandar nada: el main igual lo volvería a validar.
    if (primero) throw new Error(t(primero as ClaveSola));
    setOcupado(true);
    try {
      const v = await fuentePaneles.guardarMaquinas(aEntrada(form));
      setVista(v);
      setForm(desdeVista(v));
      setIntento(false);
    } finally {
      setOcupado(false);
    }
  };

  return { vista, form, equipos, cargaError, intento, errores, ocupado, cambiar, guardar };
}

/** El formulario (sin pie): esta máquina, las otras de la lista y los equipos de la tailnet. Lo usan el paso y el diálogo. */
export function CuerpoMaquinas({ m }: { m: Maquinas }) {
  useIdioma();
  const { form, equipos, errores, intento, cambiar, vista } = m;
  if (!form || !errores) return <p className="mq-nota">{m.cargaError ?? t("maq.cargando")}</p>;

  /** El error de un campo, sólo después de intentar guardar (y con palabras, no sólo con el color). */
  const err = (k: ClaveSola | null) => (intento && k ? <span className="mq-err">{t(k)}</span> : null);

  return (
    <div className="mq">
      <section className="mq-sec" aria-labelledby="mq-esta-t">
        <h3 id="mq-esta-t" className="mq-sub">
          {t("maq.esta")}
        </h3>
        <div className="mq-campos">
          <label className="mq-lab">
            <span>{t("maq.nombre")}</span>
            <input
              className="mq-campo"
              value={form.nombre}
              aria-invalid={intento && errores.nombre !== null}
              onChange={(e) => cambiar((f) => conNombre(f, e.target.value))}
            />
            {err(errores.nombre)}
          </label>
          <label className="mq-lab">
            <span>{t("maq.id")}</span>
            <input
              className="mq-campo mq-id"
              value={form.esta}
              aria-invalid={intento && errores.esta !== null}
              onChange={(e) => cambiar((f) => ({ ...f, esta: e.target.value.toLowerCase(), idTocado: true }))}
            />
            {err(errores.esta)}
          </label>
        </div>
        <fieldset className="mq-colores">
          <legend className="mq-lab">{t("maq.color")}</legend>
          <div className="mq-sw-lista" role="radiogroup" aria-label={t("maq.color")}>
            {COLORES.map((c) => {
              const puesto = form.color === c.hex;
              return (
                <button
                  key={c.id}
                  type="button"
                  role="radio"
                  aria-checked={puesto}
                  aria-label={t("maq.colorDe", { nombre: t(c.clave) })}
                  className="mq-sw"
                  style={{ background: c.hex }}
                  onClick={() => cambiar((f) => ({ ...f, color: c.hex }))}
                >
                  {puesto ? <IcOk size={14} strokeWidth={2.4} aria-hidden="true" /> : null}
                </button>
              );
            })}
          </div>
        </fieldset>
      </section>

      <section className="mq-sec" aria-labelledby="mq-otras-t">
        <h3 id="mq-otras-t" className="mq-sub">
          {t("maq.otras")}
        </h3>
        {form.filas.length > 0 ? (
          <ul className="mq-filas">
            {form.filas.map((r) => (
              <li key={r.key} className="mq-fila">
                <div className="mq-fila-campos">
                  <label className="mq-lab">
                    <span>{t("maq.nombre")}</span>
                    <input className="mq-campo" value={r.nombre} onChange={(e) => cambiar((f) => cambiarFila(f, r.key, { nombre: e.target.value }))} />
                  </label>
                  <label className="mq-lab">
                    <span>{t("maq.id")}</span>
                    <input
                      className="mq-campo mq-id"
                      value={r.id}
                      aria-invalid={intento && errores.filas[r.key] !== null}
                      onChange={(e) => cambiar((f) => cambiarFila(f, r.key, { id: e.target.value.toLowerCase() }))}
                    />
                  </label>
                  <label className="mq-lab mq-url-l">
                    <span>{t("maq.direccion")}</span>
                    <input
                      className="mq-campo mq-url"
                      value={r.url}
                      aria-invalid={intento && errores.filas[r.key] !== null}
                      onChange={(e) => cambiar((f) => cambiarFila(f, r.key, { url: e.target.value }))}
                    />
                  </label>
                  <button type="button" className="mq-quitar" aria-label={t("maq.quitarDe", { nombre: r.nombre || r.id || t("maq.direccion") })} onClick={() => cambiar((f) => quitarFila(f, r.key))}>
                    <IcCerrar size={14} aria-hidden="true" />
                  </button>
                </div>
                {err(errores.filas[r.key])}
              </li>
            ))}
          </ul>
        ) : null}

        <h4 id="mq-eq-t" className="mq-sub mq-sub-2">
          {t("maq.equipos")}
        </h4>
        {equipos === null ? (
          <p className="mq-nota">{t("maq.buscando")}</p>
        ) : equipos.estado === "sinTailscale" ? (
          <p className="mq-nota">{t("maq.sinTailscale")}</p>
        ) : equipos.estado === "apagado" ? (
          <p className="mq-nota">{t("maq.apagado")}</p>
        ) : equipos.equipos.length === 0 ? (
          <p className="mq-nota">{t("maq.sinEquipos")}</p>
        ) : (
          <ul className="mq-equipos" aria-labelledby="mq-eq-t">
            {equipos.equipos.map((e) => {
              const en = estaEnLista(form, e);
              return (
                <li key={`${e.id}-${e.url ?? e.nombre}`} className="mq-equipo" data-en-lista={en || undefined}>
                  <div className="mq-equipo-txt">
                    <span className="mq-equipo-n">{e.nombre}</span>
                    {e.sistema ? <span className="mq-equipo-d">{e.sistema}</span> : null}
                  </div>
                  <div className="mq-chips">
                    <Chip tono={e.enLinea ? "ok" : undefined}>{e.enLinea ? t("maq.enLinea") : t("maq.sinConexion")}</Chip>
                    {e.mismoUsuario ? null : <Chip>{t("maq.ajena")}</Chip>}
                    {e.etiquetado ? <Chip>{t("maq.etiquetada")}</Chip> : null}
                    {e.url === null ? <Chip>{t("maq.sinIp")}</Chip> : null}
                  </div>
                  <Boton disabled={e.url === null} onClick={() => cambiar((f) => alternarEquipo(f, e))}>
                    {en ? (
                      <>
                        <IcOk size={14} strokeWidth={2.4} aria-hidden="true" /> {t("maq.agregada")}
                      </>
                    ) : (
                      t("maq.agregar")
                    )}
                  </Boton>
                </li>
              );
            })}
          </ul>
        )}
        <button type="button" className="mq-aMano" onClick={() => cambiar(agregarFila)}>
          {t("maq.aMano")}
        </button>
      </section>

      {vista?.roto ? (
        <p className="mq-aviso" role="status">
          {t("maq.roto", { motivo: vista.roto })}
        </p>
      ) : null}
      <p className="mq-nota">{t("maq.celular")}</p>
    </div>
  );
}

// --- el diálogo (desde Ajustes) -------------------------------------------------------------------------------------------

let abierta = MODO.captura === "maquinas-config";
const oyentes = new Set<() => void>();
const poner = (v: boolean) => {
  abierta = v;
  oyentes.forEach((o) => o());
};
const suscribir = (f: () => void) => (oyentes.add(f), () => void oyentes.delete(f));

export const abrirMaquinas = () => poner(true);
const cerrarDialogo = () => poner(false);

export function MaquinasDialogo() {
  const va = useSyncExternalStore(suscribir, () => abierta);
  return va ? <Dialogo /> : null;
}

function Dialogo() {
  useIdioma();
  const caja = useRef<HTMLDivElement>(null);
  useFoco(caja, { alCerrar: cerrarDialogo });
  const m = useMaquinas(true);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);

  const guardarYa = () => {
    setAviso(null);
    m.guardar().then(
      () => setAviso({ ok: true, texto: t("maq.guardado") }),
      (e) => setAviso({ ok: false, texto: t("maq.guardarFallo", { motivo: textoMain(mensaje(e)) }) }),
    );
  };

  return createPortal(
    <div className="at" onClick={(e) => e.target === e.currentTarget && cerrarDialogo()}>
      <div ref={caja} className="at-caja mq-caja" role="dialog" aria-modal="true" aria-labelledby="mq-titulo" tabIndex={-1}>
        <header className="mq-cab">
          <h2 id="mq-titulo" className="mq-h">
            {t("maq.titulo")}
          </h2>
          <button type="button" className="mq-x" aria-label={t("maq.cerrar")} onClick={cerrarDialogo}>
            <IcCerrar {...ICONO} />
          </button>
        </header>
        <div className="mq-cuerpo">
          <CuerpoMaquinas m={m} />
        </div>
        <footer className="mq-pie">
          <span className="mq-est" role={aviso && !aviso.ok ? "alert" : "status"} data-ok={aviso?.ok || undefined}>
            {aviso?.texto ?? ""}
          </span>
          <Boton primario onClick={guardarYa} disabled={m.ocupado || !m.form}>
            {m.ocupado ? t("maq.guardando") : t("maq.guardar")}
          </Boton>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
