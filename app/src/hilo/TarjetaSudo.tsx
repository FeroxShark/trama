// Tarjeta de pedido de sudo en el chat de un líder (arriba de la caja, junto a PedidoPermiso).
// Sigue la misma piel de isla que la tarjeta de pregunta del chat (tarjeta-pregunta.css).
// El comando se lee entero (ComandoSudo.tsx) y para escribir la contraseña hay que decir «Ya lo leí», que vale para ese comando, en esa máquina
// y con esos guiones; editarlo es otro paso, y después se lee de nuevo.
// Seguridad: la contraseña vive sólo en el input no controlado (ref) y se limpia en el acto al aprobar o rechazar;
// nunca pasa a un store global, a localStorage ni a la consola.
import { memo, useCallback, useEffect, useId, useMemo, useRef, useState, type FocusEvent, type FormEvent } from "react";
import { BadgeCheck, Check, Clock, Copy, Eye, Folder, ListChecks, LockOpen, Monitor, Pencil, RotateCw, ShieldAlert, ShieldQuestion, TriangleAlert, X } from "lucide-react";
import { CARPETA_SUDO, escaparDireccion, escaparInvisibles, porQueNoCorre } from "../../electron/sudo-comando";
import { esTactil } from "../angosto";
import { copiarConAviso } from "../copiar";
import { Reloj } from "../barra/piezas";
import { idioma, t as tr } from "../i18n";
import { useIdioma } from "../i18n/react";
import { MODO } from "../modo";
import { main, mensaje, type Main } from "../puente";
import type { Pintor } from "../reloj";
import { ArchivosSudo, ComandoSudo, useArchivosSudo } from "./ComandoSudo";
import {
  errorDeRespuestaSudo,
  esComandoEditado,
  fallidasDe,
  fixtureSudo,
  hayQueReleer,
  leidoDe,
  llaveLeido,
  nombreMaquina,
  normalizarPedidosSudo,
  pedidosDeLider,
  restanteSudo,
  textoDeErrorSudo,
  trasDestrabar,
  venceEnMs,
  type ErrorSudo,
  type PedidoSudoVista,
  type PuenteSudo,
} from "./sudo-logica";
import { abrirColaSudo } from "./sudo-espera-vivo";
import "./tarjeta-sudo.css";

type ConSudo = Main & { sudo?: PuenteSudo };

export function puenteSudo(): PuenteSudo | null {
  const m = (main as ConSudo | null)?.sudo;
  if (m) return m;
  if (typeof window === "undefined") return null;
  return (window as { hilos?: { sudo?: PuenteSudo } }).hilos?.sudo ?? null;
}

/**
 * Muestra todos los pedidos de sudo pendientes del líder abierto (`sid`), en una pila sobre la caja.
 */
export const TarjetasSudo = memo(function TarjetasSudo({ sid }: { sid: string }) {
  useIdioma();
  const esCaptura = MODO.captura === "lider-sudo";
  const puente = useMemo(() => (esCaptura ? null : puenteSudo()), [esCaptura]);
  const [lista, setLista] = useState<PedidoSudoVista[]>(() =>
    esCaptura ? fixtureSudo(sid, MODO.variante, Date.now(), idioma() === "en") : [],
  );

  // En la captura fija (`lider-sudo`) los datos salen del fixture, sin tocar ningún puente real.
  useEffect(() => {
    if (esCaptura) {
      setLista(fixtureSudo(sid, MODO.variante, Date.now(), idioma() === "en"));
      return;
    }
    if (!puente || !sid) {
      setLista([]);
      return;
    }
    let vivo = true;
    const cargar = async () => {
      try {
        const crudo = await puente.pendientes();
        if (vivo) setLista(normalizarPedidosSudo(crudo));
      } catch {
        // Si el puente todavía no contestó o falló la lectura inicial, no rompe el chat.
      }
    };
    void cargar();
    const soltar = puente.alCambiar((dato?: unknown) => {
      if (!vivo) return;
      if (Array.isArray(dato)) setLista(normalizarPedidosSudo(dato));
      else void cargar();
    });
    return () => {
      vivo = false;
      soltar();
    };
  }, [esCaptura, puente, sid]);

  const demoPuente = useMemo<PuenteSudo | null>(() => {
    if (!esCaptura) return null;
    return {
      pendientes: async () => lista,
      aprobar: async (id, _comando, clave) => {
        if (clave === "mal") return { ok: false, error: "clave_incorrecta" };
        setLista((prev) => prev.filter((p) => p.id !== id));
        return { ok: true };
      },
      rechazar: async (id) => {
        setLista((prev) => prev.filter((p) => p.id !== id));
        return { ok: true };
      },
      alCambiar: () => () => {},
    };
  }, [esCaptura, lista]);

  const activos = useMemo(() => pedidosDeLider(lista, sid), [lista, sid]);
  // Las contraseñas que fallaron en las últimas 24 h, con un pedido a la vista (se vuelve a mirar cuando cambia: un intento malo lo cambia).
  const [fallidas, setFallidas] = useState(esCaptura && MODO.variante === "desconocido" ? 2 : 0);
  useEffect(() => {
    if (!activos.length || !puente?.historial) return;
    let vivo = true;
    puente.historial().then((h) => vivo && setFallidas(fallidasDe(h)), () => {});
    return () => void (vivo = false);
  }, [activos, puente]);
  const canal = puente ?? demoPuente;
  if (!activos.length || !canal) return null;

  return (
    <div className="tsudo-pila" data-sudo-pila="">
      <FallidasSudo n={fallidas} />
      {activos.map((p) => (
        <TarjetaSudo key={p.id} pedido={p} puente={canal} />
      ))}
      {/* Con más de uno esperando (de éste o de otro líder), se resuelven de corrido con la contraseña escrita una vez. */}
      {lista.length > 1 ? (
        <button type="button" className="capsula tsudo-juntos" data-alto="boton" onClick={abrirColaSudo}>
          <ListChecks size={15} strokeWidth={2} aria-hidden="true" />
          <span>{tr("sudo.verJuntos", { n: lista.length })}</span>
        </button>
      ) : null}
    </div>
  );
});

/** El error en palabras. */
export function decirErrorSudo(e: ErrorSudo, maquina: string): string {
  const x = textoDeErrorSudo(e, maquina);
  if (!x) return e.detalle ?? tr("sudo.errorGenerico");
  return "v" in x ? tr(x.k as "sudo.claveTope", x.v as { min: number }) : tr(x.k);
}

/** El aviso de contraseñas que fallaron (también en Ajustes: AjustesSudo.tsx). */
export function FallidasSudo({ n }: { n: number }) {
  if (n < 1) return null;
  return (
    <div className="tsudo-fallidas" role="status" data-sudo-fallidas={n}>
      <TriangleAlert size={15} strokeWidth={2.2} aria-hidden="true" />
      <span>{n === 1 ? tr("sudo.fallidas1") : tr("sudo.fallidas", { n })}</span>
    </div>
  );
}

/** El botón que saca la traba, después de mirar por qué sudo no aceptó la contraseña. `alListo`: lo que se dice ahora (`null`: ya se puede). */
export function DestrabarSudo({ alListo }: { alListo: (queda: ErrorSudo | null) => void }) {
  const [va, setVa] = useState(false);
  const destrabar = () => {
    setVa(true);
    const p = MODO.captura ? null : puenteSudo();
    void (p?.destrabar?.() ?? Promise.resolve(null))
      .then(trasDestrabar, () => trasDestrabar(null))
      .then((queda) => {
        setVa(false);
        alListo(queda);
      });
  };
  return (
    <button type="button" className="capsula tsudo-destrabar" data-alto="boton" disabled={va} onClick={destrabar}>
      <LockOpen size={15} strokeWidth={2} aria-hidden="true" />
      <span>{tr("sudo.destrabar")}</span>
    </button>
  );
}

/** Quién pide: el líder reconocido por su proceso, o el aviso de que no se sabe (con ícono y palabras, no sólo color). */
export function QuienPide({ origen }: { origen: PedidoSudoVista["origen"] }) {
  const quien = escaparDireccion(origen.nombre);
  if (origen.comprobado)
    return (
      <p className="tsudo-quien" data-sudo-origen="comprobado">
        <BadgeCheck size={15} strokeWidth={2} aria-hidden="true" />
        <span>{quien ? tr("sudo.pide", { quien }) : tr("sudo.pideSinNombre")}</span>
        <span className="tsudo-comprobado">{origen.proyecto ? `${escaparDireccion(origen.proyecto)} · ${tr("sudo.comprobado")}` : tr("sudo.comprobado")}</span>
      </p>
    );
  return (
    <div className="tsudo-quien tsudo-desconocido" data-sudo-origen="desconocido" role="note">
      <ShieldQuestion size={16} strokeWidth={2} aria-hidden="true" />
      <span>
        <b>{tr("sudo.desconocido")}</b> {quien ? tr("sudo.desconocidoDice", { quien }) : tr("sudo.desconocidoQue")}
      </span>
    </div>
  );
}

/** Una tarjeta individual de pedido de sudo. */
export const TarjetaSudo = memo(function TarjetaSudo({
  pedido,
  puente,
}: {
  pedido: PedidoSudoVista;
  puente: PuenteSudo;
}) {
  useIdioma();
  const baseId = useId();
  const idTit = `${baseId}-tit`;
  const idCmd = `${baseId}-cmd`;
  const idClave = `${baseId}-clave`;
  const idErr = `${baseId}-err`;

  const tarjetaRef = useRef<HTMLElement>(null);
  const claveRef = useRef<HTMLInputElement>(null);

  const [comando, setComando] = useState(() =>
    MODO.captura === "lider-sudo" && MODO.variante === "editado"
      ? "sudo systemctl reload caddy.service"
      : pedido.comando,
  );
  const [editando, setEditando] = useState(false);
  const [leido, setLeido] = useState<string | null>(null);
  const [tieneClave, setTieneClave] = useState(false);
  const [ocupado, setOcupado] = useState<null | "aprobar" | "rechazar">(null);
  const [errorLocal, setErrorLocal] = useState<ErrorSudo | null>(null);
  const [errorServidorOculto, setErrorServidorOculto] = useState(false);

  const venceMs = venceEnMs(pedido.vence);
  const [vencido, setVencido] = useState(() => venceMs > 0 && venceMs <= Date.now());

  // Si el servidor actualiza `pedido.error`, vuelve a mostrarse hasta que el usuario reintente.
  useEffect(() => {
    setErrorServidorOculto(false);
  }, [pedido.error]);

  // Al desmontar la tarjeta, vaciar siempre el input de contraseña.
  useEffect(() => {
    const el = claveRef.current;
    return () => {
      if (el) el.value = "";
    };
  }, []);

  // Un solo timer para marcar vencimiento exacto sin re-renderizar cada segundo.
  useEffect(() => {
    if (venceMs <= 0) {
      setVencido(false);
      return;
    }
    const falta = venceMs - Date.now();
    if (falta <= 0) {
      setVencido(true);
      return;
    }
    setVencido(false);
    if (MODO.quieto) return;
    const t = window.setTimeout(() => setVencido(true), Math.min(2_147_483_647, falta));
    return () => window.clearTimeout(t);
  }, [venceMs]);

  // En celular, si el teclado virtual achica el viewport mientras un campo de esta tarjeta tiene foco, lo mantiene a la vista.
  useEffect(() => {
    const vv = typeof window !== "undefined" ? window.visualViewport : null;
    if (!vv) return;
    const alRedimensionar = () => {
      const raiz = tarjetaRef.current;
      const activo = document.activeElement;
      if (raiz && activo instanceof HTMLElement && raiz.contains(activo)) {
        activo.scrollIntoView({ block: "nearest" });
      }
    };
    vv.addEventListener("resize", alRedimensionar);
    return () => vv.removeEventListener("resize", alRedimensionar);
  }, []);

  const limpiarClave = useCallback(() => {
    if (claveRef.current) claveRef.current.value = "";
    setTieneClave(false);
  }, []);

  const enfocarCampo = useCallback((ev: FocusEvent<HTMLElement>) => {
    const el = ev.currentTarget;
    requestAnimationFrame(() => {
      el.scrollIntoView({ block: "nearest", behavior: MODO.quieto ? "auto" : "smooth" });
    });
  }, []);

  const pintorTiempo = useMemo<Pintor>(
    () => (ahoraS) => {
      const r = restanteSudo(pedido.vence, ahoraS * 1000);
      if (r.vencido) return { texto: tr("sudo.vencido"), en: Infinity };
      return { texto: tr("sudo.venceEn", { t: r.texto }), en: r.en };
    },
    [pedido.vence],
  );

  const editado = esComandoEditado(pedido.comando, comando);
  const noCorre = porQueNoCorre(comando);
  const [guiones, releer] = useArchivosSudo(puente, pedido.id, comando, pedido.maquina, !editando && !vencido && noCorre === null);
  const archivos = guiones.estado === "listo" ? guiones.archivos : [];
  // Lo de una carpeta temporal se copia; lo que no se lee como es, sólo se rechaza.
  const temporal = noCorre === "temporal" || (guiones.estado === "no" && guiones.porque === "temporal");
  const hosts = pedido.host ? { [pedido.maquina]: pedido.host } : {};
  const llave = llaveLeido(comando, pedido.maquina, hosts, archivos);
  // En la captura de una contraseña mala, ya se leyó.
  const yaLeido = leido === llave || (MODO.captura === "lider-sudo" && (MODO.variante === "error" || MODO.variante === "trabado" || MODO.variante === "leido"));
  const listo = yaLeido && !editando && noCorre === null && guiones.estado === "listo";
  // Cambió lo que se había leído: la contraseña escrita no queda esperando.
  useEffect(() => {
    if (!listo) limpiarClave();
  }, [listo, limpiarClave]);

  const errorEfectivo: ErrorSudo | null =
    errorLocal ??
    (pedido.error && !errorServidorOculto
      ? errorDeRespuestaSudo({ error: pedido.error })
      : null);

  const textoError = temporal || (noCorre && !editando) ? decirErrorSudo({ claveIncorrecta: false, detalle: temporal ? "temporal" : noCorre }, pedido.maquina) : errorEfectivo ? decirErrorSudo(errorEfectivo, pedido.maquina) : null;

  const aprobar = async (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    if (!listo) return;
    const clave = claveRef.current?.value ?? "";
    // Vacía el campo en el acto, antes de esperar la respuesta del proceso principal.
    limpiarClave();
    if (!clave || !comando.trim() || ocupado !== null || vencido) return;
    setOcupado("aprobar");
    setErrorLocal(null);
    setErrorServidorOculto(true);
    try {
      const res = await puente.aprobar(pedido.id, comando, clave, leidoDe(pedido.maquina, hosts, archivos));
      const err = errorDeRespuestaSudo(res);
      setOcupado(null);
      if (err) {
        setErrorLocal(err);
        if (hayQueReleer(err)) {
          setLeido(null);
          releer();
        } else if (!esTactil()) requestAnimationFrame(() => claveRef.current?.focus());
      }
    } catch (e) {
      setOcupado(null);
      setErrorLocal(errorDeRespuestaSudo(undefined, mensaje(e)));
      if (!esTactil()) requestAnimationFrame(() => claveRef.current?.focus());
    }
  };

  const rechazar = async () => {
    if (ocupado !== null) return;
    limpiarClave();
    setOcupado("rechazar");
    setErrorLocal(null);
    setErrorServidorOculto(true);
    try {
      const res = await puente.rechazar(pedido.id);
      const err = errorDeRespuestaSudo(res);
      setOcupado(null);
      if (err) setErrorLocal(err);
    } catch (e) {
      setOcupado(null);
      setErrorLocal(errorDeRespuestaSudo(undefined, mensaje(e)));
    }
  };

  // Hasta destrabarlo no se prueba ninguna.
  const trabada = errorEfectivo?.clave === "trabada";
  const puedeAprobar = listo && !trabada && ocupado === null && !vencido && tieneClave && Boolean(comando.trim());

  return (
    <section
      ref={tarjetaRef}
      className="pide tsudo isla"
      data-sin-comprobar={!pedido.origen.comprobado || undefined}
      aria-labelledby={idTit}
      aria-busy={ocupado !== null || undefined}
      data-sudo=""
    >
      <form className="tsudo-form" onSubmit={aprobar} autoComplete="off">
        <div className="tsudo-cab">
          <h3 id={idTit} className="tsudo-tit">
            <ShieldAlert className="tsudo-ico" size={17} strokeWidth={2} aria-hidden="true" />
            <span>{tr("sudo.titulo")}</span>
          </h3>
          <div className="tsudo-meta">
            <span className="tsudo-chip" data-sudo-maquina="">
              <Monitor size={13} strokeWidth={2} aria-hidden="true" />
              <span>{tr("sudo.maquina", { maquina: nombreMaquina(pedido.maquina, hosts) })}</span>
            </span>
            <span className="tsudo-chip">
              <Folder size={13} strokeWidth={2} aria-hidden="true" />
              <span>{tr("sudo.carpeta", { carpeta: CARPETA_SUDO })}</span>
            </span>
            <span className="tsudo-tiempo" data-vencido={vencido || undefined}>
              <Clock size={13} strokeWidth={2} aria-hidden="true" />
              <Reloj pintor={pintorTiempo} />
            </span>
          </div>
        </div>

        <QuienPide origen={pedido.origen} />

        {pedido.motivo ? (
          <p className="tsudo-motivo">{escaparDireccion(pedido.motivo)}</p>
        ) : null}

        <div className="tsudo-bloque">
          <div className="tsudo-et-fila">
            {editando ? (
              <label htmlFor={idCmd} className="tsudo-et">
                {tr("sudo.comando")}
              </label>
            ) : (
              <span className="tsudo-et">{tr("sudo.comando")}</span>
            )}
            {editado ? (
              <span className="tsudo-editado" data-sudo-editado="">
                <Pencil size={12} strokeWidth={2.2} aria-hidden="true" />
                <span>{tr("sudo.editado")}</span>
              </span>
            ) : null}
            {noCorre === "invisibles" || vencido ? null : (
              <button type="button" className="tsudo-editar" aria-pressed={editando} disabled={ocupado !== null} onClick={() => setEditando((e) => !e)}>
                {editando ? <Check size={14} strokeWidth={2} aria-hidden="true" /> : <Pencil size={14} strokeWidth={2} aria-hidden="true" />}
                <span>{tr(editando ? "sudo.editarListo" : "sudo.editar")}</span>
              </button>
            )}
          </div>
          {editando ? (
            <textarea
              id={idCmd}
              className="pozo tsudo-cmd"
              // Sin `field-sizing` (un navegador de antes) el alto sale de acá.
              rows={comando.split("\n").length}
              value={comando}
              disabled={ocupado !== null || vencido}
              autoFocus
              spellCheck={false}
              autoCorrect="off"
              autoCapitalize="off"
              autoComplete="off"
              onFocus={enfocarCampo}
              // Lo que se pega trae a veces caracteres que no se ven: quedan a la vista, y corre lo que se lee.
              onChange={(ev) => setComando(escaparInvisibles(ev.target.value))}
            />
          ) : (
            <>
              <ComandoSudo comando={comando} />
              {temporal || noCorre ? null : <ArchivosSudo vista={guiones} maquina={pedido.maquina} />}
            </>
          )}
        </div>

        <div className="tsudo-pie">
          <div className="tsudo-bloque tsudo-clave-bloque">
            <label htmlFor={idClave} className="tsudo-et">
              {tr("sudo.clave")}
            </label>
            <input
              ref={claveRef}
              id={idClave}
              className="pozo capsula tsudo-clave"
              type="password"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              enterKeyHint="done"
              placeholder={tr(listo ? "sudo.clavePh" : "sudo.clavePrimero")}
              disabled={!listo || trabada || ocupado !== null || vencido}
              aria-invalid={errorEfectivo?.claveIncorrecta || undefined}
              aria-describedby={textoError ? idErr : undefined}
              onFocus={enfocarCampo}
              onChange={(ev) => {
                setTieneClave(ev.currentTarget.value.length > 0);
                if (errorLocal) setErrorLocal(null);
                if (pedido.error && !errorServidorOculto) setErrorServidorOculto(true);
              }}
            />
          </div>

          <div className="tsudo-acciones">
            {temporal ? (
              <button type="button" className="capsula tsudo-aprobar" data-alto="boton" onClick={() => void copiarConAviso(comando)}>
                <Copy size={15} strokeWidth={2} aria-hidden="true" />
                <span>{tr("tablero.copiar")}</span>
              </button>
            ) : noCorre ? null : guiones.estado === "no" ? (
              <button type="button" className="capsula tsudo-aprobar" data-alto="boton" onClick={releer}>
                <RotateCw size={15} strokeWidth={2} aria-hidden="true" />
                <span>{tr("sudo.archivoReintentar")}</span>
              </button>
            ) : listo ? (
              <button type="submit" className="capsula tsudo-aprobar" data-alto="boton" disabled={!puedeAprobar}>
                <Check size={15} strokeWidth={2.2} aria-hidden="true" />
                <span>{tr(ocupado === "aprobar" ? "sudo.aprobando" : "sudo.aprobar")}</span>
              </button>
            ) : (
              <button
                type="button"
                className="capsula tsudo-aprobar"
                data-alto="boton"
                disabled={editando || vencido || ocupado !== null || guiones.estado === "mirando" || !comando.trim()}
                onClick={() => {
                  setLeido(llave);
                  setErrorLocal(null);
                  if (!esTactil()) requestAnimationFrame(() => claveRef.current?.focus());
                }}
              >
                <Eye size={15} strokeWidth={2} aria-hidden="true" />
                <span>{tr("sudo.colaLei")}</span>
              </button>
            )}
            <button
              type="button"
              className="capsula tsudo-rechazar"
              data-alto="boton"
              disabled={ocupado !== null}
              onClick={() => void rechazar()}
            >
              <X size={15} strokeWidth={2.2} aria-hidden="true" />
              <span>{tr(ocupado === "rechazar" ? "sudo.rechazando" : "sudo.rechazar")}</span>
            </button>
          </div>
        </div>

        {textoError ? (
          <div id={idErr} className="tsudo-error" role="alert">
            <TriangleAlert size={15} strokeWidth={2.2} aria-hidden="true" />
            <span className="tsudo-error-txt">{textoError}</span>
            {trabada ? (
              <DestrabarSudo
                alListo={(queda) => {
                  setErrorServidorOculto(true);
                  setErrorLocal(queda);
                }}
              />
            ) : null}
          </div>
        ) : null}
      </form>
    </section>
  );
});
