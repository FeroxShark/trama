"use strict";
// El asistente en pantalla: una pantalla por paso. La lógica (qué falta, qué hacer) está en el main
// (src/pasos-nativo.js); esto sólo pinta lo que ese devuelve y manda los clics. Todo texto entra por
// textContent: nada de innerHTML. Las palabras están en textos.js (es y en) y las páginas oficiales en enlaces.js: acá no va ninguna suelta.

const consulta = new URLSearchParams(location.search);
const idioma = consulta.get("idioma") === "es" ? "es" : "en";
const t = traductor(idioma);
// Lo que va en cada tarjeta de cuentas: `info` es la clave con que lo manda el main y `programa`, lo que hay que instalar.
const PROVEEDORES = [
  { clave: "claude", info: "claude", nombre: "Claude", programa: "Claude Code" },
  { clave: "gemini", info: "agy", nombre: "Gemini", programa: "Antigravity CLI" },
  { clave: "chatgpt", info: "codex", nombre: "ChatGPT", programa: "Codex CLI" },
];

const ahora = { paso: "abriendo", pasos: [], hechos: new Set(), lineas: [], actualizando: false, conectado: null, sondeo: null, ocupado: false, avance: null };
const $ = (id) => document.getElementById(id);

function h(tag, attrs, ...hijos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === "onclick") e.addEventListener("click", v);
    else if (k === "class") e.className = v;
    else if (v !== false && v != null) e.setAttribute(k, v === true ? "" : v);
  }
  for (const c of hijos.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(c));
  return e;
}

function pintarProgreso() {
  const lista = $("progreso");
  lista.replaceChildren(...ahora.pasos.map((p) => h("li", { "data-estado": ahora.hechos.has(p.id) ? "ok" : p.id === ahora.paso ? "actual" : "" })));
  const i = ahora.pasos.findIndex((p) => p.id === ahora.paso);
  $("contador").textContent = i >= 0 ? t("contador", { n: i + 1, total: ahora.pasos.length }) : "";
}

// Con `avance` (0–100, mientras se copian los archivos) la barra mide y dice el porcentaje; sin él, sólo muestra que algo corre.
function barra() {
  if (ahora.avance === null) return [h("div", { class: "barra", role: "progressbar", "aria-label": t("enCurso") }, h("i"))];
  const b = h("div", { class: "barra medida", role: "progressbar", "aria-label": t("copiando"), "aria-valuemin": 0, "aria-valuemax": 100 }, h("i"));
  const p = h("p", { class: "nota avance" });
  medirBarra(b, p);
  return [b, p];
}
function medirBarra(b, p) {
  b.setAttribute("aria-valuenow", ahora.avance);
  b.firstChild.style.width = `${ahora.avance}%`;
  p.textContent = t("copiandoAvance", { n: ahora.avance });
}
const registro = () => h("ul", { class: "registro", "aria-label": t("detalle") }, ahora.lineas.slice(-6).map((l) => h("li", {}, l)));

function pantallaTrabajo(clave) {
  return [h("h1", {}, t(`${clave}.t`)), h("p", {}, t(`${clave}.d`)), clave === "instalar" ? h("p", { class: "nota ancho" }, t("instalar.n")) : null, ...barra(), ahora.lineas.length ? registro() : null];
}

function pantallaError(e) {
  const paso = ahora.pasos.some((p) => p.id === e.paso) ? t(`paso.${e.paso}`) : null;
  return [
    h("h1", {}, t("error.t")),
    h("div", { class: "error", role: "alert" }, paso ? h("b", {}, t("error.paso", { paso })) : null, e.mensaje),
    e.detalle ? h("details", {}, h("summary", {}, t("error.detalle")), h("pre", {}, e.detalle)) : null,
    h("div", { class: "acciones" }, h("button", { class: "primario", onclick: () => iniciar() }, t("error.reintentar"))),
    h("p", { class: "nota ancho" }, t("error.registro")),
  ];
}

function chip(texto, ok) {
  return h("span", { class: `chip${ok ? " ok" : ""}` }, h("i"), texto);
}

function estadoProveedor(p) {
  return t(p.logueado ? "login.conectado" : p.saltado ? "login.despues" : p.instalado ? "login.sinConectar" : "login.noInstalado");
}

function pantallaLogin(info) {
  const provs = PROVEEDORES.map((p) => ({ ...p, ...info[p.info] }));
  // Sin el programa no hay nada que conectar: el botón lleva a la página oficial (enlaces.js) y no abre ninguna consola.
  const boton = (p) =>
    p.logueado
      ? null
      : p.instalado
        ? h("button", { class: ahora.conectado || info.puedeContinuar ? "" : "primario", onclick: () => conectar(p.clave) }, t("login.conectar", { nombre: p.nombre }))
        : h("button", { onclick: () => window.carcasa.abrir(ENLACES[p.clave]) }, t("login.instalar", { nombre: p.nombre }));
  const tarjeta = (p) =>
    h(
      "div",
      { class: "tarjeta" },
      h("div", { class: "quien" }, h("b", {}, p.nombre), h("span", { class: "sub" }, p.instalado || p.logueado ? t("login.personal") : t("login.falta", { programa: p.programa }))),
      chip(estadoProveedor(p), p.logueado),
      boton(p),
    );
  const nota = (clave, vars) => h("p", { class: "nota ancho" }, t(clave, vars));
  const n = info.cuentasImportadas || 0;
  const porConectar = provs.some((p) => p.instalado && !p.logueado);
  return [
    h("h1", {}, t("login.t")),
    h("p", { class: "ancho" }, t("login.d")),
    h("div", { class: "tarjetas" }, provs.map(tarjeta)),
    n > 0 ? nota(n === 1 ? "login.importada" : "login.importadas", { n }) : null,
    provs.some((p) => !p.instalado && !p.logueado) ? nota("login.comoInstalar") : null,
    porConectar ? nota(ahora.conectado ? "login.consolaAbierta" : "login.consola") : null,
    porConectar ? nota("login.navegador") : null,
    info.puedeContinuar ? null : nota("login.sinCuenta"),
    h(
      "div",
      { class: "acciones" },
      info.puedeContinuar ? h("button", { class: "primario", onclick: () => continuarLogin() }, t("login.continuar")) : null,
      h("button", { class: info.puedeContinuar ? "suave" : "", onclick: (e) => revisar(e.currentTarget) }, t("login.revisar")),
      // Con una conectada ya se puede continuar. Sin ninguna, un solo botón deja las tres para después.
      info.puedeContinuar ? null : h("button", { class: "suave", onclick: () => saltarLogin() }, t("login.saltar")),
    ),
  ];
}

function pantallaOllama(info) {
  const aviso = ahora.mensajeOllama;
  const acciones = [];
  let cuerpo;
  if (info.detectado) {
    const n = info.modelos.length;
    cuerpo = h("p", { class: "ancho" }, n > 1 ? t("ollama.detectadoVarios", { n }) : t(n ? "ollama.detectadoUno" : "ollama.detectado"));
  } else {
    cuerpo = h("p", { class: "ancho" }, t("ollama.falta"));
    acciones.push(h("button", { onclick: () => window.carcasa.abrir(ENLACES.ollama) }, t("ollama.abrir")), h("button", { onclick: () => iniciar() }, t("ollama.yaEsta")));
  }
  acciones.push(h("button", { class: "primario", onclick: () => saltar() }, t("ollama.seguir")));
  return [
    h("h1", {}, t("ollama.t")),
    h("div", { class: "tarjeta" }, h("div", { class: "quien" }, h("b", {}, "Ollama"), h("span", { class: "sub" }, "http://localhost:11434")), chip(t(info.detectado ? "ollama.si" : "ollama.no"), info.detectado)),
    cuerpo,
    aviso ? h("p", { class: "nota ancho" }, aviso) : null,
    h("div", { class: "acciones" }, acciones),
  ];
}

function pintar(contenido) {
  pintarProgreso();
  $("pantalla").replaceChildren(...contenido.flat().filter(Boolean));
  const foco = $("pantalla").querySelector("button.primario, button");
  if (foco && document.activeElement === document.body) foco.focus({ preventScroll: true });
}

function mostrarPaso(id, actualizacion) {
  ahora.paso = id;
  ahora.firma = null;
  pintar(pantallaTrabajo(id === "instalar" && actualizacion ? "instalarAct" : id));
}

function alEvento(e) {
  if (e.tipo === "ok") ahora.hechos.add(e.paso);
  else if (e.tipo === "progreso") {
    // Al llegar a 100 queda registrar los hooks, que no tiene medida: la barra vuelve a correr.
    ahora.avance = e.porcentaje < 100 ? e.porcentaje : null;
    if (ahora.paso !== e.paso) return;
    const b = document.querySelector(".barra.medida");
    if (b && ahora.avance !== null) medirBarra(b, document.querySelector(".avance"));
    else pintar(pantallaTrabajo(e.paso === "instalar" && ahora.actualizando ? "instalarAct" : e.paso));
  } else if (e.tipo === "inicia") {
    ahora.lineas = [];
    ahora.avance = null;
    mostrarPaso(e.paso, e.actualizacion);
  } else if (e.tipo === "linea") {
    ahora.lineas.push(e.texto);
    if (ahora.lineas.length > 40) ahora.lineas.shift();
    if (ahora.paso === e.paso) pintar(pantallaTrabajo(e.paso === "instalar" && ahora.actualizando ? "instalarAct" : e.paso));
  }
  if (e.tipo === "inicia") ahora.actualizando = !!e.actualizacion;
}

async function iniciar() {
  if (ahora.ocupado) return;
  ahora.ocupado = true;
  clearInterval(ahora.sondeo);
  ahora.lineas = [];
  if (ahora.paso === "abriendo") pintar(pantallaTrabajo("abriendo"));
  let r;
  try {
    r = await window.carcasa.avanzar();
  } catch (e) {
    r = { error: { mensaje: String(e.message || e), detalle: "" } };
  }
  ahora.ocupado = false;
  if (r.listo) return; // el main ya está cargando Trama
  if (r.error) {
    ahora.paso = r.error.paso || ahora.paso;
    ahora.firma = null;
    return pintar(pantallaError(r.error));
  }
  ahora.paso = r.espera;
  const firma = JSON.stringify([r.espera, r.info, ahora.conectado, ahora.mensajeOllama]);
  const igual = firma === ahora.firma;
  ahora.firma = firma;
  ahora.esperaOllama = r.espera === "ollama" && !r.info.detectado;
  if (r.espera === "login") {
    if (!igual) pintar(pantallaLogin(r.info));
    // Mientras la persona inicia sesión en la consola, se vuelve a mirar sola.
    ahora.sondeo = setInterval(() => ahora.conectado && iniciar(), 3000);
    return;
  }
  if (r.espera === "ollama") {
    if (!igual) pintar(pantallaOllama(r.info));
    ahora.sondeo = setInterval(() => ahora.esperaOllama && iniciar(), 4000);
  }
}

async function conectar(proveedor) {
  ahora.conectado = proveedor;
  const r = await window.carcasa.conectar(proveedor);
  if (r?.error) return pintar(pantallaError({ paso: "login", mensaje: t("error.consola"), detalle: r.error }));
  iniciar();
}

// Mirar las cuentas tarda unos segundos: mientras tanto el botón lo dice, y al volver se pinta de nuevo aunque nada haya cambiado.
async function revisar(boton) {
  if (ahora.ocupado) return;
  boton.disabled = true;
  boton.textContent = t("login.revisando");
  ahora.firma = null;
  await iniciar();
}

async function continuarLogin() {
  const r = await window.carcasa.continuarLogin();
  if (r?.error) return pintar(pantallaError({ paso: "login", mensaje: t("error.seguir"), detalle: r.error }));
  ahora.firma = null;
  iniciar();
}

async function saltarLogin() {
  for (const p of PROVEEDORES) await window.carcasa.saltarLogin(p.clave);
  ahora.firma = null;
  iniciar();
}

async function saltar() {
  await window.carcasa.saltarOllama();
  ahora.mensajeOllama = null;
  iniciar();
}

function avisoActualizacion(a) {
  const cont = $("actualizacion");
  if (!a || a.fase !== "lista") return cont.replaceChildren(a?.fase === "descargando" ? t("actualizacion.bajando", { version: a.version }) : "");
  cont.replaceChildren(`${t("actualizacion.lista", { version: a.version })} · `, h("button", { class: "suave", onclick: () => window.carcasa.reiniciarParaActualizar() }, t("actualizacion.reiniciar")));
}

// ?demo=<pantalla> pinta una pantalla sin hablar con el main (capturas y diseño).
function demo(nombre) {
  ahora.pasos = ["instalar", "sistema", "login", "ollama", "motor"].map((id) => ({ id }));
  $("version").textContent = "Trama";
  const previos = { instalar: [], login: ["instalar", "sistema"], "login-uno": ["instalar", "sistema"], "login-nada": ["instalar", "sistema"], ollama: ["instalar", "sistema", "login"], error: [] };
  ahora.hechos = new Set(previos[nombre] || []);
  const cuenta = (instalado, logueado = false) => ({ instalado, logueado });
  const cuentas = {
    login: { claude: cuenta(true), agy: cuenta(true), codex: cuenta(true) },
    "login-uno": { claude: cuenta(false), agy: cuenta(true), codex: cuenta(true, true), puedeContinuar: true },
    "login-nada": { claude: cuenta(false), agy: cuenta(false), codex: cuenta(false) },
  };
  if (Object.hasOwn(cuentas, nombre)) {
    ahora.paso = "login";
    pintar(pantallaLogin(cuentas[nombre]));
  } else if (nombre === "ollama") {
    ahora.paso = "ollama";
    pintar(pantallaOllama({ detectado: true, modelos: ["qwen3-coder:30b"] }));
  } else if (nombre === "error") {
    ahora.paso = "instalar";
    pintar(pantallaError({ paso: "instalar", mensaje: t("falla.instalador"), detalle: "EPERM: operation not permitted, copyfile 'node.exe'" }));
  } else {
    ahora.paso = "instalar";
    ahora.lineas = ["node", "app"].map((carpeta) => t("linea.copiando", { carpeta }));
    ahora.avance = 42;
    pintar(pantallaTrabajo("instalar"));
  }
  $("progreso").dataset.demo = nombre;
}

async function arrancar() {
  document.documentElement.lang = idioma;
  $("progreso").setAttribute("aria-label", t("progreso"));
  const demoId = consulta.get("demo");
  if (demoId) return demo(demoId);
  ahora.pasos = await window.carcasa.pasos();
  $("version").textContent = `Trama ${await window.carcasa.version()}`;
  window.carcasa.onEvento(alEvento);
  window.carcasa.onActualizacion(avisoActualizacion);
  avisoActualizacion(await window.carcasa.actualizacion());
  iniciar();
}

arrancar();
