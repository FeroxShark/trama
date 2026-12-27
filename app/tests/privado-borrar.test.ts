import assert from "node:assert/strict";
import { existsSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import * as registro from "../electron/privado/registro.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

function carpeta(t: TestContext): string {
  const raiz = carpetaTemporal("privado-borrar-");
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  return raiz;
}

function archivo(raiz: string, ruta: string): string {
  const entera = join(raiz, ...ruta.split("/"));
  mkdirSync(dirname(entera), { recursive: true });
  writeFileSync(entera, "x");
  return entera;
}

const rastros = (id: string) => [
  `estado/adjuntos/${id}/mi informe.pdf`,
  `estado/claude/projects/-boveda-proyectos-general/${id}.jsonl`,
  `estado/claude/projects/-boveda-proyectos-general/${id}/subagents/a.jsonl`,
  `estado/claude/file-history/${id}/v1`,
  `estado/claude/session-env/${id}/env`,
  `estado/claude/debug/${id}.txt`,
  `estado/dsh/dsh/${id}.jsonl`,
];

test("borrar un chat se lleva sus adjuntos y su transcripción, y deja los de los demás", (t) => {
  const raiz = carpeta(t);
  const { id } = registro.nuevoChat(raiz, "general");
  const otro = registro.nuevoChat(raiz, "general").id;
  const suyos = rastros(id).map((r) => archivo(raiz, r));
  const ajenos = rastros(otro).map((r) => archivo(raiz, r));

  registro.borrarChat(raiz, id);

  assert.deepEqual(suyos.filter((r) => existsSync(r)), []);
  assert.deepEqual(ajenos.filter((r) => !existsSync(r)), []);
  assert.deepEqual(registro.listar(raiz).chats.map((c) => c.id), [otro]);
});

test("borrar un chat no sigue un enlace que el agente haya puesto en lugar de una carpeta", { skip: process.platform !== "linux" }, (t) => {
  const raiz = carpeta(t);
  const afuera = carpeta(t);
  const { id } = registro.nuevoChat(raiz, "general");
  const ajeno = archivo(afuera, `p/${id}.jsonl`);
  const enlazado = archivo(afuera, "dentro/queda.txt");
  mkdirSync(join(raiz, "estado", "claude"), { recursive: true });
  mkdirSync(join(raiz, "estado", "adjuntos"), { recursive: true });
  symlinkSync(afuera, join(raiz, "estado", "claude", "projects"));
  symlinkSync(join(afuera, "dentro"), join(raiz, "estado", "adjuntos", id));

  registro.borrarChat(raiz, id);

  assert.ok(existsSync(ajeno));
  assert.ok(existsSync(enlazado));
  assert.deepEqual(registro.listar(raiz).chats, []);
});
