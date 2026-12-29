#!/usr/bin/env node
// Prueba de punta a punta del chat vivo con los fakes: abre la
// app offscreen (HILOS_PRUEBA, sin ventana) con el `pa` falso, un líder de terminal de
// mentira (un `sleep` con su sesión en un HILOS_SESIONES temporal) y el `claude` falso.
//  1. Compactar: corre `scripts/hook-compactando.sh` como lo corre Claude Code (PreCompact /
//     PostCompact) para un worker y para el líder de terminal: la prensa tiene que aparecer
//     en su chat; en la fila del worker, el anillo de "trabajando" deja su lugar a la prensa y
//     la palabra "Running" a "Compacting" (y al terminar, al revés); la del líder cambia la corona por la prensa y dice
//     "compacting". Un líder de la app lo dice por su stream ("compactá").
//  2. El paso en curso: el líder de terminal trabaja (su transcript crece, un Bash cada 220 ms);
//     con el trabajo cerrado, una sola línea que se reemplaza.
//  3. Seguir el fondo: abierta, la lista sigue su último paso; si se sube se suelta, y al
//     volver al fondo sigue de nuevo. Y el chat entero queda en el fondo al llegar la respuesta.
// Nada toca `pa` ni a Claude de verdad: PA_STATE, HILOS_STATE, CLAUDE_CONFIG_DIR, el perfil
// y el registry son temporales.
//   npm run build && node scripts/prueba-compactando.mjs
import { execFileSync, spawn } from "node:child_process";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { lanzarElectron } from "./electron-aislado.mjs";

const raiz = path.resolve(import.meta.dirname, "..");
const tmp = realpathSync(mkdtempSync(path.join(os.tmpdir(), "hilos-compactando-")));
const puerto = 9300 + Math.floor(Math.random() * 600);
const WORKER = "20261003-100300-44444";
const SID = "5a1f0c1d-0000-4000-8000-00000000c0a1";
const HOOK = path.join(raiz, "scripts/hook-compactando.sh");
for (const d of ["atlas", "brote"]) mkdirSync(path.join(tmp, "proy", d), { recursive: true });
mkdirSync(path.join(tmp, "pa"));
writeFileSync(
  path.join(tmp, "registry.json"),
  JSON.stringify({
    projects: [
      { name: "Atlas Web", path: path.join(tmp, "proy", "atlas"), desc: "La web" },
      { name: "brote", path: path.join(tmp, "proy", "brote"), desc: "El jardín" },
    ],
  }),
);

// El líder "ana-prueba": un `sleep` con su sesión (pid y arranque reales). Lanzó el 44444.
const lider = spawn("sleep", ["120"], { stdio: "ignore" });
const sesiones = path.join(tmp, "sesiones");
mkdirSync(sesiones);
const arranque = Number(readFileSync(`/proc/${lider.pid}/stat`, "utf8").split(") ").at(-1).split(" ")[19]);
/** Su sesión, como la deja Claude Code: `status` dice si está trabajando. */
const sesion = (status) =>
  writeFileSync(
    path.join(sesiones, `${lider.pid}.json`),
    JSON.stringify({
      pid: lider.pid,
      sessionId: SID,
      cwd: path.join(tmp, "proy", "brote"),
      kind: "interactive",
      entrypoint: "cli",
      name: "ana-prueba",
      startedAt: Date.now() - 60_000,
      updatedAt: Date.now(),
      procStart: arranque,
      status,
    }),
  );
sesion("idle");

// Su conversación en el disco: la prueba la hace crecer como si trabajara.
const transcript = path.join(tmp, "claude", "projects", "-proy-brote", `${SID}.jsonl`);
mkdirSync(path.dirname(transcript), { recursive: true });
const linea = (o) => appendFileSync(transcript, JSON.stringify({ cwd: path.join(tmp, "proy", "brote"), sessionId: SID, timestamp: new Date().toISOString(), ...o }) + "\n");
linea({ type: "user", message: { role: "user", content: "hola" } });
linea({ type: "assistant", message: { id: "m0", role: "assistant", content: [{ type: "text", text: "Hola." }] } });
const PASOS = 60;
/** Un paso: usa el Bash (con su descripción) y le llega el resultado. */
const paso = (k) => {
  linea({ type: "assistant", message: { id: `mp${k}`, role: "assistant", content: [{ type: "tool_use", id: `tp${k}`, name: "Bash", input: { command: `echo paso ${k}`, description: `Paso ${k} de ${PASOS}` } }] } });
  linea({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: `tp${k}`, content: `paso ${k}` }] } });
};

const app = lanzarElectron([raiz, `--remote-debugging-port=${puerto}`], {
  env: {
    ...process.env,
    HILOS_PRUEBA: "90",
    HILOS_FIXTURES: "0",
    HILOS_IDIOMA: "en",
    HILOS_PA: path.join(raiz, "scripts/pa-falso.sh"),
    PA_FALSO_LOG: path.join(tmp, "pa-falso.log"),
    PA_FALSO_LIDER: SID,
    PA_STATE: path.join(tmp, "pa"),
    HILOS_STATE: path.join(tmp, "hilos"),
    HILOS_PRUEBA_PERFIL: path.join(tmp, "perfil"),
    PROYECTOS_REGISTRY: path.join(tmp, "registry.json"),
    HILOS_SESIONES: sesiones,
    HILOS_CLAUDE: path.join(raiz, "scripts/claude-falso.mjs"),
    CLAUDE_CONFIG_DIR: path.join(tmp, "claude"),
    TRAMA_FALSO_LOG: path.join(tmp, "claude-falso.log"),
    TRAMA_FALSO_COMPACTA_MS: "2500",
    HILOS_NPM: path.join(raiz, "scripts/npm-falso.sh"),
    HILOS_AGY: "/nonexistent/agy", // sin agy instalado: el aviso de agy no sale ni toca la red
    NPM_FALSO_LOG: path.join(tmp, "npm-falso.log"),
  },
  stdio: "ignore",
});

const espera = (ms) => new Promise((r) => setTimeout(r, ms));
let fallas = 0;
const ok = (cond, que) => {
  console.log(`${cond ? "ok   " : "FALLA"} ${que}`);
  if (!cond) fallas++;
};

async function conectar() {
  for (let i = 0; i < 150; i++) {
    try {
      const ts = await (await fetch(`http://127.0.0.1:${puerto}/json/list`)).json();
      const p = ts.find((t) => t.type === "page");
      if (p) return p.webSocketDebuggerUrl;
    } catch {}
    await espera(100);
  }
  throw new Error("la app no abrió el puerto de CDP");
}

const ws = new WebSocket(await conectar());
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let n = 0;
const pend = new Map();
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) {
    pend.get(m.id)(m);
    pend.delete(m.id);
  }
});
const cdp = (method, params = {}) =>
  new Promise((r) => {
    const id = ++n;
    pend.set(id, r);
    ws.send(JSON.stringify({ id, method, params }));
  });

/** Corre `fn` en la página (se manda como texto) y devuelve lo que devuelva. */
async function en(fn, ...args) {
  const r = await cdp("Runtime.evaluate", {
    expression: `(${fn})(...${JSON.stringify(args)})`,
    awaitPromise: true,
    returnByValue: true,
  });
  return r.result?.result?.value;
}

/** Espera hasta que `fn` devuelva algo verdadero (tope en segundos; mira cada 50 ms). */
async function hasta(fn, tope, ...args) {
  for (let i = 0; i < tope * 20; i++) {
    const v = await en(fn, ...args).catch(() => null);
    if (v) return v;
    await espera(50);
  }
  return null;
}

/** El hook como lo corre Claude Code: el evento por stdin; en un worker de `pa`, con su entorno. */
function hook(evento, sesion, worker = null) {
  const { PA_WORKER: _w, PA_TS: _t, ...limpio } = process.env;
  execFileSync(HOOK, [], {
    input: JSON.stringify({ session_id: sesion, hook_event_name: evento, trigger: "auto" }),
    env: { ...limpio, HILOS_STATE: path.join(tmp, "hilos"), ...(worker ? { PA_WORKER: "1", PA_TS: worker } : {}) },
  });
}

/** La fila de un worker (`sel`): su texto, su palabra a la vista y qué ícono lleva: el anillo que gira (`onda`) o el de compactar. */
const fila = (sel) => {
  const f = document.querySelector(sel);
  if (!f) return null;
  const ve = (s) => !!f.querySelector(s)?.checkVisibility();
  return {
    texto: f.innerText.replace(/\s+/g, " "),
    palabra: f.querySelector(".dw-estado")?.innerText ?? null,
    tiempo: f.querySelector(".dw-tiempo")?.innerText ?? null,
    compacta: ve(".dw-ico .cp-hueco .cp"),
    onda: ve(".dw-ico .ui-girando"),
  };
};
/** La fila de un líder: la palabra que se ve y si su logo es la prensa de compactar. */
const filaLider = (sel) => {
  const f = document.querySelector(sel);
  if (!f) return null;
  return { corre: !!f.querySelector('[data-estado="corre"] .ui-girando')?.checkVisibility(), prensa: !!f.querySelector(".cp")?.checkVisibility(), palabra: [...f.querySelectorAll(".pal, [data-compactando]")].find((p) => p.checkVisibility())?.textContent ?? null, dibujo: !!f.querySelector('.lch-marca[data-estado="corre"]')?.checkVisibility(), piensa: !!f.querySelector('.lch[data-gesto="piensa"]')?.checkVisibility(), frase: f.querySelector(".lch-frase")?.innerText ?? null };
};
/** La línea de compactar del chat abierto: su texto y si su prensa se mueve (lecturas del transform, hasta 1 s). */
const chat = async () => {
  const c = document.querySelector(".conv-zona .pliegue[data-compactando], .hilo .pliegue[data-compactando], .pliegue[data-compactando]");
  if (!c) return null;
  const tira = () => c.querySelector(".cp-tira");
  const lee = () => (tira() ? `${tira().dataset.tira} ${getComputedStyle(tira()).transform}` : null);
  const a = lee();
  // La prensa tiene tramos quietos (la tarjeta a la vista, 0,8 s): se mira hasta 1,5 s.
  let mueve = false;
  for (let i = 0; i < 15 && !mueve; i++) {
    await new Promise((r) => setTimeout(r, 100));
    mueve = lee() !== a;
  }
  return { texto: c.innerText.replace(/\s+/g, " "), prensa: !!c.querySelector(".cp"), mueve };
};
/**
 * El ritmo del hilo principal durante `ms`, medido como anda el latido (src/barra/latido.ts): un
 * timer encadenado cada 16 ms. Cuántos pasos por segundo dio y el hueco más largo entre dos.
 * Offscreen no hay pantalla que medir, pero el hilo es el mismo: un hueco largo es un tartamudeo.
 */
const ritmo = (ms) =>
  new Promise((r) => {
    const t0 = performance.now();
    let antes = t0;
    let pasos = 0;
    let hueco = 0;
    const tic = () => {
      const a = performance.now();
      pasos++;
      hueco = Math.max(hueco, a - antes);
      antes = a;
      if (a - t0 >= ms) r({ fps: Math.round((pasos / (a - t0)) * 1000), hueco: Math.round(hueco) });
      else setTimeout(tic, 16);
    };
    setTimeout(tic, 16);
  });
const fluido = (m) => !!m && m.fps >= 55 && m.hueco <= 50;
/** Con la máquina cargada un hueco suelto no es de la app: si la primera medición da mal se repite (los techos no cambian); lo que tartamudea de verdad da mal siempre. */
async function ritmoFluido(primera, ms) {
  let m = await primera;
  for (let i = 0; i < 2 && !fluido(m); i++) m = await en(ritmo, ms);
  return m;
}
const VK = { Enter: 13 };
async function tecla(key, modifiers = 0) {
  const k = { key, modifiers, code: key.length === 1 ? `Key${key.toUpperCase()}` : key };
  k.windowsVirtualKeyCode = key.length === 1 ? key.toUpperCase().charCodeAt(0) : VK[key];
  await cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", ...k });
  await cdp("Input.dispatchKeyEvent", { type: "keyUp", ...k });
}
/** Escribir en un campo de React: el setter nativo y un evento input. */
const escribir = (sel, texto) =>
  en(
    (sel, texto) => {
      const el = document.querySelector(sel);
      if (!el) return false;
      el.focus();
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(el, texto);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    },
    sel,
    texto,
  );

const FW = `[data-fila="${WORKER}"]`;
const FL = `[data-lider="${SID}"]`;

try {
  // --- 1. Compactar: un worker de `pa` (la marca lleva el id de su run) ------------------
  const antes = await hasta(fila, 15, FW);
  ok(antes?.onda && !antes.compacta && antes.palabra === "Running", `el worker trabaja: en su fila gira el anillo y dice que corre, sin decir que compacta: ${antes?.palabra}`);
  hook("PreCompact", "s-del-worker", WORKER);
  let t0 = Date.now();
  const comp = await hasta((s) => !!document.querySelector(`${s} .dw-ico .cp-hueco .cp-tira`), 5, FW);
  const f1 = await en(fila, FW);
  ok(comp && f1.compacta && !f1.onda && f1.palabra === "Compacting" && /^\d+ s$/.test(f1.tiempo), `PreCompact: la fila cambia el anillo por la prensa y lo dice, con su tiempo (${Date.now() - t0} ms): ${f1?.texto.slice(0, 80)}`);
  await en((s) => document.querySelector(`${s} .wbtn`)?.click(), FW);
  const c1 = await hasta(chat, 5);
  ok(c1?.prensa && c1.mueve && /Compacting conversation/.test(c1.texto), `y su chat lo dice con la prensa en marcha: ${c1?.texto ?? (await en(() => document.querySelector("main, .vista-hilo, #root")?.innerText.slice(-300)))}`);
  hook("PostCompact", "s-del-worker", WORKER);
  t0 = Date.now();
  ok(await hasta((s) => !document.querySelector(`${s} .cp-hueco`) && document.querySelector(`${s} .dw-estado`)?.innerText === "Running" && !!document.querySelector(`${s} .dw-ico .ui-girando`), 8, FW), `PostCompact: la prensa vuelve al logo y la fila al anillo (${Date.now() - t0} ms)`);
  ok(await hasta(() => !document.querySelector(".pliegue[data-prensa]"), 8), "y la línea se va del chat");

  // --- Un líder abierto en una terminal (la marca lleva su session_id) -------------------
  ok(await hasta((s) => !!document.querySelector(s), 10, FL), "el líder de terminal está en la barra");
  hook("PreCompact", SID);
  await en((s) => document.querySelector(s)?.click(), FL);
  const c2 = await hasta(chat, 5);
  ok(c2?.prensa && c2.mueve && /Compacting conversation… \d+ s/.test(c2.texto), `PreCompact: el chat del líder lo dice, y hace cuánto: ${c2?.texto}`);
  const fl = await en(filaLider, FL);
  ok(fl?.prensa && fl.palabra === "Compacting", `y su fila lo dice, con su palabra: ${JSON.stringify(fl)}`);
  const r1 = await ritmoFluido(en(ritmo, 2000), 2000);
  ok(fluido(r1), `con la prensa moviéndose en el chat, el latido va a ${r1?.fps} pasos/s (hueco más largo: ${r1?.hueco} ms)`);
  hook("PostCompact", SID);
  ok(await hasta(() => !document.querySelector(".pliegue[data-prensa]"), 8), "PostCompact: se va del chat");

  // --- 2. Cerrado y trabajando: una sola línea con el paso en curso ----------------------
  // El líder de terminal se pone a trabajar: su transcript crece, un Bash cada 220 ms.
  sesion("busy");
  linea({ type: "user", message: { role: "user", content: "seguí" } });
  let hechos = 0;
  const reloj = setInterval(() => {
    if (hechos < PASOS) paso(++hechos);
  }, 220);
  // El hilo del trabajo que corre (src/hilo/HiloPasos.tsx): cada paso que termina queda con su frase.
  const pasoDice = () => [...document.querySelectorAll(".conv .trabajo[data-corre] .hp-frase")].at(-1)?.textContent.trim() ?? null;
  const RE = new RegExp(`^Paso \\d+ de ${PASOS}$`);
  // El latido de un worker que trabaja, mientras al chat le llegan pasos: si algo tartamudea, se ve acá.
  const latido = en(ritmo, 6000);
  const p1 = await hasta(pasoDice, 8);
  ok(RE.test(p1 ?? ""), `cerrado, dice el último paso en el hilo: ${p1}`);
  const p2 = await hasta((a) => {
    const p = [...document.querySelectorAll(".conv .trabajo[data-corre] .hp-frase")].at(-1)?.textContent.trim();
    return p && p !== a ? p : null;
  }, 5, p1);
  ok(RE.test(p2 ?? "") && p2 !== p1, `y se reemplaza al cambiar el paso: ${p2}`);
  ok(await en(() => !document.querySelector(".conv .trabajo ul")), "sin abrir el trabajo");

  // --- 3. Abierto: la lista sigue su último paso; subir la suelta, volver al fondo la retoma ----
  await en(() => [...document.querySelectorAll('.conv .trabajo [data-linea-pasos][aria-expanded="false"]')].at(-1)?.click());
  const medida = () => {
    const u = [...document.querySelectorAll(".conv .trabajo ul")].at(-1);
    return u ? { n: u.querySelectorAll(".hp-paso").length, top: Math.round(u.scrollTop), falta: Math.round(u.scrollHeight - u.clientHeight - u.scrollTop) } : null;
  };
  ok(await hasta(() => !!document.querySelector('.conv .trabajo:has([data-linea-pasos][aria-expanded="true"]) ul .hp-paso'), 5), "abierto: aparece la lista de pasos");
  const m1 = await hasta(() => {
    const u = [...document.querySelectorAll(".conv .trabajo ul")].at(-1);
    return u && u.scrollHeight > u.clientHeight + 40 ? true : null;
  }, 8);
  const a1 = await en(medida);
  await espera(700);
  const a2 = await en(medida);
  ok(m1 && a2 && a2.n > a1.n && a2.falta <= 8 && a2.top > a1.top, `la lista sigue el último paso (${a1?.n} → ${a2?.n} pasos, de ${a1?.top} a ${a2?.top} px, faltan ${a2?.falta})`);
  // el usuario sube: deja de seguir aunque sigan llegando pasos.
  await en(() => void ([...document.querySelectorAll(".conv .trabajo ul")].at(-1).scrollTop = 0));
  await espera(100);
  const b1 = await en(medida);
  await espera(700);
  const b2 = await en(medida);
  ok(b1 && b2 && b2.n > b1.n && b2.top === 0, `si sube, se queda donde la dejó aunque lleguen pasos (${b1?.n} → ${b2?.n} pasos, top ${b2?.top})`);
  // Vuelve al fondo: sigue de nuevo.
  await en(() => {
    const u = [...document.querySelectorAll(".conv .trabajo ul")].at(-1);
    u.scrollTop = u.scrollHeight;
  });
  await espera(100);
  const d1 = await en(medida);
  await espera(700);
  const d2 = await en(medida);
  ok(d1 && d2 && d2.n > d1.n && d2.falta <= 8, `al volver al fondo sigue de nuevo (${d1?.n} → ${d2?.n} pasos, faltan ${d2?.falta})`);

  const r2 = await ritmoFluido(latido, 2500);
  ok(fluido(r2), `mientras llegan pasos y la lista sigue, el latido va a ${r2?.fps} pasos/s (hueco más largo: ${r2?.hueco} ms)`);

  // --- El chat entero: llega la respuesta y queda a la vista ---------------------------
  clearInterval(reloj);
  linea({ type: "assistant", message: { id: "mfin", role: "assistant", content: [{ type: "text", text: "Listo: terminé los pasos.\n\n" + "Otro renglón.\n\n".repeat(30) }] } });
  sesion("idle");
  const fin = await hasta(() => [...document.querySelectorAll(".conv .el")].some((e) => e.textContent.includes("terminé los pasos")), 10);
  await espera(300);
  const z = await en(() => {
    const z = document.querySelector(".conv-zona");
    return { falta: Math.round(z.scrollHeight - z.clientHeight - z.scrollTop), desborda: z.scrollHeight > z.clientHeight + 40 };
  });
  ok(fin && z?.desborda && z.falta <= 8, `la respuesta llega y el chat queda en el fondo (faltan ${z?.falta} px)`);
  ok(await hasta(() => ![...document.querySelectorAll(".conv .trabajo [data-linea-pasos]")].some((e) => /Paso \d+ de/.test(e.innerText)) && !!document.querySelector(".conv .trabajo [data-linea-pasos]"), 5), "terminado, la línea ya no dice un paso en curso");

  // --- Un líder de la app: lo dice su stream, sin hook -----------------------------------
  await tecla("n", 2);
  ok(await hasta(() => document.querySelector(".lider-linea")?.textContent.includes("New lead") || !document.querySelector(".conv .el"), 10), "Ctrl+N abre un líder nuevo");
  await escribir(".caja-zona textarea", "compactá y contestá");
  await tecla("Enter");
  const c3 = await hasta(() => !!document.querySelector(".lt .cp .cp-tira") && document.querySelector(".lt")?.innerText.replace(/\s+/g, " ").slice(0, 80), 5);
  ok(c3, `el líder de la app compacta: la prensa en la escena de su chat: ${c3}`);
  const fa = await en(filaLider, '[data-lider][aria-current="true"]');
  // Sin el hook (este claude es falso) la fila no lleva la prensa, pero lo que hace el chat ya se lee en su logo: el cerebro (que va sin dibujito) y la frase.
  ok(fa?.piensa && !fa.prensa && fa.frase === "Compacting", `y su fila, sin la marca del hook, lo dice con el logo y la frase: ${JSON.stringify(fa)}`);
  ok(await hasta(() => !document.querySelector(".lt .cp"), 10), "al terminar de compactar cierra el ciclo y el logo vuelve");
  ok(await hasta(() => [...document.querySelectorAll(".conv *")].some((e) => e.children.length === 0 && /compacted/i.test(e.textContent)), 5), 'y queda la raya de "compacted"');
  ok(await hasta(() => [...document.querySelectorAll(".conv .el")].some((e) => e.textContent.includes("eco: compactá")), 10), "y contesta");
} finally {
  lider.kill("SIGKILL");
  app.kill();
}
console.log(fallas ? `${fallas} falla(s)` : "todo ok");
process.exit(fallas ? 1 : 0);
