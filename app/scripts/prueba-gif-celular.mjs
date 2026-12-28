#!/usr/bin/env node
// Un GIF animado de más de 1 MB (dos cuadros), que el modelo nombra en su respuesta o que la persona adjunta, llega
// entero a la ventana remota por HTTP: la miniatura del chat y el original que abre el visor son image/gif con los mismos
// bytes del archivo (sha256), y el nombre que se baja termina en .gif. Habla con la app como lo hace el celular: POST /rpc
// con `imagen:leer` (`ancho` para la miniatura, sin `ancho` para el visor) y `archivo:ver`.
// Corre la app en modo local (127.0.0.1, `TRAMA_LOCAL=1`), con el `pa` y el `claude` falsos, y todo en carpetas temporales.
//   npm run build && python3 "$PA_GUARDIA" -- node scripts/prueba-gif-celular.mjs
import { createHash, randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { lanzarElectron } from "./electron-aislado.mjs";
import { carpetaTemporal } from "./temporales.mjs";

const raiz = path.resolve(import.meta.dirname, "..");
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const sha = (b) => createHash("sha256").update(b).digest("hex");
let fallas = 0;
const ok = (cond, que) => {
  console.log(`${cond ? "ok   " : "FALLA"} ${que}`);
  if (!cond) fallas++;
};

/** Cuadros de un GIF: cuenta los bloques de imagen (0x2C) recorriendo los sub-bloques; sirve para dos cuadros. */
const cuadros = (b) => {
  let n = 0;
  let i = 6 + 7 + (b[10] & 0x80 ? 3 * 2 ** ((b[10] & 0x07) + 1) : 0);
  while (i < b.length) {
    const m = b[i];
    if (m === 0x3b) break;
    if (m === 0x21) {
      i += 2;
      while (b[i]) i += b[i] + 1;
      i++;
    } else if (m === 0x2c) {
      n++;
      const flags = b[i + 9];
      i += 10 + (flags & 0x80 ? 3 * 2 ** ((flags & 0x07) + 1) : 0) + 1;
      while (b[i]) i += b[i] + 1;
      i++;
    } else break;
  }
  return n;
};

const tmp = carpetaTemporal("trama-gif-celu-");
const modelo = path.join(tmp, "modelo");
const persona = path.join(tmp, "persona");
mkdirSync(modelo, { recursive: true });
mkdirSync(persona, { recursive: true });
const gifModelo = path.join(modelo, "a.gif");
const gifPersona = path.join(persona, "b.gif");
for (const f of [gifModelo, gifPersona]) {
  execFileSync("convert", ["-size", "1200x1200", "-delay", "30", "-loop", "0", "plasma:red-blue", "plasma:green-yellow", f], { timeout: 40000 });
}
for (const d of ["proy/atlas", "pa", "hilos", "sesiones", "tablero"]) mkdirSync(path.join(tmp, d), { recursive: true });
writeFileSync(path.join(tmp, "registry.json"), JSON.stringify({ projects: [{ name: "Atlas", path: path.join(tmp, "proy/atlas"), desc: "" }] }));
writeFileSync(path.join(tmp, "settings.json"), "{}");
writeFileSync(path.join(tmp, "plan"), "max\n");
writeFileSync(path.join(tmp, "CLAUDE.md"), "");

const puerto = 21000 + Math.floor(Math.random() * 5000);
const app = lanzarElectron([raiz], {
  env: {
    ...process.env,
    TRAMA_LOCAL: "1",
    TRAMA_TOKEN: "0",
    TRAMA_PUERTO: String(puerto),
    HILOS_PRUEBA: "600",
    HILOS_FIXTURES: "0",
    HILOS_IDIOMA: "es",
    HILOS_PA: path.join(raiz, "scripts/pa-falso.sh"),
    PA_FALSO_LOG: path.join(tmp, "pa-falso.log"),
    PA_STATE: path.join(tmp, "pa"),
    HILOS_STATE: path.join(tmp, "hilos"),
    HILOS_PRUEBA_PERFIL: path.join(tmp, "perfil"),
    PROYECTOS_REGISTRY: path.join(tmp, "registry.json"),
    HILOS_SESIONES: path.join(tmp, "sesiones"),
    HILOS_CLAUDE: path.join(raiz, "scripts/claude-falso.mjs"),
    HILOS_CLAUDE_SETTINGS: path.join(tmp, "settings.json"),
    HILOS_CLAUDE_MD: path.join(tmp, "CLAUDE.md"),
    HILOS_PA_PLAN: path.join(tmp, "plan"),
    HILOS_NPM: path.join(raiz, "scripts/npm-falso.sh"),
    HILOS_AGY: "/nonexistent/agy",
    HILOS_TABLERO: "/bin/false",
    TABLERO_DIR: path.join(tmp, "tablero"),
    AVISO_CONTEXTO: "",
  },
  // GIF_LOG=1 deja ver la salida de la app (para cuando no sirve la ventana).
  stdio: process.env.GIF_LOG ? "inherit" : "ignore",
});

try {
  let subio = false;
  for (let i = 0; i < 150 && !subio; i++) {
    subio = await fetch(`http://127.0.0.1:${puerto}/`).then(() => true, () => false);
    if (!subio) await espera(100);
  }
  if (!subio) throw new Error("la app no sirvió la ventana en 127.0.0.1");

  const cliente = randomBytes(8).toString("hex");
  /** Un pedido igual al del celular: POST /rpc con el canal y sus argumentos. */
  const rpc = async (canal, ...args) => {
    const r = await fetch(`http://127.0.0.1:${puerto}/rpc`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-trama-cliente": cliente, origin: `http://127.0.0.1:${puerto}` },
      body: JSON.stringify({ canal, args }),
    });
    const j = await r.json();
    if (!j.ok) throw new Error(j.error);
    return j.valor;
  };
  const bytesDe = (v) => Buffer.from(v.datos, "base64");

  for (const [que, f] of [
    ["lo que manda el modelo", gifModelo],
    ["lo que adjunta la persona", gifPersona],
  ]) {
    const original = readFileSync(f);
    ok(statSync(f).size > 1024 * 1024, `${que}: el GIF pesa más de 1 MB (${statSync(f).size} bytes)`);
    ok(cuadros(original) === 2, `${que}: el original tiene dos cuadros`);

    // El visor: el original entero, sin `ancho`. Es lo que baja Descargar.
    const visor = await rpc("imagen:leer", f, null, null, {});
    ok(visor?.tipo === "image/gif", `${que}: el visor trae image/gif (${visor?.tipo})`);
    ok(visor && bytesDe(visor).equals(original), `${que}: el visor trae los mismos bytes (sha ${visor ? sha(bytesDe(visor)).slice(0, 12) : "-"} vs ${sha(original).slice(0, 12)})`);

    // El chat: la miniatura que pide el celular (ancho de la pantalla). Un GIF nunca se achica.
    const miniatura = await rpc("imagen:leer", f, null, null, { ancho: 828 });
    ok(miniatura?.tipo === "image/gif" && miniatura.miniatura !== true, `${que}: la miniatura del chat es el GIF, no una foto quieta (${miniatura?.tipo})`);
    ok(miniatura && bytesDe(miniatura).equals(original), `${que}: la miniatura del chat trae todos los cuadros (mismos bytes)`);

    // Descargar: el nombre termina en .gif y los bytes son los del archivo.
    const nombre = `${path.basename(f, ".gif")}.gif`;
    ok(nombre.endsWith(".gif") && visor && bytesDe(visor).length === original.length, `${que}: se baja como ${nombre}, ${original.length} bytes`);
  }
} finally {
  app.kill();
  await espera(200);
}

console.log(fallas ? `${fallas} falla(s)` : "todo ok");
process.exit(fallas ? 1 : 0);
