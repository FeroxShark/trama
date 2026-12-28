// Una parada del Recorrido: lo que dijo el chat, sus imágenes (antes y ahora del mismo tamaño) y la franja para contestar.
import { Maximize2 } from "lucide-react";
import type { ReactNode } from "react";
import type { FotoGaleria } from "../hilo/visor-zoom";
import { t } from "../i18n";
import { partirFrase } from "./logica";
import type { Paso } from "./pasos";
import type { SrcDe } from "./Respuesta";

export type AbrirFoto = (lista: FotoGaleria[], i: number, desde: HTMLElement) => void;

const rotulo = (r: "antes" | "ahora" | null) => (r === "antes" ? t("recorrido.antes") : r === "ahora" ? t("recorrido.ahora") : null);
const tituloDe = (p: Paso) => (p.tipo === "fallo" ? t("recorrido.titulo.fallo") : p.tipo === "termino" ? t("recorrido.titulo.termino") : t("recorrido.titulo.pregunta"));

export function Parada({ paso, nombre, srcDe, alAbrirFoto, inerte, children }: { paso: Paso; nombre: string; srcDe: SrcDe; alAbrirFoto: AbrirFoto; inerte: boolean; children: ReactNode }) {
  const [titulo, resto] = partirFrase(paso.frase);
  const fotos = paso.imagenes.flatMap((i) => {
    const src = srcDe(i.foto);
    return src ? [{ ...i, src }] : [];
  });
  const galeria: FotoGaleria[] = fotos.map((f) => ({ clave: `recorrido:${f.foto.ruta}`, src: f.src }));
  return (
    <section className="rc-parada" data-id={paso.id} data-fotos={fotos.length || undefined} inert={inerte}>
      <div className="rc-dicho">
        <h1>{titulo || tituloDe(paso)}</h1>
        {resto ? <p>{resto}</p> : null}
      </div>
      {fotos.length ? (
        <div className="rc-ver rc-dip">
          {fotos.map((f, i) => {
            const r = rotulo(f.rotulo);
            const alt = r ? t("recorrido.imagenDe", { cual: r, chat: nombre }) : t("recorrido.imagen", { n: i + 1, chat: nombre });
            return (
              <figure key={f.foto.ruta}>
                {r ? <figcaption>{r}</figcaption> : null}
                <button type="button" className="rc-foto" data-ancha={f.foto.ancho > f.foto.alto * 1.2 ? "" : undefined} aria-label={t("recorrido.agrandar", { cual: alt })} onClick={(e) => alAbrirFoto(galeria, i, e.currentTarget)}>
                  <img src={f.src} alt={alt} draggable={false} />
                  <span className="rc-foto-mas" aria-hidden="true">
                    <Maximize2 size={16} strokeWidth={2} />
                  </span>
                </button>
              </figure>
            );
          })}
        </div>
      ) : (
        <div className="rc-ver" />
      )}
      {children}
    </section>
  );
}
