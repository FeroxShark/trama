// Un turno de un líder que el límite de Claude rechaza, de punta a punta con el `claude` falso: `turnoDe` (electron/lider.ts) dice qué quedó sin contestar en el
// evento `fin`, y cierre-chats.ts lo vuelve a entregar una vez. HOME y HILOS_STATE en un tmp; el reloj del cierre es de mentira.
import { after } from "node:test";
import { testPosix as test } from "./plataforma.ts";
import assert from "node:assert/strict";
import { existsSync, rmSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { entornoTmp, hasta } from "./dsh-ayuda.ts";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && spec.endsWith(".js") && ctx.parentURL?.includes("/electron/")) {
      const ts = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec.slice(0, -3) + ".ts");
      if (existsSync(ts)) return next(spec.slice(0, -3) + ".ts", ctx);
    }
    return next(spec, ctx);
  },
});

const { tmp, home } = entornoTmp("lider-rechazo");
process.env.HOME = home;
process.env.HILOS_STATE = path.join(tmp, "estado");
process.env.HILOS_SESIONES = path.join(tmp, "sesiones");
process.env.CLAUDE_CONFIG_DIR = path.join(tmp, "claude");
process.env.TRAMA_MODELOS = path.join(tmp, "no-existe.json");
process.env.TRAMA_CLAVES = path.join(tmp, "config", "claves.env");
process.env.TRAMA_DUENO = "Ana";
process.env.HILOS_CLAUDE = path.join(import.meta.dirname, "..", "scripts", "claude-falso.mjs");
process.env.HILOS_AGY = path.join(import.meta.dirname, "..", "scripts", "agy-falso.mjs");
process.env.TRAMA_FALSO_LOG = path.join(tmp, "falso.log");
process.env.HILOS_PA = path.join(tmp, "fuera-del-path", "pa");
process.env.PATH = [path.dirname(process.execPath), "/usr/bin", "/bin"].join(":");
process.env.TRAMA_FALSO_MS = "20";

const lider = await import("../electron/lider.ts");
const { crearCierreChats, MARGEN_RETOMAR_S, rechazoDeTurno } = await import("../electron/cierre-chats.ts");

const fines: { sid: string; error: string | null; turno: string[] }[] = [];
let ahora = Math.floor(Date.now() / 1000);
let reloj: { en: number; fn: () => void } | null = null;
let visto: { ventana: string | null; hasta: number | null } | null = null;
const encolados: string[] = [];
const cierre = crearCierreChats({
  leer: () => null,
  guardar: () => {},
  ahora: () => ahora,
  trabajando: () => lider.respondiendoSids(),
  modeloDe: (sid) => lider.seleccionDe(sid)?.modelo ?? null,
  relevo: () => "/r.md",
  retomarSolo: () => true,
  encolar: (_sid, texto) => void encolados.push(texto),
  avisar: () => {},
  avisoChat: () => {},
  poner: (ms, fn) => (reloj = { en: ahora + ms / 1000, fn }),
  cancelar: () => void (reloj = null),
});
lider.alEvento((sid, e) => {
  if (e.tipo === "aviso" && e.aviso.clase === "limite" && e.aviso.rechazado) visto = { ventana: e.aviso.ventana, hasta: e.aviso.hasta };
  if (e.tipo !== "fin") return;
  const turno = [...lider.turnoDe(sid)];
  fines.push({ sid, error: e.error, turno });
  const r = e.error === null ? null : rechazoDeTurno({ error: e.error, limite: e.limite === true, visto, turno, horaSuelta: null, ahoraMs: ahora * 1000 });
  if (r) cierre.alRechazo(sid, r);
});
after(async () => {
  await lider.cerrarTodos(true);
  rmSync(tmp, { recursive: true, force: true });
});

test("el turno rechazado dice qué quedó sin contestar, y sale de nuevo una sola vez a la hora", { timeout: 60_000 }, async () => {
  const sid = await lider.nuevo({ modelo: "claude-opus-5-5", effort: "high", texto: "hola" });
  await hasta(() => fines.length === 1);
  assert.deepEqual(fines[0], { sid, error: null, turno: ["hola"] });
  const aviso = "[Aviso automático de Trama] Terminaron los 37 workers (límite)";
  await lider.mandar({ sid, texto: aviso, modelo: "claude-opus-5-5", effort: "high" });
  await hasta(() => fines.length === 2);
  assert.deepEqual(fines[1]!.turno, [aviso]);
  assert.deepEqual(lider.turnoDe(sid), [], "terminado el turno no queda nada");
  assert.equal(cierre.de(sid)?.vuelve, visto!.hasta);
  // El reloj va de a tramos (una suspensión no lo atrasa): hasta la hora no sale nada.
  const hora = visto!.hasta! + MARGEN_RETOMAR_S;
  while (reloj!.en < hora) {
    ahora = reloj!.en;
    reloj!.fn();
    assert.deepEqual(encolados, []);
  }
  ahora = reloj!.en;
  assert.equal(ahora, hora);
  reloj!.fn();
  assert.equal(encolados.length, 1);
  assert.ok(encolados[0]!.includes(aviso));
  assert.equal(cierre.de(sid)?.fase, "retomado");
});
