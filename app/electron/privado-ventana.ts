type Emisor = { on(ev: string, fn: (...a: any[]) => void): unknown };
type Navegacion = { isSameDocument?: boolean; isMainFrame?: boolean };

export function vigilarPrivado(ventana: Emisor & { webContents: Emisor }, pedir: (motivo: string) => void) {
  ventana.on("hide", () => pedir("oculta"));
  ventana.on("closed", () => pedir("oculta"));
  ventana.webContents.on("render-process-gone", () => pedir("murio"));
  ventana.webContents.on("did-start-navigation", (detalles: Navegacion, _url?: string, enElMismoDocumento?: boolean, principal?: boolean) => {
    // Electron 44 trae los datos en el evento. Las versiones anteriores los pasan como argumentos.
    const mismoDocumento = detalles?.isSameDocument ?? enElMismoDocumento;
    const marcoPrincipal = detalles?.isMainFrame ?? principal;
    if (marcoPrincipal === true && mismoDocumento === false) pedir("recarga");
  });
}
