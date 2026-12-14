// Fila de un chat en la lista lateral de Privado: selección, renombrar en línea y borrar con confirmación.
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Check, Pencil, Trash2 } from "lucide-react";
import { t } from "../i18n/index.ts";
import { CLAVE_ACTIVIDAD, type EstadoActividad } from "./actividad.ts";
import { MarcaActividad } from "./MarcaActividad.tsx";
import { Tooltip } from "../ui/apoyo.tsx";

type Props = {
  id: string;
  titulo: string;
  meta: string;
  estado?: EstadoActividad | null;
  activo: boolean;
  bloqueado: boolean;
  alAbrir: () => void;
  alRenombrar: (titulo: string) => Promise<boolean>;
  alBorrar: () => Promise<boolean>;
};

export function FilaChat({ titulo, meta, estado, activo, bloqueado, alAbrir, alRenombrar, alBorrar }: Props) {
  const [editando, setEditando] = useState(false);
  const [borrando, setBorrando] = useState(false);
  const [texto, setTexto] = useState(titulo);
  const [guardando, setGuardando] = useState(false);
  const campo = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editando) {
      campo.current?.focus();
      campo.current?.select();
    }
  }, [editando]);

  async function guardarNombre(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const limpio = texto.replace(/\s+/g, " ").trim();
    if (!limpio || guardando) return;
    setGuardando(true);
    const ok = await alRenombrar(limpio);
    setGuardando(false);
    if (ok) setEditando(false);
  }

  async function confirmarBorrado() {
    if (guardando || bloqueado) return;
    setGuardando(true);
    const ok = await alBorrar();
    setGuardando(false);
    if (ok) setBorrando(false);
  }

  if (editando) {
    return <form className="pv-chat-editar" onSubmit={(e) => void guardarNombre(e)} onKeyDown={(e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setEditando(false);
      }
    }}>
      <input
        ref={campo}
        type="text"
        value={texto}
        maxLength={80}
        disabled={guardando}
        aria-label={t("privado.chat.renombrarCampo")}
        spellCheck={false}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        onChange={(e) => setTexto(e.currentTarget.value)}
      />
      <div className="pv-altas pv-alta-acciones">
        <button type="button" disabled={guardando} onClick={() => setEditando(false)}>{t("privado.cancelar")}</button>
        <button type="submit" className="pv-primario" disabled={guardando || !texto.trim()}>{t("privado.chat.guardar")}</button>
      </div>
    </form>;
  }

  return <div className="pv-chat-item" data-activo={activo ? "" : undefined}>
    <div className="pv-chat-fila">
      <Tooltip texto={[titulo, meta, estado && t(CLAVE_ACTIVIDAD[estado])].filter(Boolean).join(" · ")} alPaso>
        <button
          className="pv-fila pv-enlace-chat"
          type="button"
          aria-current={activo ? "true" : undefined}
          onClick={alAbrir}
        >
          <span className="pv-chat-texto">
            <span className="pv-chat-titulo">{titulo}</span>
            <span className="pv-chat-meta">{estado && <><MarcaActividad estado={estado} /> </>}{meta}</span>
          </span>
          {activo && <Check size={14} aria-hidden />}
        </button>
      </Tooltip>
      <div className="pv-chat-acc">
        <Tooltip texto={t("privado.chat.renombrar")} alPaso>
          <button
            type="button"
            className="pv-chat-ic"
            aria-label={t("privado.chat.renombrar")}
            disabled={guardando}
            onClick={() => {
              setBorrando(false);
              setTexto(titulo);
              setEditando(true);
            }}
          >
            <Pencil size={13} aria-hidden />
          </button>
        </Tooltip>
        <Tooltip texto={bloqueado ? t("privado.chat.borrarOcupado") : t("privado.chat.borrar")} alPaso>
          <button
            type="button"
            className="pv-chat-ic"
            aria-label={t("privado.chat.borrar")}
            aria-expanded={borrando}
            disabled={guardando || bloqueado}
            onClick={() => setBorrando((b) => !b)}
          >
            <Trash2 size={13} aria-hidden />
          </button>
        </Tooltip>
      </div>
    </div>
    {borrando && (
      <div className="pv-chat-conf" role="alertdialog" aria-label={t("privado.chat.borrarConfirmar")} onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          setBorrando(false);
        }
      }}>
        <p className="pv-chat-conf-texto">{t("privado.chat.borrarConfirmar")}</p>
        <div className="pv-altas pv-alta-acciones">
          <button type="button" disabled={guardando} onClick={() => setBorrando(false)}>{t("privado.cancelar")}</button>
          <button type="button" className="pv-peligro" disabled={guardando || bloqueado} onClick={() => void confirmarBorrado()}>
            {t("privado.chat.borrarSi")}
          </button>
        </div>
      </div>
    )}
  </div>;
}
