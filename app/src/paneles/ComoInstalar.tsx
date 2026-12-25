import { URL_INSTALAR_GROK } from "../datos/grok";
import { t } from "../i18n";

/** Los programas que hay que tener para cada proveedor, con su página oficial de instalación. */
export const INSTALAR = {
  claude: { programa: "Claude Code", url: "https://code.claude.com/docs/en/setup" },
  google: { programa: "Antigravity CLI (agy)", url: "https://antigravity.google/docs/cli-getting-started" },
  chatgpt: { programa: "Codex CLI", url: "https://github.com/openai/codex" },
  grok: { programa: "Grok CLI", url: URL_INSTALAR_GROK },
} as const;

/** «No está instalado»: qué hace falta y dónde se baja. Lo usan la bienvenida y Plan y cupos. */
export function ComoInstalar({ id }: { id: keyof typeof INSTALAR }) {
  const { programa, url } = INSTALAR[id];
  return (
    <>
      {t("cu.instalar", { programa })}{" "}
      <a className="wk-aa-enlace" href={url} target="_blank" rel="noopener noreferrer">
        {t("cu.instalarEnlace")}
      </a>
    </>
  );
}
