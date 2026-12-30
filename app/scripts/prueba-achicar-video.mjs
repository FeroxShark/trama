#!/usr/bin/env node
// Achicar un video de verdad (src/datos/achicar-video.ts) en Electron, con WebCodecs, sin ventana. Arma con ffmpeg los videos en
// una carpeta temporal, compila una página que usa la función, los pasa uno por uno y mira lo que sale con ffprobe: peso,
// duración, giro, audio y códec; el roto, el HEVC y el de 30 minutos tienen que decir su motivo, y cortar a la mitad no deja nada.
//   python3 ../motor/scripts/guardia_pruebas.py -- node scripts/prueba-achicar-video.mjs
//   FOTOS=<carpeta>  además deja un cuadro de cada original y de cada resultado
//   GIGA=1           suma un original de 1 GB, que se corta al empezar: la memoria no puede crecer con el peso del archivo
import { execFile, execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { build } from "vite";
import { lanzarElectron } from "./electron-aislado.mjs";
import { carpetaTemporal } from "./temporales.mjs";

const raiz = path.resolve(import.meta.dirname, "..");
const MB = 1024 * 1024;
const fotos = process.env.FOTOS ? path.resolve(process.env.FOTOS) : null;
if (fotos) mkdirSync(fotos, { recursive: true });
let fallas = 0;
const ok = (cond, que) => {
  console.log(`${cond ? "ok   " : "FALLA"} ${que}`);
  if (!cond) fallas++;
};

try {
  execFileSync("ffprobe", ["-version"], { stdio: "ignore" });
} catch {
  console.log("SALTEADA: hace falta ffmpeg y ffprobe para armar los videos");
  process.exit(0);
}

const tmp = carpetaTemporal("trama-achicar-");
const en = (n) => path.join(tmp, n);
const correr = promisify(execFile);
const ffmpeg = (...a) => correr("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...a]);
const imagen = (tam, seg, extra = "") => ["-f", "lavfi", "-i", `testsrc2=size=${tam}:rate=30:duration=${seg}${extra}`];
const tono = (seg) => ["-f", "lavfi", "-i", `sine=frequency=440:sample_rate=48000:duration=${seg}`];
const h264 = (kbits) => ["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-b:v", `${kbits}k`, "-maxrate", `${kbits}k`, "-bufsize", `${kbits}k`];
const aac = ["-c:a", "aac", "-b:a", "128k", "-ac", "2"];
const repetir = async (de, veces, a) => ffmpeg("-stream_loop", String(veces - 1), "-i", de, "-c", "copy", a);

console.log("armando los videos…");
await Promise.all([
  // El de siempre: 40 s de 1080p, unos 60 MB.
  ffmpeg(...imagen("1920x1080", 40), ...tono(40), "-vf", "noise=alls=20:allf=t+u", ...h264(12000), ...aac, en("grande.mp4")),
  // Vertical como lo graba un celular: los cuadros acostados y la marca de giro. La franja roja va arriba.
  ffmpeg(...imagen("1080x1920", 10), ...tono(10), "-vf", "drawbox=x=0:y=0:w=iw:h=200:color=red:t=fill,transpose=1", ...h264(8000), ...aac, en("acostado.mp4")).then(() =>
    ffmpeg("-display_rotation", "90", "-i", en("acostado.mp4"), "-c", "copy", en("vertical.mp4")),
  ),
  ffmpeg(...imagen("1280x720", 10), ...h264(6000), en("mudo.mp4")),
  ffmpeg(...imagen("1280x720", 8), ...tono(8), "-c:v", "libx265", "-preset", "ultrafast", "-tag:v", "hvc1", "-b:v", "4000k", "-x265-params", "log-level=error", ...aac, en("hevc.mp4")),
  // Ruido en todo el cuadro, lo peor para un codificador: con tan poco tope la primera vuelta se puede pasar.
  ffmpeg(...imagen("1280x720", 10), ...tono(10), "-vf", "noise=alls=80:allf=t+u", ...h264(20000), ...aac, en("ruido.mp4")),
  ffmpeg(...imagen("320x180", 1), ...tono(1), ...h264(200), ...aac, en("chico.mp4")),
  // Con letras, para mirar el piso de calidad: lo mismo que le tocaría a un video de unos 18 minutos con el tope de 25 MB.
  ffmpeg(...imagen("1280x720", 40), ...tono(40), "-vf", "drawtext=text='Reunión del martes a las 15':fontsize=64:fontcolor=white:box=1:boxcolor=black:x=(w-tw)/2:y=h-160", ...h264(2500), ...aac, en("piso.mp4")),
  // 30 minutos a baja calidad: un tramo repetido sin recodificar.
  ffmpeg(...imagen("320x180", 10), ...tono(10), ...h264(220), ...aac, en("tramo.mp4")).then(() => repetir(en("tramo.mp4"), 180, en("largo.mp4"))),
]);
writeFileSync(en("roto.mp4"), Buffer.alloc(3 * MB, "esto no es un video "));
if (process.env.GIGA) await repetir(en("grande.mp4"), 18, en("giga.mp4"));

const casos = [
  { nombre: "grande", tope: 25 * MB },
  { nombre: "vertical", tope: 4 * MB },
  { nombre: "mudo", tope: 3 * MB },
  { nombre: "piso", tope: Math.round(0.85 * MB) },
  { nombre: "ruido", tope: Math.round(0.3 * MB) },
  { nombre: "chico", tope: 25 * MB },
  { nombre: "hevc", tope: 2 * MB },
  { nombre: "roto", tope: 2 * MB },
  { nombre: "largo", tope: 25 * MB },
  { nombre: "cortar", de: "grande", tope: 25 * MB, cortarEn: 0.3 },
  ...(process.env.GIGA ? [{ nombre: "giga", tope: 25 * MB, cortarEn: 0.02 }] : []),
].map((c) => ({ ...c, archivo: en(`${c.de ?? c.nombre}.mp4`) }));

// La página que usa la función, compilada como la app: así el Worker se prueba desde file://.
const dist = en("dist");
await build({ configFile: false, root: path.join(import.meta.dirname, "achicar-video"), base: "./", logLevel: "warn", build: { outDir: dist, emptyOutDir: true, target: "chrome140" } });
const js = readdirSync(path.join(dist, "assets")).filter((n) => n.endsWith(".js"));
// Un mensaje de error propio de mediabunny marca en qué archivos quedó la biblioteca.
const conBiblioteca = js.filter((n) => readFileSync(path.join(dist, "assets", n), "utf8").includes("unsupported or unrecognizable format"));
const arranque = js.filter((n) => n.startsWith("index-"));
ok(
  arranque.length === 1 && conBiblioteca.length === 1 && conBiblioteca[0].startsWith("achicar-video-worker"),
  `la biblioteca va aparte del arranque (${js.map((n) => `${n} ${Math.round(statSync(path.join(dist, "assets", n)).size / 1024)} KB`).join(", ")})`,
);

const salida = en("salida");
mkdirSync(salida);
writeFileSync(en("pedido.json"), JSON.stringify({ pagina: path.join(dist, "index.html"), salida, casos }));
const app = lanzarElectron([path.join(import.meta.dirname, "achicar-video", "ventana.cjs")], {
  env: { ...process.env, ACHICAR_PEDIDO: en("pedido.json"), ELECTRON_DISABLE_SECURITY_WARNINGS: "1" },
  stdio: ["ignore", "pipe", "pipe"],
});
app.stdout.pipe(process.stdout);
let errores = "";
app.stderr.on("data", (d) => (errores = (errores + d).slice(-3000)));
const codigo = await new Promise((r) => {
  const reloj = setTimeout(() => app.kill("SIGKILL"), 240_000);
  app.on("exit", (c) => {
    clearTimeout(reloj);
    r(c);
  });
});
if (codigo !== 0) console.log(errores);
ok(codigo === 0, "Electron terminó bien");
let res = {};
try {
  res = JSON.parse(readFileSync(path.join(salida, "resultados.json"), "utf8"));
} catch {
  /* sin resultados: cada caso falla abajo */
}

const sonda = (f) => {
  const j = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", f], { encoding: "utf8" }));
  const v = j.streams.find((s) => s.codec_type === "video");
  const a = j.streams.find((s) => s.codec_type === "audio");
  const giro = v.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? 0;
  const [n, d] = v.avg_frame_rate.split("/").map(Number);
  return { duracion: Number(j.format.duration), ancho: v.width, alto: v.height, video: v.codec_name, audio: a?.codec_name ?? null, giro, cuadros: Math.round(n / d) };
};
const cuadro = (de, nombre) => execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-ss", "3", "-i", de, "-frames:v", "1", path.join(fotos, `${nombre}.png`)]);
const color = (de, x, y) => [...execFileSync("ffmpeg", ["-loglevel", "error", "-i", de, "-vf", `crop=2:2:${x}:${y},format=rgb24`, "-frames:v", "1", "-f", "rawvideo", "-"])].slice(0, 3);
const monotono = (l) => l.every((x, i) => i === 0 || x >= l[i - 1]);

/** Lo que tiene que cumplir todo resultado achicado. */
function achicado(nombre, { ancho, alto, audio, cuadros }) {
  const c = casos.find((x) => x.nombre === nombre);
  const r = res[nombre];
  if (!r?.ok || r.mismo) return ok(false, `${nombre}: ${r ? (r.detalle ?? "volvió el mismo archivo") : "sin resultado"}`);
  const antes = sonda(c.archivo);
  const hecho = path.join(salida, `${nombre}.mp4`);
  const s = sonda(hecho);
  const peso = statSync(hecho).size;
  ok(peso <= c.tope, `${nombre}: ${(statSync(c.archivo).size / MB).toFixed(1)} MB → ${(peso / MB).toFixed(2)} MB (tope ${(c.tope / MB).toFixed(2)}) en ${(r.ms / 1000).toFixed(1)} s`);
  ok(Math.abs(s.duracion - antes.duracion) <= 0.5, `${nombre}: dura lo mismo (${antes.duracion.toFixed(2)} → ${s.duracion.toFixed(2)} s)`);
  ok(s.video === "h264" && s.ancho === ancho && s.alto === alto && s.giro === 0 && s.cuadros === cuadros, `${nombre}: ${s.video} ${s.ancho}×${s.alto} a ${s.cuadros}, derecho y sin marca de giro`);
  ok(audio.includes(s.audio), `${nombre}: audio ${antes.audio ?? "ninguno"} → ${s.audio ?? "ninguno"}`);
  ok(r.nombre === `${nombre}.mp4` && r.tipo === "video/mp4", `${nombre}: sale como ${r.nombre} (${r.tipo})`);
  ok(Math.abs(r.reproduce.duracion - antes.duracion) <= 0.5 && r.reproduce.ancho === ancho, `${nombre}: se reproduce en la ventana`);
  ok(monotono(r.avances) && r.avances.at(-1) === 1 && r.avances.length > 3, `${nombre}: el avance sube (${r.avances.length} avisos) y termina en 1`);
  ok(r.hueco < 500, `${nombre}: la interfaz no se traba (el hueco más largo, ${r.hueco} ms)`);
  ok(r.workersLanzados === 1 && r.workersVivos === 0, `${nombre}: el Worker se baja al terminar`);
  if (fotos) {
    cuadro(c.archivo, `${nombre}-original`);
    cuadro(hecho, `${nombre}-achicado`);
  }
}

achicado("grande", { ancho: 1280, alto: 720, audio: ["aac"], cuadros: 30 });
achicado("vertical", { ancho: 720, alto: 1280, audio: ["aac"], cuadros: 30 });
achicado("mudo", { ancho: 1280, alto: 720, audio: [null], cuadros: 30 });
// Acá el AAC de 128 no entra: se recodifica, en AAC donde se puede y si no en Opus.
achicado("piso", { ancho: 480, alto: 270, audio: ["aac", "opus"], cuadros: 15 });
if (res.vertical?.ok) {
  const [r, g, b] = color(path.join(salida, "vertical.mp4"), 360, 40);
  ok(r > 200 && g < 60 && b < 60, `vertical: la franja roja sigue arriba (${r},${g},${b})`);
}
// El ruido sale achicado (con la segunda vuelta si hizo falta) o dice «largo»: nunca algo que pese más que el tope.
{
  const r = res.ruido;
  const vueltas = r?.avances.some((x) => x > 0.9 && x < 1) ? 2 : 1;
  ok(r?.ok ? r.peso <= casos.find((c) => c.nombre === "ruido").tope && monotono(r.avances) : r?.motivo === "largo", `ruido: ${r?.ok ? `${(r.peso / MB).toFixed(2)} MB` : r?.motivo} en ${vueltas} vuelta(s)`);
}
ok(res.chico?.ok && res.chico.mismo && res.chico.workersLanzados === 0, "chico: vuelve el mismo File, sin cargar nada");
// HEVC: este Electron no lo lee en Linux; donde sí se lee, tiene que salir achicado.
if (res.hevc?.ok) achicado("hevc", { ancho: 1280, alto: 720, audio: ["aac"], cuadros: 30 });
else ok(res.hevc?.motivo === "sin-soporte", `hevc: ${res.hevc?.motivo}`);
ok(res.roto?.motivo === "roto", `roto: ${res.roto?.motivo}`);
ok(statSync(en("largo.mp4")).size > 25 * MB && res.largo?.motivo === "largo", `largo (${(sonda(en("largo.mp4")).duracion / 60).toFixed(0)} min): ${res.largo?.motivo}`);
for (const n of process.env.GIGA ? ["cortar", "giga"] : ["cortar"]) {
  const r = res[n];
  ok(r?.motivo === "cortado" && r.workersLanzados === 1 && r.workersVivos === 0, `${n}: cortado, sin Workers vivos (lanzados ${r?.workersLanzados}, vivos ${r?.workersVivos})`);
  ok(r?.cpuDespues < 10 && r.avancesDespues === 0, `${n}: después no queda nada corriendo (CPU de la página ${r?.cpuDespues} %, avisos nuevos ${r?.avancesDespues})`);
  ok(r && r.memoria.pico - r.memoria.base < 900, `${n}: ${(statSync(casos.find((c) => c.nombre === n).archivo).size / MB).toFixed(0)} MB de original, la memoria subió ${r && r.memoria.pico - r.memoria.base} MB`);
}

console.log(fallas ? `\n${fallas} fallas` : "\ntodo ok");
process.exit(fallas ? 1 : 0);
