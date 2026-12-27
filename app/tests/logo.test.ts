import { test } from "node:test";
import { soloPosix } from "./plataforma.ts";
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { mapaMonogramas, monograma, monogramaDe, monogramas, PALETA, tono } from "../src/barra/logo-logica.ts";
import { candidatos, iconoDe, iconosDe, LUGARES } from "../electron/iconos.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

test("monograma: dos letras de una palabra, iniciales de dos", () => {
  assert.equal(monograma("atlas"), "At");
  assert.equal(monograma("atlas-web"), "AW");
  assert.equal(monograma("Atlas Web"), "AW");
  assert.equal(monograma("SpaceLens"), "SL");
  assert.equal(monograma("ana.corp"), "AC");
  assert.equal(monograma("x"), "X");
  assert.equal(monograma("ñandú"), "Ña");
  assert.equal(monograma("--"), "·");
});

test("monogramas: dos iguales → distintos; tres → tres; sin choques, como hoy", () => {
  assert.deepEqual(monogramas(["shark", "shell"]), ["Sh", "Sl"]);
  assert.deepEqual(monogramas(["shark", "shell", "shade"]), ["Sh", "Sl", "Sd"]);
  assert.deepEqual(monogramas(["Atlas Web", "atlas-web"]), ["AW", "AB"]);
  assert.deepEqual(monogramas(["atlas", "brote"]), [monograma("atlas"), monograma("brote")]);
  // el orden cuenta: el primero se queda con el suyo
  assert.deepEqual(monogramas(["shell", "shark"]), ["Sh", "Sr"]);
  assert.deepEqual(monogramas(["shell", "shark"]), monogramas(["shell", "shark"]));
  // sin más consonantes en el nombre: igual salen distintos
  assert.deepEqual(monogramas(["ab", "ab", "ab"]), ["Ab", "Ac", "Ad"]);
  // sin letras no hay con qué distinguirlos
  assert.deepEqual(monogramas(["--", "--"]), ["·", "·"]);
});

test("mapaMonogramas: el mismo mapa en cualquier orden de la lista; el nombre es el título o el slug", () => {
  const mapa = mapaMonogramas(["shell", "shark", "brote"], {});
  assert.deepEqual(mapa, { brote: "Br", shark: "Sh", shell: "Sl" });
  assert.deepEqual(mapaMonogramas(["brote", "shell", "shark", "shell"], {}), mapa);
  // con título: ese nombre es el que se monogramea
  assert.deepEqual(mapaMonogramas(["p1", "p2"], { p1: "shark", p2: "shell" }), { p1: "Sh", p2: "Sl" });
});

test("monogramaDe: el del mapa si está; si no, el suyo", () => {
  const mapa = mapaMonogramas(["shell", "shark"], {});
  assert.equal(monogramaDe(mapa, "shell", "Otro nombre"), "Sl");
  assert.equal(monogramaDe(mapa, "nuevo", "Atlas Web"), "AW");
  assert.equal(monogramaDe(mapa, "atlas"), "At");
});

test("el tono es de la paleta y siempre el mismo para el mismo nombre", () => {
  assert.equal(PALETA.length, 10);
  assert.equal(tono("atlas"), tono("Atlas"));
  assert.ok((PALETA as readonly string[]).includes(tono("brote")));
  const usados = new Set(["atlas", "brote", "cauce", "dique", "estela", "faro", "gruta", "hebra"].map(tono));
  assert.ok(usados.size >= 4, "ocho nombres distintos no caen todos en los mismos tonos");
});

test("candidatos: primero el del registry, después los lugares fijos en el orden del dueño", { skip: soloPosix("rutas POSIX (/p/atlas/docs/marca.png)") }, () => {
  const c = candidatos({ ruta: "/p/atlas", icono: "docs/marca.png" });
  assert.equal(c[0], "/p/atlas/docs/marca.png");
  assert.equal(c.length, LUGARES.length + 1);
  assert.equal(candidatos({ ruta: "/p/atlas", icono: "~/iconos/atlas.svg" })[0], path.join(os.homedir(), "iconos/atlas.svg"));
  assert.equal(candidatos({ ruta: "/p/atlas", icono: "/abs/a.png" })[0], "/abs/a.png");
  assert.equal(candidatos({ ruta: "/p/atlas", icono: null }).length, LUGARES.length);
  // favicon, logo, icon, public/favicon, app/public/favicon, assets/icon, build/icon, src-tauri/icons/icon.png
  const orden = ["favicon.svg", "favicon.ico", "favicon.png", "logo.svg", "logo.png", "icon.svg", "icon.png", "public/favicon.svg", "app/public/favicon.svg", "assets/icon.svg", "build/icon.svg", "src-tauri/icons/icon.png"];
  const pos = orden.map((l) => LUGARES.indexOf(l));
  assert.ok(pos.every((x) => x >= 0), "están todos");
  assert.deepEqual(pos, [...pos].sort((x, y) => x - y), "en ese orden");
  // ninguno baja más de tres carpetas ni entra a lo prohibido
  for (const l of LUGARES) {
    assert.ok(l.split("/").length - 1 <= 3, l);
    assert.ok(!/node_modules|\.git|dist/.test(l), l);
  }
});

test("iconoDe: lee el primero que exista y lo devuelve como data URL", async () => {
  const dir = carpetaTemporal("hilos-iconos-");
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"/>';
  assert.equal(await iconoDe({ ruta: dir, icono: null }), null);

  await mkdir(path.join(dir, "public"));
  await writeFile(path.join(dir, "public", "favicon.svg"), svg);
  await writeFile(path.join(dir, "logo.png"), "no importa");
  assert.equal(await iconoDe({ ruta: dir, icono: null }), `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`);

  // El del registry gana; los PNG pasan por el achicador.
  await writeFile(path.join(dir, "marca.png"), "png");
  assert.equal(await iconoDe({ ruta: dir, icono: "marca.png" }, (b) => `achicado:${b.length}`), "achicado:3");
  // Uno que no se pudo leer como imagen no corta la búsqueda.
  await writeFile(path.join(dir, "rota.png"), "png");
  assert.match((await iconoDe({ ruta: dir, icono: "rota.png" }, () => null)) ?? "", /^data:image\/svg/);
  // Ni una extensión rara, ni uno que no existe.
  assert.match((await iconoDe({ ruta: dir, icono: "package.json" })) ?? "", /^data:image\/svg/);

  assert.deepEqual(Object.keys(await iconosDe([{ slug: "con", ruta: dir, icono: null }, { slug: "sin", ruta: path.join(dir, "nada"), icono: null }])), ["con"]);
});

test("Logo, LogoCab y Riel descartan el ícono roto con onError para caer al monograma", async () => {
  const logoTsx = await readFile(new URL("../src/barra/Logo.tsx", import.meta.url), "utf8");
  const rielTsx = await readFile(new URL("../src/barra/Riel.tsx", import.meta.url), "utf8");
  assert.equal((logoTsx.match(/onError=\{\(\) => descartar\(/g) ?? []).length, 2, "Logo y LogoCab manejan onError");
  assert.match(rielTsx, /onError=\{\(\) => descartar\(f\.proyecto\)\}/, "Riel maneja onError");
});
