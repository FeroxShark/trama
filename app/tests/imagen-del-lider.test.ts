// La imagen que un líder puso a propósito en el chat (`![](ruta)`) se ve desde lejos aunque esté fuera de la zona; todo lo
// demás sigue negado. El disco es de mentira: los casos de Windows y de Linux corren en cualquier sistema.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { esSecreto } from "../electron/archivos-secretos.ts";
import { crearCacheImagenesRemotas } from "../electron/imagen-remota.ts";
import { candidatas, leerImagenConMtime, type Disco } from "../electron/imagen-local.ts";
import { crearImagenesPuestas, imagenesDe, laPusoElLider, type MensajeDeChat } from "../electron/imagenes-nombradas.ts";
import { conversacionDe } from "../electron/lider-arma.ts";
import { zonaRemota } from "../electron/zona-remota.ts";
import { pedirConReintentos, PRIMERA_ESPERA_MS, REINTENTO_VIVO_MS, REINTENTOS } from "../src/hilo/reintento-imagen.ts";
import { testPosix } from "./plataforma.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");

const CASOS = {
  linux: {
    home: "/home/ana",
    fuera: "/home/ana/.local/state/clima-fotos/día 1.png",
    chat: "/mnt/datos/juego",
    enChat: "/mnt/datos/juego/Capturas del día/x.png",
    env: "/home/ana/.oculto/.env",
    clave: "/home/ana/.ssh/foto.png",
    enlace: "/home/ana/.oculto/enlace.png",
    red: "//servidor/recurso/x.png",
    flujo: null,
  },
  win32: {
    home: "C:\\Users\\ana",
    fuera: "D:\\Capturas\\día 1.png",
    chat: "D:\\Proyectos\\juego",
    enChat: "D:\\Proyectos\\juego\\Capturas del día/x.png",
    env: "D:\\Capturas\\.env",
    clave: "C:\\Users\\ana\\.ssh\\foto.png",
    enlace: "D:\\Capturas\\enlace.png",
    red: "\\\\servidor\\recurso\\x.png",
    flujo: "D:\\Capturas\\notas.txt:x.png",
  },
} as const;

type Archivo = Buffer | { lleva: string };

function discoDe(dados: Record<string, Archivo>): Disco {
  // Como Windows: `/` y `\\` son la misma separación (la de red no se toca).
  const archivos = Object.fromEntries(Object.entries(dados).map(([r, x]) => [/^[A-Z]:/.test(r) ? r.replace(/\//g, "\\") : r, x]));
  const hallar = (r: string): Buffer => {
    const a = archivos[r];
    if (!a || !Buffer.isBuffer(a)) throw new Error("no está");
    return a;
  };
  return {
    mostrable: async (r) => {
      const a = archivos[r];
      if (!a) throw new Error("no está");
      const real = Buffer.isBuffer(a) ? r : a.lleva;
      return esSecreto(r, []) || esSecreto(real, []) ? null : real;
    },
    datos: async (r) => ({ archivo: true, tamano: hallar(r).length, mtimeMs: 1000 }),
    leer: async (r) => hallar(r),
    cabecera: async (r) => hallar(r).subarray(0, 16),
  };
}

const lider = (texto: string): MensajeDeChat => ({ rol: "assistant", texto, modelo: "claude-x", marcas: {} });
const foto = (r: string) => `Mirá:\n\n![captura](${r})`;

for (const plat of ["linux", "win32"] as const) {
  const c = CASOS[plat];
  const zonaDe = (chats: string[] = []) => zonaRemota({ env: {}, home: c.home, plat, registry: "/no/hay.json", tmps: [], chats, real: async (r) => r });
  /** Lo que recibe el celular al pedir `ruta` en el chat con estos mensajes. */
  const pedir = async (ruta: string, mensajes: MensajeDeChat[], archivos: Record<string, Archivo>, chats: string[] = [], siMtime?: number) =>
    leerImagenConMtime(ruta, { plataforma: plat, disco: discoDe(archivos), zona: await zonaDe(chats), puesta: async () => laPusoElLider(mensajes, ruta), siMtime });
  const bytes = (r: unknown) => !!r && typeof r === "object" && "datos" in r;

  test(`${plat}: la imagen de fuera de la zona que puso el líder se ve`, async () => {
    const archivos = { [c.fuera]: PNG };
    assert.ok(bytes(await pedir(c.fuera, [lider(foto(c.fuera))], archivos)));
    for (const texto of [`![a](<${c.fuera}>)`, `- uno **![a](${c.fuera})**`, `| a |\n|---|\n| ![a](${c.fuera}) |`, `# ![a](${c.fuera})`])
      assert.ok(bytes(await pedir(c.fuera, [lider(texto)], archivos)), texto);
    assert.deepEqual(await pedir(c.fuera, [lider(foto(c.fuera))], archivos, [], 1000), { sinCambio: true, mtime: 1000 });
  });

  test(`${plat}: sin que el líder la haya puesto, sigue negada`, async () => {
    const archivos = { [c.fuera]: PNG };
    const enPc = async (mensajes: MensajeDeChat[], que: string) => assert.deepEqual(await pedir(c.fuera, mensajes, archivos), { enPc: true }, que);
    const img = `![a](${c.fuera})`;
    await enPc([], "nadie");
    await enPc([lider(foto(`${c.fuera}.otra.png`))], "el sid de otro chat: allá está otra imagen");
    await enPc([{ rol: "user", texto: img, marcas: {} }], "la persona");
    await enPc([lider(`\`\`\`md\n${img}\n\`\`\``)], "bloque de código");
    await enPc([lider(`Así se escribe: \`${img}\``)], "código en línea");
    await enPc([lider(`> ${img}`)], "cita");
    await enPc([lider(`La ruta es ${c.fuera} y [acá](https://x.invalid)`)], "ruta suelta");
    await enPc([{ ...lider(img), modelo: "<synthetic>" }], "sintético");
    await enPc([{ ...lider(img), marcas: { resumen: true } }], "resumen");
    // Desde lejos y sin `sid`: como antes.
    assert.deepEqual(await leerImagenConMtime(c.fuera, { plataforma: plat, disco: discoDe(archivos), zona: await zonaDe() }), { enPc: true });
  });

  test(`${plat}: la salida de una herramienta no cuenta`, () => {
    const usa = { type: "assistant", uuid: "a", message: { id: "1", model: "claude-x", content: [{ type: "tool_use", id: "t", name: "Bash", input: { command: `echo '![a](${c.fuera})'` } }] } };
    const sale = { type: "user", uuid: "b", message: { content: [{ type: "tool_result", tool_use_id: "t", content: `![a](${c.fuera})` }] } };
    const jsonl = [usa, sale].map((x) => JSON.stringify(x)).join("\n");
    assert.equal(laPusoElLider(conversacionDe("s", null, jsonl).mensajes as MensajeDeChat[], c.fuera), false);
    assert.ok(conversacionDe("s", null, jsonl).mensajes.length, "el transcript se leyó");
  });

  test(`${plat}: ni puesta por el líder pasan claves, lo que no es imagen, la red ni un flujo`, async () => {
    const disfrazado = `${c.fuera}.falso.png`;
    const archivos: Record<string, Archivo> = {
      [disfrazado]: Buffer.from("CLAVE=no-es-una-imagen\n"),
      [c.env]: PNG,
      [c.enlace]: { lleva: c.clave },
      [c.clave]: PNG,
      [c.red]: PNG,
      ...(c.flujo ? { [c.flujo]: PNG } : {}),
    };
    for (const ruta of [disfrazado, c.env, c.enlace, c.clave, c.red, ...(c.flujo ? [c.flujo] : [])])
      assert.ok(!bytes(await pedir(ruta, [lider(foto(ruta))], archivos)), ruta);
    // Un enlace a algo que no se llama como imagen, o que está en otra máquina.
    for (const lleva of [c.fuera.replace(/\.png$/, ".dat"), c.red]) {
      assert.ok(!bytes(await pedir(c.enlace, [lider(foto(c.enlace))], { [c.enlace]: { lleva }, [lleva]: PNG })), lleva);
    }
    const grande = Buffer.concat([PNG, Buffer.alloc(11 * 1024 * 1024)]);
    assert.ok(!bytes(await pedir(c.fuera, [lider(foto(c.fuera))], { [c.fuera]: grande })));
  });

  test(`${plat}: la carpeta de un chat abierto cuenta como proyecto, con los mismos frenos`, async () => {
    const archivos = { [c.enChat]: PNG };
    assert.ok(bytes(await pedir(c.enChat, [], archivos, [c.chat])));
    assert.deepEqual(await pedir(c.enChat, [], archivos), { enPc: true });
    const cerradas = plat === "win32" ? ["D:\\", "C:\\Windows", `${c.home}\\AppData\\Local`, c.home] : ["/", "/etc", `${c.home}/.ssh`, c.home];
    for (const chat of cerradas) assert.deepEqual((await zonaDe([chat])).libres, (await zonaDe()).libres, chat);
  });
}

test("Windows: `/c/…` de Git Bash es `C:\\…`, en la PC y desde lejos", async () => {
  assert.deepEqual(candidatas("/c/Users/ana/mis fotos/x.png", "win32"), ["C:\\Users\\ana\\mis fotos\\x.png"]);
  assert.deepEqual(candidatas("/tmp/x.png", "win32"), []);
  assert.deepEqual(candidatas("/c/x.png", "linux"), ["/c/x.png"]);
  const disco = discoDe({ "D:\\Capturas\\x.png": PNG });
  assert.ok((await leerImagenConMtime("/d/Capturas/x.png", { plataforma: "win32", disco }))! && true);
  const zona = await zonaRemota({ env: {}, home: "C:\\Users\\ana", plat: "win32", registry: "/no/hay.json", tmps: [], real: async (r) => r });
  const r = await leerImagenConMtime("/d/Capturas/x.png", { plataforma: "win32", disco, zona, puesta: async () => true });
  assert.ok(r && "datos" in r);
});

test("imagenesDe: las que se dibujan, también en listas anidadas", () => {
  assert.deepEqual(imagenesDe("![a](/a.png)\n\n- x\n  - ![b](/b b.png)\n\n```\n![c](/c.png)\n```"), ["/a.png", "/b b.png"]);
});

test("caché remota: dos chats a la vez no comparten la respuesta del host", async () => {
  const cache = crearCacheImagenesRemotas();
  const [a, b] = await Promise.all([
    cache.obtener("pc", "/a.png", async () => ({ tipo: "image/png", datos: "iVBORw0KGgo=", mtime: 1 }), "uno"),
    cache.obtener("pc", "/a.png", async () => ({ enPc: true }), "otro"),
  ]);
  assert.ok(a && "datos" in a);
  assert.deepEqual(b, { enPc: true });
});

// Lo que una carpeta de chat no abre, y lo que sí.
const CARPETAS = {
  linux: {
    cerradas: ["/run/media/x/disco", "/run/media/x/disco/proyecto", "/var/www", "/mnt", "/mnt/c", "/media", "/media/x", "/media/x/disco", "/mnt/datos/.oculto", "/home/otro", "/home/otro/proyecto", "/opt/.x/y"],
    abiertas: ["/mnt/datos/proyecto", "/media/x/disco/proyecto", "/opt/juego"],
  },
  win32: {
    cerradas: ["D:\\", "D:\\.x", "D:\\Proyectos\\.oculto", "C:\\Users\\otro", "C:\\Users\\otro\\proyecto", "c:\\users\\Public", "C:\\ProgramData\\x", "D:\\$Recycle.Bin\\x"],
    abiertas: ["D:\\Proyectos\\juego", "C:\\Proyectos", "C:\\Users\\ana\\juego"],
  },
} as const;

for (const plat of ["linux", "win32"] as const) {
  const home = CASOS[plat].home;
  const zona = (o: { chats?: string[]; registry?: string }) => zonaRemota({ env: {}, home, plat, registry: "/no/hay.json", tmps: [], real: async (r) => r, ...o });

  test(`${plat}: la carpeta de un chat no abre montajes, carpetas del sistema, ocultas ni perfiles ajenos`, async () => {
    const base = (await zona({})).libres;
    for (const chat of CARPETAS[plat].cerradas) assert.deepEqual((await zona({ chats: [chat] })).libres, base, chat);
    for (const chat of CARPETAS[plat].abiertas) assert.ok((await zona({ chats: [chat] })).libres.includes(chat), chat);
  });
}

test("lo del registry no cambia: un proyecto en una raíz de montaje sigue valiendo", { skip: process.platform === "win32" }, async () => {
  const dir = carpetaTemporal("trama-registry-");
  try {
    const registry = path.join(dir, "registry.json");
    writeFileSync(registry, JSON.stringify({ projects: [{ name: "d", path: "/mnt/disco-que-no-esta" }] }));
    const z = await zonaRemota({ env: {}, home: "/home/ana", plat: "linux", registry, tmps: [] });
    assert.ok(z.libres.includes("/mnt/disco-que-no-esta"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("imágenes halladas: se recuerdan por chat, con tope, y un sid que no es de líder ni se lee", async () => {
  let lecturas = 0;
  const hay: Record<string, string> = { a: "![x](/a.png) ![y](/b.png)", b: "![z](/c.png)" };
  const puesta = crearImagenesPuestas(async (s) => (lecturas++, [lider(hay[s] ?? "")]), { chats: 1, rutas: 10 });
  const si = async () => true;
  assert.equal(await puesta("a", "/a.png", si), true);
  assert.equal(await puesta("a", "/b.png", si), true);
  assert.equal(await puesta("a", "/a.png", si), true);
  assert.equal(lecturas, 1);
  assert.equal(await puesta("w", "/a.png", async () => false), false);
  assert.equal(lecturas, 1);
  // Lo que todavía no estaba se vuelve a buscar.
  assert.equal(await puesta("a", "/d.png", si), false);
  hay.a += " ![d](/d.png)";
  assert.equal(await puesta("a", "/d.png", si), true);
  assert.equal(await puesta("b", "/a.png", si), false);
  // Tope de un chat: `b` echó a `a`.
  const antes = lecturas;
  assert.equal(await puesta("a", "/a.png", si), true);
  assert.equal(lecturas, antes + 1);
});

test("reintento: terminado el mensaje se insiste con tope; mientras llega, hasta que aparece", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const vaciar = () => new Promise((r) => setImmediate(r));
  const correr = async (vivo: boolean, apareceEn: number, pasos: number, paso: number) => {
    let n = 0;
    const vistos: unknown[] = [];
    const soltar = pedirConReintentos(async () => (++n >= apareceEn ? "imagen" : { enPc: true }), vivo, (x) => vistos.push(x));
    for (let i = 0; i < pasos; i++) {
      await vaciar();
      t.mock.timers.tick(paso);
    }
    await vaciar();
    soltar();
    return { n, ultimo: vistos.at(-1) };
  };
  // Recién terminado: llega al disco un rato después.
  assert.deepEqual(await correr(false, 3, 6, PRIMERA_ESPERA_MS * 8), { n: 3, ultimo: "imagen" });
  // Nunca: se corta.
  assert.deepEqual(await correr(false, 99, 12, PRIMERA_ESPERA_MS * 16), { n: 1 + REINTENTOS, ultimo: { enPc: true } });
  assert.deepEqual(await correr(true, 9, 12, REINTENTO_VIVO_MS), { n: 9, ultimo: "imagen" });
});

const tmp = realpathSync(carpetaTemporal("trama-imagen-lider-"));
after(() => rmSync(tmp, { recursive: true, force: true }));

testPosix("con el disco de verdad: la de una carpeta oculta se ve; un .env renombrado y un enlace a una clave, no", async () => {
  const poner = (rel: string, contenido: Buffer | string) => {
    const r = path.join(tmp, rel);
    mkdirSync(path.dirname(r), { recursive: true });
    writeFileSync(r, contenido);
    return r;
  };
  const buena = poner(".local/state/clima-fotos/x.png", PNG);
  const renombrada = poner(".oculto/env.png", "CLAVE=x\n");
  const clave = poner(".ssh/id_rsa", PNG);
  const enlace = path.join(tmp, ".oculto/enlace.png");
  symlinkSync(clave, enlace);
  const zona = await zonaRemota({ env: {}, home: tmp, plat: "linux", registry: path.join(tmp, "no.json"), tmps: [] });
  const pedir = (r: string) => leerImagenConMtime(r, { plataforma: "linux", zona, puesta: async () => true });
  const bien = await pedir(buena);
  assert.ok(bien && "datos" in bien);
  for (const r of [renombrada, enlace]) {
    const x = await pedir(r);
    assert.ok(!x || !("datos" in x), r);
  }
});
