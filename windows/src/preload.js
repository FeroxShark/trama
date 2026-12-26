"use strict";
// Corre en el asistente y también en la página de Trama (localhost:8791): sólo sandbox, nada de Node.
const { contextBridge, ipcRenderer } = require("electron");

const invocar = (canal, ...a) => ipcRenderer.invoke(canal, ...a);

// Lo que es de la pantalla de la PC (ventana.js): la página lo pide acá porque el motor lo rechaza por red. Tiene que ser
// igual a las claves de crearCanalesVentana (lo verifica tests/ventana.test.js). Un preload con sandbox no puede cargar
// otro archivo, así que las dos listas se copian de canales.json (generado desde app/electron/canales/contrato.ts) y
// tests/ventana.test.js comprueba que coinciden.
const CANALES_VENTANA = [
  "lider:ir", "lider:ubicable", "claude:changelog", "trama:reiniciarVentana", "trama:notas", "trama:anterior", "trama:volverAnterior", "trama:avisoVuelta", "trama:avisoPath", "cuentas:login", "cuentas:limiteReset", "app:salir", "app:recargar", "app:pararTodo", "bandeja:textos", "espera:estado", "espera:notificar", "portapapeles:texto", "carpeta:elegir", "archivo:elegirLogo", "archivo:abrir", "archivo:abrirCarpeta", "archivo:guardarComo", "ventana:captura",
  "privado:estado", "privado:crear", "privado:abrir", "privado:bloquear", "privado:listar", "privado:crearProyecto", "privado:nuevo", "privado:historial", "privado:enviar", "privado:parar", "privado:modo", "privado:effort", "privado:permiso", "privado:consulta-responder", "privado:consultas", "privado:consultas-ajustar", "privado:borrar", "privado:renombrar", "privado:adjuntar", "privado:transcribir", "privado:tocar", "privado:vista", "privado:ajustes", "privado:ajustar", "privado:cambiarFrase", "privado:modelo-info",
  "reinicio:marca", "volver:leer", "volver:guardar", "volver:anotar",
];
// Lo que la carcasa le avisa a la página (no viene del motor): la notificación de un líder tocada.
const AVISOS_VENTANA = ["espera:abrir"];

contextBridge.exposeInMainWorld("carcasa", {
  ventana: {
    canales: CANALES_VENTANA,
    avisa: AVISOS_VENTANA,
    llamar: (canal, ...a) => (CANALES_VENTANA.includes(canal) ? invocar(canal, ...a) : Promise.reject(new Error(`no es de la ventana: ${canal}`))),
    alRecibir: (canal, cb) => {
      if (!AVISOS_VENTANA.includes(canal)) return () => {};
      const f = (_e, dato) => cb(dato);
      ipcRenderer.on(canal, f);
      return () => ipcRenderer.off(canal, f);
    },
  },
  pasos: () => invocar("asistente:pasos"),
  avanzar: () => invocar("asistente:avanzar"),
  conectar: (proveedor) => invocar("asistente:conectar", proveedor),
  saltarLogin: (proveedor) => invocar("asistente:saltarLogin", proveedor),
  continuarLogin: () => invocar("asistente:continuarLogin"),
  cuentas: () => invocar("asistente:cuentas"),
  saltarOllama: () => invocar("asistente:saltarOllama"),
  abrir: (url) => invocar("app:abrir", url),
  version: () => invocar("app:version"),
  // Actualizar seguro: la página de Trama dibujó (el puente web descarta los `send`, así que va por acá).
  paginaDibujada: () => ipcRenderer.send("pagina:dibujada"),
  actualizacion: () => invocar("actualizar:estado"),
  reiniciarParaActualizar: () => invocar("actualizar:instalar"),
  buscarActualizacion: () => invocar("actualizar:buscar"),
  restosPlan: () => invocar("restos:plan"),
  restosQuitar: (ids) => invocar("restos:quitar", ids),
  // La página lo lee al pintar: el sistema se sabe antes del primer cuadro (la franja no puede aparecer después).
  plataforma: process.platform,
  // Cómo se creó ESTA ventana (vidrio.js). Va por acá y no por la URL: la misma página la abren el navegador y el celular, que no tienen carcasa.
  vidrio: { real: process.argv.includes("--trama-vidrio=si"), soportado: !process.argv.includes("--trama-vidrio=sin") },
  tituloTema: (t) => invocar("ventana:titulo", t),
  onEvento: (cb) => ipcRenderer.on("asistente:evento", (_e, ev) => cb(ev)),
  onActualizacion: (cb) => ipcRenderer.on("actualizar:cambio", (_e, ev) => cb(ev)),
});
