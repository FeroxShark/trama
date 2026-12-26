"use strict";
// Los canales de la pantalla de la PC que la página de Trama no le puede pedir al motor. El motor de la carcasa corre con
// TRAMA_LOCAL=1, así que su /rpc rechaza lo de SOLO_VENTANA_LOCAL (app/electron/nucleo.ts) como "canal desconocido". Acá se
// atienden en el proceso main de la carcasa, con los mismos nombres de canal que app/electron/ventana-canales.ts.
// Pura: lo de Electron entra por `o.electron`, así lo prueban tests/ventana.test.js y app/tests sin Electron.

const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

// Igual que ID_VALIDO de app/electron/cuentas-varias.ts: el id va a una línea de comando de cmd.exe.
const ID_VALIDO = /^[a-z0-9][a-z0-9._-]{0,63}$/;

/** Los dos textos del menú de la bandeja, ya traducidos por la página (app/electron/bandeja.ts). */
function textosValidos(x) {
  return typeof x?.abrir === "string" && x.abrir.trim() && typeof x?.cerrar === "string" && x.cerrar.trim()
    ? { abrir: x.abrir.slice(0, 80), cerrar: x.cerrar.slice(0, 80) }
    : null;
}

/** Cuántos líderes esperan y el texto de la bandeja (app/electron/espera-aviso.ts). */
function estadoValido(x) {
  if (typeof x?.n !== "number" || !Number.isInteger(x.n) || x.n < 0 || x.n > 999 || typeof x.texto !== "string") return null;
  return { n: x.n, texto: x.texto.slice(0, 120) };
}

/** Una notificación de "te espera": el líder (para abrirlo al tocarla) y sus textos. */
function avisoValido(x) {
  if (typeof x?.sid !== "string" || !x.sid || x.sid.length > 200) return null;
  if (typeof x.titulo !== "string" || !x.titulo.trim() || typeof x.cuerpo !== "string") return null;
  return { sid: x.sid, titulo: x.titulo.slice(0, 120), cuerpo: x.cuerpo.slice(0, 200) };
}

// Lo más que se lee de una imagen elegida a mano, y el lado del logo: los de app/electron/ventana-canales.ts e iconos.ts.
const TOPE_ELEGIDA = 8 * 1024 * 1024;
const LADO_MAX = 64;
const PNG_FIRMA = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Igual que pngDeIco de app/electron/iconos.ts: el PNG más grande que lleva un .ico; `null` si sólo trae mapas de bits. */
function pngDeIco(b) {
  if (b.length < 22 || b.readUInt16LE(0) !== 0 || b.readUInt16LE(2) !== 1) return null;
  let mejor = null;
  for (let i = 0, n = Math.min(b.readUInt16LE(4), 64); i < n; i++) {
    const e = 6 + i * 16;
    if (e + 16 > b.length) break;
    const largo = b.readUInt32LE(e + 8);
    const desde = b.readUInt32LE(e + 12);
    if (desde + largo > b.length || largo < 24) continue;
    const datos = b.subarray(desde, desde + largo);
    if (!datos.subarray(0, 8).equals(PNG_FIRMA)) continue;
    const lado = Math.max(datos.readUInt32BE(16), datos.readUInt32BE(20));
    if (!mejor || lado > mejor.lado) mejor = { lado, datos };
  }
  return mejor?.datos ?? null;
}

/** Igual que logoDeBytes + achicarLogo de app/electron: la imagen como data URL de a lo más LADO_MAX px, o `null` si no se lee. */
function logoDeBytes(crudo, ext, nativeImage) {
  const base = ext.toLowerCase() === ".ico" ? (pngDeIco(crudo) ?? crudo) : crudo;
  const img = nativeImage.createFromBuffer(base);
  if (img.isEmpty()) return null;
  const { width, height } = img.getSize();
  if (width <= LADO_MAX && height <= LADO_MAX) return img.toDataURL();
  const f = LADO_MAX / Math.max(width, height);
  return img.resize({ width: Math.max(1, Math.round(width * f)), height: Math.max(1, Math.round(height * f)), quality: "best" }).toDataURL();
}

// Lo que se abre con la app del sistema (archivo:abrir): igual que `abribleConSistema` de app/electron/archivo-ruta.ts. Imágenes
// (menos SVG), PDF, audio, video, markdown y documentos conocidos; nunca un programa o un script, que abrirlo es ejecutarlo.
const ABRIBLES = new Set(
  ("png jpg jpeg gif webp bmp avif ico pdf md markdown mp3 wav ogg oga m4a flac opus mp4 webm mov m4v ogv " +
    "doc docx dot dotx xls xlsx ppt pptx odt ods odp rtf epub zip 7z rar tar gz tgz bz2 xz psd ai heic heif tif tiff mkv avi wmv flv aac wma 3gp log").split(" "),
);

/** La ruta de Windows (`C:\a\b.pdf`) que vale para abrir: absoluta, sin `..`, sin nulos ni saltos de línea y de un tipo que no se ejecuta; `null` si no. */
function rutaAbrible(x) {
  if (typeof x !== "string") return null;
  const s = x.trim();
  if (!s || s.length > 1024 || /[\u0000-\u001f]/.test(s) || !/^[A-Za-z]:[\\/]/.test(s) || s.split(/[\\/]/).includes("..")) return null;
  const ext = /\.([A-Za-z0-9]+)$/.exec(s)?.[1].toLowerCase();
  return ext && ABRIBLES.has(ext) ? s : null;
}

const IMAGENES = new Set("png jpg jpeg gif webp bmp svg avif ico".split(" "));

/** La ruta de Windows de una imagen que vale para guardar una copia: absoluta, sin `..`, sin nulos ni saltos de línea; `null` si no. */
function rutaImagen(x) {
  if (typeof x !== "string") return null;
  const s = x.trim();
  if (!s || s.length > 1024 || /[\u0000-\u001f]/.test(s) || !/^[A-Za-z]:[\\/]/.test(s) || s.split(/[\\/]/).includes("..")) return null;
  const ext = /\.([A-Za-z0-9]+)$/.exec(s)?.[1].toLowerCase();
  return ext && IMAGENES.has(ext) ? s : null;
}

/**
 * Un manejador por canal: `(evento, ...args) => valor`. `o`:
 *  - electron: { app, BrowserWindow, dialog, clipboard, shell, Notification, nativeImage }
 *  - changelog: la URL de "ver cambios" de Claude Code.
 *  - bandeja: { textos(t), espera(e) } para el menú y la descripción del ícono.
 *  - abrirLogin(id): abre la consola para `cuentas login <id>` (sólo la carcasa nativa sabe hacerlo).
 *  - abrirLimiteReset(): abre la consola con `claude /limit-reset` (los resets de límite de claude.ai).
 *  - abrirAviso(sid): el usuario tocó la notificación de un líder: la ventana se trae y la página abre ese líder.
 *  - versionAnterior: el servicio de Actualizar seguro (version-anterior.js): qué versión anterior hay, volver a ella, el aviso de que se volvió.
 *  - ocupados(): cuántos líderes están respondiendo (se lo pregunta al motor); `null` si no contesta (entonces no se frena la salida).
 *  - antesDeReiniciar(): «reiniciar la ventana» va a salir para volver (main.js anota cómo estaba).
 *  - log(texto): lo que no se puede mostrar al usuario.
 */
function crearCanalesVentana(o) {
  const { app, BrowserWindow, dialog, clipboard, shell, Notification, nativeImage } = o.electron;
  const avisos = new Set();
  const ventanaDe = (e) => BrowserWindow.fromWebContents(e?.sender) ?? BrowserWindow.getAllWindows()[0] ?? null;
  const abrirExterno = (url) => shell.openExternal(url).catch((err) => o.log(`ventana: ${err.message}`));
  const privadoNoDisponible = () => ({ ok: false, error: "falta" });

  function notificar(a) {
    if (!Notification.isSupported()) return;
    const n = new Notification({ title: a.titulo, body: a.cuerpo, silent: true });
    avisos.add(n);
    const soltar = () => void avisos.delete(n);
    n.on("close", soltar);
    n.on("failed", soltar);
    n.on("click", () => {
      soltar();
      o.abrirAviso(a.sid);
    });
    n.show();
  }

  /** Líderes respondiendo según el motor. Con `forzar`, el motor caído o mudo (`null`, 0 o algo raro) no frena: se sale como siempre. */
  async function ocupadosSinForzar(forzar) {
    if (forzar || !o.ocupados) return 0;
    try {
      const n = await o.ocupados();
      return Number.isInteger(n) && n > 0 ? n : 0;
    } catch {
      return 0;
    }
  }

  return {
    // "Cerrar del todo" (la página): con "seguir" la carcasa queda en la bandeja; si no, sale y el motor se apaga con ella.
    // Igual que Linux: con líderes respondiendo y sin `forzar` no hace nada y devuelve cuántos son (la página pide confirmar).
    "app:salir": async (_e, x) => {
      const n = await ocupadosSinForzar(x?.forzar === true);
      if (n > 0) return n;
      if (x?.modo === "seguir") for (const v of BrowserWindow.getAllWindows()) v.hide();
      else app.quit();
      return 0;
    },
    // Lo que "parar todo" hace en la PC (workers y líderes): la carcasa sale igual que el Salir de la bandeja; con líderes respondiendo y sin `forzar`, devuelve cuántos son.
    "app:pararTodo": async (_e, forzar) => {
      const n = await ocupadosSinForzar(forzar === true);
      if (n > 0) return n;
      app.quit();
      return 0;
    },
    "carpeta:elegir": async (e) => {
      const v = ventanaDe(e);
      const r = await (v ? dialog.showOpenDialog(v, { properties: ["openDirectory"] }) : dialog.showOpenDialog({ properties: ["openDirectory"] }));
      return r.canceled ? null : (r.filePaths[0] ?? null);
    },
    // El logo de un proyecto (Ajustes > Proyectos): la imagen elegida ya achicada (data URL), o null si se canceló. Igual que
    // app/electron/ventana-canales.ts. Sin SVG: el selector no lo ofrece (nativeImage no lo lee y no se copió su saneado).
    "archivo:elegirLogo": async (e) => {
      const v = ventanaDe(e);
      const filtros = [{ name: "PNG, JPG, WebP, ICO", extensions: ["png", "jpg", "jpeg", "webp", "ico"] }];
      const r = await (v ? dialog.showOpenDialog(v, { properties: ["openFile"], filters: filtros }) : dialog.showOpenDialog({ properties: ["openFile"], filters: filtros }));
      const archivo = r.canceled ? null : (r.filePaths[0] ?? null);
      if (!archivo) return null;
      const s = await fs.stat(archivo).catch(() => null);
      if (!s?.isFile() || s.size === 0 || s.size > TOPE_ELEGIDA) throw new Error("Esa imagen no sirve como logo (PNG, JPG, WebP o ICO).");
      const url = logoDeBytes(await fs.readFile(archivo), path.extname(archivo), nativeImage);
      if (!url) throw new Error("Esa imagen no sirve como logo (PNG, JPG, WebP o ICO).");
      return url;
    },
    // Un archivo de la actividad de un worker con la app de Windows (app/electron/archivo-abrir.ts): sólo si existe, es un archivo y no es
    // un programa. Una ruta de Linux (o de WSL) no es de esta máquina.
    "archivo:abrir": async (_e, ruta) => {
      const r = rutaAbrible(ruta);
      if (!r) return false;
      try {
        if (!(await fs.stat(r)).isFile()) return false;
        return (await shell.openPath(r)) === "";
      } catch {
        return false;
      }
    },
    // Una carpeta que nombra un mensaje, en el Explorador (app/electron/archivo-abrir.ts): sólo si existe y es una carpeta.
    "archivo:abrirCarpeta": async (_e, ruta) => {
      const s = typeof ruta === "string" ? ruta.trim().replace(/^~(?=$|[\\/])/, os.homedir()) : "";
      if (!s || s.length > 1024 || /[\u0000-\u001f]/.test(s) || !/^[A-Za-z]:[\\/]/.test(s) || s.split(/[\\/]/).includes("..")) return false;
      try {
        if (!(await fs.stat(s)).isDirectory()) return false;
        return (await shell.openPath(s)) === "";
      } catch {
        return false;
      }
    },
    // «Guardar como…» una imagen del visor (app/electron/archivo-guardar.ts): sólo una imagen que existe; el destino lo elige la persona.
    "archivo:guardarComo": async (e, ruta) => {
      const r = rutaImagen(ruta);
      if (!r) return "fallo";
      try {
        if (!(await fs.stat(r)).isFile()) return "fallo";
        const ventana = ventanaDe(e);
        const opciones = { defaultPath: r };
        const d = ventana ? await dialog.showSaveDialog(ventana, opciones) : await dialog.showSaveDialog(opciones);
        if (d.canceled || !d.filePath) return "cancelado";
        if (path.resolve(d.filePath) !== path.resolve(r)) await fs.copyFile(r, d.filePath);
        return "guardado";
      } catch {
        return "fallo";
      }
    },
    // «Reportar un bug»: la ventana tal como se ve, en PNG base64.
    "ventana:captura": async (e) => {
      try {
        return (await e.sender.capturePage()).toPNG().toString("base64");
      } catch {
        return null;
      }
    },
    "portapapeles:texto": () => {
      try {
        return clipboard.readText() || "";
      } catch {
        return "";
      }
    },
    "bandeja:textos": (_e, x) => {
      const t = textosValidos(x);
      if (t) o.bandeja.textos(t);
    },
    "espera:estado": (_e, x) => {
      const s = estadoValido(x);
      if (s) o.bandeja.espera(s);
    },
    "espera:notificar": (_e, x) => {
      const a = avisoValido(x);
      if (a) notificar(a);
    },
    "cuentas:login": (_e, id) => {
      if (typeof id !== "string" || !ID_VALIDO.test(id)) throw new Error("id de cuenta inválido");
      return o.abrirLogin(id);
    },
    // «Usar un reset de límite»: `claude /limit-reset` en una consola, que muestra los resets, pregunta cuál y lo confirma.
    "cuentas:limiteReset": () => o.abrirLimiteReset(),
    // "Ir a la ventana" de un líder: la carcasa no sabe enfocar la consola de un proceso, así que no se ofrece (la página lo oculta).
    "lider:ir": () => false,
    "lider:ubicable": () => false,
    "claude:changelog": () => abrirExterno(o.changelog),
    // Las notas de Trama: sólo de github.com (la página ya lo filtra; acá se vuelve a mirar, lo que llega por IPC no es de fiar).
    "trama:notas": (_e, url) => {
      if (typeof url === "string" && url.startsWith("https://github.com/")) abrirExterno(url);
    },
    // "Volver como estaba": la carcasa no guarda lo abierto al reiniciar. Sin eso la página arranca como siempre.
    // Actualizar seguro: la versión anterior guardada (o null), volver a ella (reinicia Trama) y el aviso de que se volvió sola (se gasta al leerlo).
    "trama:anterior": async () => (await o.versionAnterior?.disponible()) ?? null,
    "trama:volverAnterior": async () => (o.versionAnterior ? o.versionAnterior.volverManual() : { ok: false, error: "esta instalación no guarda versiones anteriores" }),
    "trama:avisoVuelta": () => o.versionAnterior?.leerAviso() ?? null,
    // El aviso del PATH es de la AppImage: acá el paso «sistema» del asistente ya sumó bin\ al PATH del usuario.
    "trama:avisoPath": () => null,
    "volver:leer": () => null,
    "volver:guardar": () => undefined,
    "volver:anotar": () => undefined,
    // Privado sólo está disponible en Linux.
    "privado:estado": () => ({ disponible: false, falta: ["linux"], existe: false, abierta: false, pantalla: null, bloqueoMin: 15 }),
    "privado:crear": privadoNoDisponible,
    "privado:abrir": privadoNoDisponible,
    "privado:bloquear": () => undefined,
    "privado:listar": privadoNoDisponible,
    "privado:crearProyecto": privadoNoDisponible,
    "privado:nuevo": privadoNoDisponible,
    "privado:historial": privadoNoDisponible,
    "privado:consulta-responder": privadoNoDisponible,
    "privado:consultas": privadoNoDisponible,
    "privado:consultas-ajustar": privadoNoDisponible,
    "privado:enviar": privadoNoDisponible,
    "privado:parar": () => undefined,
    "privado:modo": privadoNoDisponible,
    "privado:effort": privadoNoDisponible,
    "privado:permiso": privadoNoDisponible,
    "privado:borrar": privadoNoDisponible,
    "privado:renombrar": privadoNoDisponible,
    "privado:adjuntar": privadoNoDisponible,
    "privado:transcribir": privadoNoDisponible,
    "privado:tocar": () => undefined,
    "privado:vista": privadoNoDisponible,
    "privado:ajustes": () => ({ bloqueoMin: 15, pantallaNegra: true, local: null }),
    "privado:ajustar": privadoNoDisponible,
    "privado:cambiarFrase": privadoNoDisponible,
    "privado:modelo-info": () => ({ opciones: [], elegido: null, nombre: null, estado: "apagado", ctx: null, usados: null }),
    // El paso de un reinicio que anota la página: la carcasa no lleva un reinicio en marcha (electron/reinicio-marcas.ts).
    "reinicio:marca": () => undefined,
    "app:recargar": (e) => {
      ventanaDe(e)?.webContents.reload();
    },
    "trama:reiniciarVentana": () => {
      o.antesDeReiniciar?.();
      app.relaunch();
      app.quit();
    },
  };
}

module.exports = { crearCanalesVentana, textosValidos, estadoValido, avisoValido, ID_VALIDO };
