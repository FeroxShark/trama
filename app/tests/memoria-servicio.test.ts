// electron/memoria-servicio.ts (pedazo 5 de docs/diseno/memoria-buscable.md): el indexador serializado. Watcher, embedder, juego y
// reloj son falsos; la base es SQLite real en un temporal. Nada corre contra la sesión real ni espera por reloj de pared.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { existsSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { AlmacenMemoria, crearIndices } from "../electron/memoria-almacen.ts";
import { BARRIDA_MD_MS, crearServicioMemoria, type DepsServicio } from "../electron/memoria-servicio.ts";
import type { ConfigMemoria } from "../electron/memoria-config.ts";
import { indiceMemoria } from "../electron/rutas.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const reales: string[] = [];
function temp(): string {
  const d = carpetaTemporal("memservicio-");
  reales.push(d);
  return d;
}

function fixture() {
  const base = temp();
  const cfg: ConfigMemoria = {
    activada: true,
    modelo: "embeddinggemma-300m",
    carpetasExtra: [],
    raices: [path.join(base, "docs")],
    hilosDir: path.join(base, "hilos"),
    memoriaDir: path.join(base, "memoria"),
    tableroDir: path.join(base, "tablero"),
  };
  for (const d of [cfg.raices[0], cfg.hilosDir, cfg.memoriaDir, cfg.tableroDir]) mkdirSync(d, { recursive: true });
  const db = path.join(base, "estado", "memoria.sqlite");
  return { base, cfg, db };
}

/** Reloj a mano: `avanzar` dispara los temporizadores vencidos en orden (sincrónico; los pedidos siguen async). */
function relojFalso() {
  let t = 0;
  const pendientes: { en: number; fn: () => void; vivo: boolean }[] = [];
  return {
    reloj: {
      ahora: () => t,
      poner(ms: number, fn: () => void) {
        const p = { en: t + ms, fn, vivo: true };
        pendientes.push(p);
        return () => {
          p.vivo = false;
        };
      },
    },
    avanzar(ms: number) {
      const fin = t + ms;
      for (;;) {
        const due = pendientes.filter((p) => p.vivo && p.en <= fin).sort((a, b) => a.en - b.en)[0];
        if (!due) break;
        t = due.en;
        due.vivo = false;
        due.fn();
      }
      t = fin;
    },
  };
}

/** Watcher falso: guarda cada carpeta vigilada y deja disparar eventos a mano. */
function vigilanciaFalsa() {
  const vigiladas: { dir: string; fn: () => void; cerrada: boolean }[] = [];
  return {
    vigilar: (dir: string, fn: () => void) => {
      const v = { dir, fn, cerrada: false };
      vigiladas.push(v);
      return { cerrar: () => (v.cerrada = true) };
    },
    disparar(dir: string) {
      for (const v of vigiladas) if (v.dir === dir && !v.cerrada) v.fn();
    },
    cuantas: () => vigiladas.length,
  };
}

/** Embedder falso: cuenta los textos pedidos; `falla` = número de llamada que devuelve error (1-based). */
function embedderFalso() {
  const llamadas: string[][] = [];
  const st = { falla: null as number | null, sinServ: false };
  return {
    llamadas,
    st,
    embeber: async (textos: string[]) => {
      llamadas.push(textos);
      if (st.sinServ) return { ok: false as const, motivo: "sin-servidor" as const };
      if (st.falla !== null && llamadas.length === st.falla) return { ok: false as const, motivo: "fallo" as const };
      return { ok: true as const, vectores: textos.map((t) => [t.length, 1, 0, 0, 0, 0, 0, 0]), origen: "lanzado" as const };
    },
  };
}

function crear(f: ReturnType<typeof fixture>, o: { emb: ReturnType<typeof embedderFalso>; r: ReturnType<typeof relojFalso>; vig: ReturnType<typeof vigilanciaFalsa>; juego?: { v: string }; cfg?: ConfigMemoria }) {
  const juego = o.juego ?? { v: "no" };
  const deps: DepsServicio = {
    embeber: o.emb.embeber,
    juego: async () => juego.v,
    gpu: async () => ({ gpu: false, motivo: "lote chico: CPU" }),
    vigilar: o.vig.vigilar,
    reloj: o.r.reloj,
    log: () => {},
  };
  return crearServicioMemoria({ cfg: o.cfg ?? f.cfg, rutaDb: f.db, modeloId: "embeddinggemma-300m", dims: 8, deps });
}

function contar(db: string, sql: string): number {
  const c = new DatabaseSync(db, { readOnly: true });
  try {
    return (c.prepare(sql).get() as { n: number }).n;
  } finally {
    c.close();
  }
}

test("apagada por defecto: no vigila, no crea la base y no embebe", async () => {
  const f = fixture();
  writeFileSync(path.join(f.cfg.memoriaDir, "n.md"), "# Nota\nalgo\n");
  const emb = embedderFalso();
  const r = relojFalso();
  const vig = vigilanciaFalsa();
  const s = crear(f, { emb, r, vig, cfg: { ...f.cfg, activada: false } });
  s.iniciar();
  r.avanzar(60 * 60_000);
  await s.reposo();
  assert.equal(vig.cuantas(), 0);
  assert.equal(emb.llamadas.length, 0);
  assert.equal(existsSync(f.db), false);
  assert.equal(s.estado().activo, false);
  s.detener();
});

test("indexa con permisos 0600 en POSIX, debounce de 5 s por watcher y barrida inicial a los 30 s", async (t) => {
  const f = fixture();
  writeFileSync(path.join(f.cfg.raices[0], "a.md"), "# Título\nuno\n## Sec\ndos\n");
  writeFileSync(path.join(f.cfg.hilosDir, "x.hilo"), "hola de hilo\n");
  writeFileSync(path.join(f.cfg.memoriaDir, "m.md"), "# Mem\nnota\n");
  const emb = embedderFalso();
  const r = relojFalso();
  const vig = vigilanciaFalsa();
  const s = crear(f, { emb, r, vig });
  t.after(() => s.detener());
  s.iniciar();
  assert.equal(vig.cuantas(), 3, "vigila hilos, memoria y tablero (no las raíces .md)");

  r.avanzar(29_000);
  await s.reposo();
  assert.equal(emb.llamadas.length, 0, "antes de los 30 s no arranca");
  r.avanzar(1_000);
  await s.reposo();
  assert.equal(contar(f.db, "SELECT COUNT(*) n FROM documentos"), 3);
  // Node en Windows sólo aplica el bit de escritura con chmod, sin permisos POSIX por dueño y grupo.
  if (process.platform !== "win32") {
    for (const ar of [f.db, `${f.db}-wal`, `${f.db}-shm`].filter((x) => existsSync(x))) {
      assert.equal(statSync(ar).mode & 0o777, 0o600, `${path.basename(ar)} con 0600`);
    }
  }

  // Un cambio en la carpeta de memoria: nada hasta pasados 5 s, y sólo esa fuente.
  const antes = emb.llamadas.length;
  writeFileSync(path.join(f.cfg.memoriaDir, "nueva.md"), "# Nueva\nsegunda nota\n");
  vig.disparar(f.cfg.memoriaDir);
  r.avanzar(4_000);
  await s.reposo();
  assert.equal(emb.llamadas.length, antes);
  r.avanzar(1_000);
  await s.reposo();
  assert.equal(emb.llamadas.length, antes + 1);
  assert.equal(contar(f.db, "SELECT COUNT(*) n FROM documentos"), 4);
});

test("con juego activo pausa sin tocar la base y retoma cuando el juego termina", async () => {
  const f = fixture();
  writeFileSync(path.join(f.cfg.raices[0], "a.md"), "# A\ntexto\n");
  const emb = embedderFalso();
  const r = relojFalso();
  const vig = vigilanciaFalsa();
  const juego = { v: "si" };
  const s = crear(f, { emb, r, vig, juego });
  s.iniciar();
  r.avanzar(30_000);
  await s.reposo();
  assert.equal(emb.llamadas.length, 0);
  assert.equal(existsSync(f.db), false, "con juego no se abre ni se escribe la base");
  assert.equal(s.estado().pausadoPorJuego, true);

  juego.v = "desconocido";
  r.avanzar(30_000);
  await s.reposo();
  assert.equal(emb.llamadas.length, 0, "estado desconocido también cuenta como juego");

  juego.v = "no";
  r.avanzar(30_000);
  await s.reposo();
  assert.equal(emb.llamadas.length, 1);
  assert.equal(s.estado().pausadoPorJuego, false);
  s.detener();
});

test("corte a mitad de pasada: lo commiteado queda, y la siguiente instancia retoma sólo lo faltante", async () => {
  const f = fixture();
  writeFileSync(path.join(f.cfg.raices[0], "a.md"), "# A\nprimera\n");
  writeFileSync(path.join(f.cfg.raices[0], "b.md"), "# B\nsegunda\n");

  const emb1 = embedderFalso();
  emb1.st.falla = 2; // el segundo documento falla: el primero ya está commiteado
  const r1 = relojFalso();
  const s1 = crear(f, { emb: emb1, r: r1, vig: vigilanciaFalsa() });
  s1.encolar("doc");
  await s1.reposo();
  assert.equal(contar(f.db, "SELECT COUNT(*) n FROM documentos"), 1, "un solo documento commiteado");
  assert.ok(s1.estado().ultimoError, "el error queda en el estado");
  assert.deepEqual(s1.estado().pendientes, ["doc"], "la fuente sigue pendiente");
  s1.detener();

  // Nueva instancia sobre la misma base (como tras reiniciar el motor).
  const emb2 = embedderFalso();
  const s2 = crear(f, { emb: emb2, r: relojFalso(), vig: vigilanciaFalsa() });
  s2.encolar("doc");
  await s2.reposo();
  assert.equal(emb2.llamadas.length, 1, "un solo pedido de embeddings: el documento que faltaba");
  assert.equal(emb2.llamadas[0].length, 1);
  assert.equal(contar(f.db, "SELECT COUNT(*) n FROM documentos"), 2);
  assert.equal(contar(f.db, "SELECT COUNT(*) n FROM fragmentos WHERE embedding IS NULL"), 0, "todo fragmento quedó con vector");
  assert.equal(s2.estado().ultimoError, null);
  s2.detener();
});

test("una edición re-embebe sólo el documento tocado y borra lo que ya no existe", async () => {
  const f = fixture();
  const a = path.join(f.cfg.raices[0], "a.md");
  writeFileSync(a, "# A\nuno\n");
  writeFileSync(path.join(f.cfg.raices[0], "b.md"), "# B\nsin cambios\n");
  const emb = embedderFalso();
  const s = crear(f, { emb, r: relojFalso(), vig: vigilanciaFalsa() });
  s.encolar("doc");
  await s.reposo();
  assert.equal(emb.llamadas.length, 2);

  writeFileSync(a, "# A\nuno editado\n");
  s.encolar("doc");
  await s.reposo();
  assert.equal(emb.llamadas.length, 3);
  assert.equal(emb.llamadas[2].length, 1, "sólo el fragmento de a.md se embebe");
  assert.match(emb.llamadas[2][0], /uno editado/);

  rmSync(path.join(f.cfg.raices[0], "b.md"));
  s.encolar("doc");
  await s.reposo();
  assert.equal(contar(f.db, "SELECT COUNT(*) n FROM documentos"), 1, "b.md se borró del índice");
  assert.equal(emb.llamadas.length, 3, "borrar no embebe nada");
  s.detener();
});

test("la ruta de la base sale de la carpeta de estado de hilos", () => {
  assert.equal(indiceMemoria({}, "/home/ana", "linux"), "/home/ana/.local/state/hilos/memoria.sqlite");
  assert.equal(indiceMemoria({ HILOS_STATE: "/x/estado" }, "/home/ana", "linux"), "/x/estado/memoria.sqlite");
  assert.equal(
    indiceMemoria({ LOCALAPPDATA: "C:\\Users\\ana\\AppData\\Local" }, "C:\\Users\\ana", "win32"),
    "C:\\Users\\ana\\AppData\\Local\\trama\\estado\\hilos\\memoria.sqlite",
  );
});

test.after(() => {
  for (const d of reales) rmSync(d, { recursive: true, force: true });
});

test("sin embebedor: indexa todo en palabras (FTS5 sin vectores), modo palabras y busca; al aparecer completa vectores sin reindexar el texto", async (t) => {
  const f = fixture();
  writeFileSync(path.join(f.cfg.memoriaDir, "n.md"), "# Nota\nla palabra clave es frambuesa\n");
  writeFileSync(path.join(f.cfg.hilosDir, "x.hilo"), "hilo de prueba sobre frambuesa\n");
  const emb = embedderFalso();
  emb.st.sinServ = true;
  const r = relojFalso();
  const vig = vigilanciaFalsa();
  const s = crear(f, { emb, r, vig });
  t.after(() => s.detener());
  s.iniciar();
  r.avanzar(30_000);
  await s.reposo();

  // Nada se queda pendiente ni en error: el texto entra completo y sin vectores.
  assert.equal(s.estado().ultimoError, null);
  assert.deepEqual(s.estado().pendientes, []);
  assert.equal(s.estado().modo, "palabras");
  assert.ok(contar(f.db, "SELECT COUNT(*) n FROM fragmentos") >= 2);
  assert.equal(contar(f.db, "SELECT COUNT(*) n FROM fragmentos WHERE embedding IS NULL"), contar(f.db, "SELECT COUNT(*) n FROM fragmentos"));
  const lector = AlmacenMemoria.abrirLectura(f.db);
  try {
    assert.ok(lector.buscarLexico("frambuesa").length >= 1, "la búsqueda por palabras encuentra resultados");
  } finally {
    lector.cerrar();
  }

  // Aparece el embebedor: el próximo pasaje completa los vectores y no toca los textos ni los ids.
  const ids = contar(f.db, "SELECT COUNT(*) n FROM fragmentos");
  const db = new DatabaseSync(f.db, { readOnly: true });
  t.after(() => db.close());
  const leerIds = db.prepare("SELECT id, texto FROM fragmentos ORDER BY id");
  const antesIds = leerIds.all();
  emb.st.sinServ = false;
  // El reintento sin embebedor (15 min) encola todas las fuentes y completa los vectores.
  r.avanzar(BARRIDA_MD_MS);
  await s.reposo();
  assert.equal(contar(f.db, "SELECT COUNT(*) n FROM fragmentos WHERE embedding IS NULL"), 0);
  assert.equal(contar(f.db, "SELECT COUNT(*) n FROM fragmentos"), ids);
  const despues = leerIds.all();
  assert.deepEqual(despues, antesIds, "mismos ids y textos: sólo se agregaron vectores");
  assert.equal(s.estado().modo, "hibrido");
});

test("a una base que no tiene los índices nuevos se le crean en otro hilo sin tocar los datos, y las consultas los usan", async () => {
  const f = fixture();
  mkdirSync(path.dirname(f.db), { recursive: true });
  const a = AlmacenMemoria.abrir(f.db, { modeloId: "embeddinggemma-300m", dims: 8 });
  a.guardarDocumento({ clave: "doc:x", fuente: "doc", ruta: "/x.md", proyecto: "", titulo: "x", mtime_ms: 1, tamano: 1, sha256: "s", fragmentos: [{ encabezado: "", linea_inicio: 1, linea_fin: 1, texto: "hola", frag_sha256: "h" }] });
  a.cerrar();
  await crearIndices(f.db);
  await crearIndices(f.db);
  assert.equal(contar(f.db, "SELECT COUNT(*) AS n FROM sqlite_master WHERE name IN ('fragmentos_orden', 'fragmentos_sin_vector')"), 2);
  assert.equal(contar(f.db, "SELECT COUNT(*) AS n FROM fragmentos"), 1);
  const c = new DatabaseSync(f.db, { readOnly: true });
  const plan = (sql: string) => (c.prepare(`EXPLAIN QUERY PLAN ${sql}`).all("doc") as { detail: string }[]).map((p) => p.detail).join("; ");
  assert.match(plan("SELECT f.doc_clave, f.frag_sha256 FROM documentos d JOIN fragmentos f ON f.doc_clave = d.clave WHERE d.fuente = ? ORDER BY d.clave, f.orden"), /COVERING INDEX fragmentos_orden/);
  assert.match(plan("SELECT DISTINCT d.clave FROM fragmentos f CROSS JOIN documentos d ON d.clave = f.doc_clave WHERE f.embedding IS NULL AND d.fuente = ?"), /fragmentos_sin_vector/);
  c.close();
});

test("una pasada larga suelta el bucle entre documento y documento, también sin embebedor", async () => {
  const f = fixture();
  const DOCS = 40;
  for (let i = 0; i < DOCS; i++) writeFileSync(path.join(f.cfg.memoriaDir, `n${i}.md`), `# Nota ${i}\ntexto ${i}\n`);
  const emb = embedderFalso();
  emb.st.sinServ = true;
  const s = crear(f, { emb, r: relojFalso(), vig: vigilanciaFalsa() });
  s.encolar("memoria");
  let sigue = true;
  /** Cuántos documentos había guardados en cada vuelta del bucle: si la pasada lo acapara, salta de 0 a todos. */
  const vistos = new Set<number>();
  const fin = s.reposo().then(() => (sigue = false));
  while (sigue) {
    if (existsSync(f.db)) vistos.add(contar(f.db, "SELECT count(*) n FROM sqlite_master WHERE name = 'documentos'") && contar(f.db, "SELECT count(*) n FROM documentos"));
    await new Promise((ok) => setImmediate(ok));
  }
  await fin;
  assert.equal(contar(f.db, "SELECT count(*) n FROM documentos"), DOCS);
  assert.ok(vistos.size > DOCS / 2, `el bucle sólo corrió con ${[...vistos].join(", ")} documentos`);
  await s.detener();
});
