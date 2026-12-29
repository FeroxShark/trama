// Varias cuentas por proveedor, la parte que comparten Ajustes > Plan y cupos y la bienvenida: la lista que dice el CLI `cuentas`
// (`useCuentas`), una cuenta con su nombre editable, si está conectada y sus acciones (`CuentaFila`) y "Conectar otra cuenta"
// (`AgregarCuenta`). Quien tiene una sola cuenta por proveedor sólo ve ese botón; sin el comando `cuentas` no se ve nada.
// El login lo hace la persona en una terminal de la PC (el motor la abre y espera); después se vuelve a preguntar `--verificar`.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Unplug } from "lucide-react";
import { Boton, Chip, Interruptor } from "../ui/componentes";
import { ICONO, IcEditar, IcMas } from "../ui/iconos";
import { fuente } from "../datos/fuente";
import { deProveedor, type ListaCuentas, type PerfilCuenta, type ProveedorCuenta, type ResultadoCuenta } from "../datos/cuentas";
import { useSabido } from "../datos/sabido";
import { t, textoMain } from "../i18n";
import { useIdioma } from "../i18n/react";

/** Las mismas cuentas con los mismos nombres y planes, sin mirar lo que sólo dice la verificada. */
export function mismasCuentas(a: ListaCuentas | null, b: ListaCuentas): boolean {
  const firma = (l: ListaCuentas) => JSON.stringify(l.cuentas.map((c) => [c.id, c.nombre, c.defecto, c.preferida, c.plan, c.planClaude]));
  return a !== null && firma(a) === firma(b);
}

/** La lista de cuentas: primero la rápida y enseguida la verificada (pregunta el login a cada CLI, tarda). Al volver a la ventana se vuelve a verificar. */
export function useCuentas(): { lista: ListaCuentas | null; mirar: () => void; /** `lista` se leyó desde que se abrió (no es la de la vez anterior). */ fresca: boolean } {
  const [lista, setLista] = useSabido<ListaCuentas | null>("cuentas-varias", null);
  const [fresca, setFresca] = useState(false);
  const ultima = useRef(lista);
  const vivo = useRef(true);
  const vuelta = useRef(0);
  useEffect(() => {
    vivo.current = true;
    return () => void (vivo.current = false);
  }, []);
  const mirar = useCallback(() => {
    const mia = ++vuelta.current;
    const poner = (l: ListaCuentas | null) => {
      if (!vivo.current || mia !== vuelta.current) return;
      ultima.current = l;
      setLista(l);
      setFresca(true);
    };
    void fuente.listaCuentas(false).then((l) => {
      // La rápida no sabe quién está conectado: con las mismas cuentas ya a la vista se espera la verificada, sin mostrar «sin dato» en el medio.
      if (!l || !mismasCuentas(ultima.current, l)) poner(l);
      if (l) void fuente.listaCuentas(true).then(poner, () => undefined);
    }, () => undefined);
  }, []);
  useEffect(() => {
    mirar();
    window.addEventListener("focus", mirar);
    return () => window.removeEventListener("focus", mirar);
  }, [mirar]);
  return { lista, mirar, fresca };
}

export const cuentasDe = deProveedor;

const textoError = (r: Extract<ResultadoCuenta, { ok: false }>) => textoMain(r.error);

/** El nombre de la cuenta: un botón que al tocarlo se vuelve campo; Enter o salir del campo guarda, Esc deja el que estaba. */
export function Nombre({ perfil, texto, alGuardar }: { perfil: PerfilCuenta; texto?: string; alGuardar: (nombre: string) => void }) {
  const [editando, setEditando] = useState(false);
  const [valor, setValor] = useState(perfil.nombre);
  const cancelado = useRef(false);
  const cerrar = (guardar: boolean) => {
    setEditando(false);
    const n = valor.trim();
    if (guardar && n && n !== perfil.nombre) alGuardar(n);
  };
  if (!editando)
    return (
      <button
        type="button"
        className="cu-cta-nom"
        aria-label={t("cu.renombrar", { nombre: perfil.nombre })}
        data-tip={t("cu.renombrar", { nombre: perfil.nombre })}
        onClick={() => {
          cancelado.current = false;
          setValor(perfil.nombre);
          setEditando(true);
        }}
      >
        <span className="cu-cta-txt">{texto ?? perfil.nombre}</span>
        <IcEditar {...ICONO} size={12} aria-hidden="true" className="cu-cta-lapiz" />
      </button>
    );
  return (
    <input
      className="pn-campo cu-cta-campo"
      value={valor}
      maxLength={60}
      autoFocus
      spellCheck={false}
      autoComplete="off"
      aria-label={t("cu.nombreCuenta")}
      onChange={(e) => setValor(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          cancelado.current = true;
          cerrar(true);
        } else if (e.key === "Escape") {
          e.stopPropagation();
          cancelado.current = true;
          cerrar(false);
        }
      }}
      onBlur={() => !cancelado.current && cerrar(true)}
    />
  );
}

/** Lo que se le puede hacer a una cuenta (renombrar, conectar, elegirla, quitarla), con su espera y su error: lo comparten `CuentaFila` y el renglón de Plan y cupos. */
export function useAccionesCuenta(perfil: PerfilCuenta, alCambiar: () => void) {
  const [ocupada, setOcupada] = useState<"login" | "guardar" | null>(null);
  const [quitando, setQuitando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const vivo = useRef(true);
  useEffect(() => {
    vivo.current = true;
    return () => void (vivo.current = false);
  }, []);

  const correr = async (como: "login" | "guardar", hacer: () => Promise<ResultadoCuenta>) => {
    setOcupada(como);
    setError(null);
    const r = await hacer().catch((): ResultadoCuenta => ({ ok: false, error: "main.cuentasFallo" }));
    if (!vivo.current) return;
    setOcupada(null);
    if (!r.ok) setError(textoError(r));
    else setQuitando(false);
    alCambiar();
  };

  return {
    ocupada,
    error,
    quitando,
    setQuitando,
    renombrar: (n: string) => void correr("guardar", () => fuente.renombrarCuenta(perfil.id, n)),
    conectar: () => void correr("login", () => fuente.loginCuenta(perfil.id)),
    usar: () => void correr("guardar", () => fuente.preferirCuenta(perfil.id)),
    quitar: (borrar: boolean) => void correr("guardar", () => fuente.quitarCuenta(perfil.id, borrar)),
  };
}

/** Lo que aparece debajo de una cuenta mientras se hace algo: la espera del login, la confirmación de quitar y el error. */
export function AvisosCuenta({ perfil, acc }: { perfil: PerfilCuenta; acc: ReturnType<typeof useAccionesCuenta> }) {
  const [borrar, setBorrar] = useState(false);
  return (
    <>
      {acc.ocupada === "login" ? (
        <div className="cu-cta-nota" role="status">
          {t("cu.esperandoLogin")}
        </div>
      ) : null}
      {acc.quitando ? (
        <div className="cu-cta-quitar" role="group" aria-label={t("cu.quitarPregunta", { nombre: perfil.nombre })}>
          <div className="cu-cta-q">{t("cu.quitarPregunta", { nombre: perfil.nombre })}</div>
          <label className="cu-cta-borrar">
            <Interruptor activo={borrar} alCambiar={setBorrar} aria-label={t("cu.quitarCreds")} />
            <span>
              {t("cu.quitarCreds")}
              <span className="cu-sin"> · {t("cu.quitarQue")}</span>
            </span>
          </label>
          <div className="cu-cta-botones">
            <Boton primario disabled={acc.ocupada !== null} onClick={() => acc.quitar(borrar)}>
              {t("cu.quitar")}
            </Boton>
            <Boton onClick={() => acc.setQuitando(false)}>{t("cu.cancelar")}</Boton>
          </div>
        </div>
      ) : null}
      {acc.error ? (
        <div className="pn-error cu-cta-error" role="alert">
          {acc.error}
        </div>
      ) : null}
    </>
  );
}

/**
 * Una cuenta en la bienvenida: nombre editable, conectada o no, «En uso» o «Usar» (la elegida es la que usan los líderes y workers nuevos de su
 * proveedor; no toca lo que ya corre ni cambia sola cuando se agota el cupo), Conectar y Quitar (la de siempre no se quita). `children`: su cupo.
 * En Ajustes > Plan y cupos la misma cuenta es un renglón de la tela (`CuentaCupo.tsx`).
 */
export function CuentaFila({ perfil, alCambiar, children }: { perfil: PerfilCuenta; alCambiar: () => void; children?: ReactNode }) {
  useIdioma();
  const acc = useAccionesCuenta(perfil, alCambiar);
  return (
    <div className="cu-cta" data-cuenta={perfil.id}>
      <div className="cu-cta-cab">
        <Nombre perfil={perfil} alGuardar={acc.renombrar} />
        {perfil.defecto ? <span className="cu-cta-def">{t("cu.cuentaPrincipal")}</span> : null}
        {perfil.vencida ? (
          <Chip tono="aviso">
            <Unplug size={12} strokeWidth={2.2} aria-hidden="true" />
            {t("cu.vencida")}
          </Chip>
        ) : perfil.logueado === null ? null : perfil.logueado ? <Chip tono="ok">{t("cu.conectado")}</Chip> : <Chip tono="aviso">{t("cu.noConectado")}</Chip>}
        {perfil.preferida ? (
          <span className="cu-cta-uso" data-tip={t("cu.enUsoQue")}>
            <Check size={12} strokeWidth={2.4} aria-hidden="true" />
            {t("cu.enUso")}
          </span>
        ) : null}
        <span className="cu-cta-acc">
          {perfil.preferida || perfil.logueado === false || perfil.vencida ? null : (
            <Boton disabled={acc.ocupada !== null} data-tip={t("cu.usarPrimeroQue")} onClick={acc.usar}>
              {t("cu.usarPrimero")}
            </Boton>
          )}
          {perfil.logueado === false || perfil.vencida ? (
            <Boton disabled={acc.ocupada !== null} onClick={acc.conectar}>
              {t("cu.conectar")}
            </Boton>
          ) : null}
          {perfil.defecto ? null : (
            <Boton disabled={acc.ocupada !== null} aria-expanded={acc.quitando} onClick={() => acc.setQuitando((q) => !q)}>
              {t("cu.quitar")}
            </Boton>
          )}
        </span>
      </div>
      <AvisosCuenta perfil={perfil} acc={acc} />
      {children}
    </div>
  );
}

/** "Conectar otra cuenta": pide un nombre, crea la cuenta y abre su login en una terminal; al terminar vuelve a mirar. */
export function AgregarCuenta({ proveedor, alCambiar }: { proveedor: ProveedorCuenta; alCambiar: () => void }) {
  useIdioma();
  const [abierto, setAbierto] = useState(false);
  const [nombre, setNombre] = useState("");
  const [fase, setFase] = useState<"quieto" | "creando" | "login">("quieto");
  const [error, setError] = useState<string | null>(null);
  const vivo = useRef(true);
  useEffect(() => {
    vivo.current = true;
    return () => void (vivo.current = false);
  }, []);

  const ocupado = fase !== "quieto";
  const crear = async () => {
    const n = nombre.trim();
    if (!n || ocupado) return;
    setError(null);
    setFase("creando");
    const alta = await fuente.agregarCuenta(proveedor, n).catch((): ResultadoCuenta => ({ ok: false, error: "main.cuentasFallo" }));
    if (!vivo.current) return;
    if (!alta.ok || !alta.id) {
      setFase("quieto");
      setError(alta.ok ? textoMain("main.cuentasFallo") : textoError(alta));
      return;
    }
    alCambiar();
    setFase("login");
    const login = await fuente.loginCuenta(alta.id).catch((): ResultadoCuenta => ({ ok: false, error: "main.cuentasFallo" }));
    if (!vivo.current) return;
    setFase("quieto");
    setNombre("");
    if (login.ok) setAbierto(false);
    else setError(`${t("cu.cuentaNueva")} ${textoError(login)}`);
    alCambiar();
  };

  if (!abierto)
    return (
      <div className="cu-otra">
        <Boton onClick={() => setAbierto(true)} data-opc="cu.otraCuenta" aria-expanded={false}>
          <IcMas {...ICONO} size={14} aria-hidden="true" />
          {t("cu.otraCuenta")}
        </Boton>
      </div>
    );
  return (
    <form
      className="cu-otra cu-otra-form"
      onSubmit={(e) => {
        e.preventDefault();
        void crear();
      }}
    >
      <input
        className="pn-campo"
        value={nombre}
        maxLength={60}
        autoFocus
        spellCheck={false}
        autoComplete="off"
        disabled={ocupado}
        placeholder={t("cu.nombreEjemplo")}
        aria-label={t("cu.nombreCuenta")}
        onChange={(e) => setNombre(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && !ocupado) {
            e.stopPropagation();
            setAbierto(false);
          }
        }}
      />
      <div className="cu-cta-botones">
        <Boton type="submit" primario disabled={ocupado || !nombre.trim()}>
          {t("cu.crearConectar")}
        </Boton>
        <Boton disabled={ocupado} onClick={() => setAbierto(false)}>
          {t("cu.cancelar")}
        </Boton>
      </div>
      {fase === "login" ? (
        <div className="cu-cta-nota" role="status">
          {t("cu.esperandoLogin")}
        </div>
      ) : null}
      {error ? (
        <div className="pn-error cu-cta-error" role="alert">
          {error}
        </div>
      ) : null}
    </form>
  );
}
