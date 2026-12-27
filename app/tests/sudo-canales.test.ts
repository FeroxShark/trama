// Canales IPC/RPC de pedidos de sudo (electron/nucleo.ts, preload.cts, puente.ts, windows/src/canales.json):
// - `sudo:pedir` entra desde el motor/MCP por el socket local (`llamarLocal`, mismo camino que `contestar_pregunta`).
// - `sudo:pendientes`, `sudo:aprobar` y `sudo:rechazar` sólo admiten ventana o cliente tailnet identificado (nunca MCP ni navegador sin identidad).
// - Una llamada RPC a `sudo:aprobar` con clave nunca deja la clave en logs capturados, errores ni eventos `sudo:cambio`.
// - En Windows, `maquina: "local"` devuelve no disponible.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { carpetaTemporal } from "../scripts/temporales.mjs";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && spec.endsWith(".js") && ctx.parentURL?.includes("/electron/")) {
      const ts = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec.slice(0, -3) + ".ts");
      if (existsSync(ts)) return next(spec.slice(0, -3) + ".ts", ctx);
    }
    return next(spec, ctx);
  },
});

const tmp = carpetaTemporal("trama-sudo-canales-");
after(() => rmSync(tmp, { recursive: true, force: true }));
const casa = path.join(tmp, "casa");
mkdirSync(casa, { recursive: true });
process.env.HOME = casa;
process.env.USERPROFILE = casa;
process.env.LOCALAPPDATA = path.join(casa, "AppData", "Local");
for (const k of ["XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_STATE_HOME"]) delete process.env[k];
process.env.HILOS_STATE = path.join(tmp, "estado");
process.env.HILOS_SESIONES = path.join(tmp, "sesiones");
process.env.CLAUDE_CONFIG_DIR = path.join(tmp, "claude");
process.env.PA_STATE = path.join(tmp, "pa");
process.env.HILOS_HISTORIAL = "0";
process.env.HILOS_PRUEBA = "1";

const nucleo = await import("../electron/nucleo.ts");
const { crearRemoto } = await import("../electron/remoto.ts");
const { log } = await import("../electron/log.ts");
const { esperarHasta } = await import("./esperar.ts");
/** El id del único pedido pendiente, cuando ya está (el núcleo primero averigua quién es el líder que pide). */
const pendiente = async (s: nucleo.SudoPedidos): Promise<string> => {
  await esperarHasta(() => s.pendientes().length === 1);
  return s.pendientes()[0]!.id;
};

nucleo.armarNucleo();

type PedidoInterno = nucleo.PedidoSudoVista & {
  clave?: string;
  resolver: (v: unknown) => void;
};

/** Doble de prueba que cumple la firma de `crearSudoPedidos(...)` y guarda `clave` adrede para probar que el canal la filtra. */
function crearSudoFalso(opts: { fallarConClave?: boolean } = {}) {
  const lista: PedidoInterno[] = [];
  const oyentes = new Set<() => void>();
  const avisar = () => {
    for (const cb of oyentes) cb();
  };
  const aprobados: { id: string; comandoFinal: string; clave: string }[] = [];
  const rechazados: string[] = [];
  const recibidos: unknown[] = [];
  let seq = 0;

  const instancia: nucleo.SudoPedidos = {
    pedir(x) {
      recibidos.push(x);
      const id = `sudo-${++seq}`;
      const ahora = Date.now();
      return new Promise((resolve) => {
        lista.push({
          id,
          lider: String(x.lider ?? "lider-1"),
          maquina: String(x.maquina ?? "local"),
          comando: String(x.comando ?? ""),
          motivo: String(x.motivo ?? ""),
          creado: ahora,
          vence: ahora + 120_000,
          resolver: resolve,
        });
        avisar();
      });
    },
    pendientes() {
      return lista.map((p) => ({ ...p }));
    },
    async aprobar(id, comandoFinal, clave) {
      const idx = lista.findIndex((p) => p.id === id);
      if (idx < 0) throw new Error(`pedido inexistente: ${id}`);
      const item = lista[idx]!;
      // Incluso si el módulo anotara la clave por error o fallara nombrándola, los canales nunca deben filtrarla.
      item.clave = clave;
      avisar();
      if (opts.fallarConClave) throw new Error(`falló sudo con ${clave}`);
      aprobados.push({ id, comandoFinal, clave });
      lista.splice(idx, 1);
      avisar();
      const res = { ok: true, id, comando: comandoFinal };
      item.resolver(res);
      return res;
    },
    rechazar(id) {
      const idx = lista.findIndex((p) => p.id === id);
      if (idx < 0) return false;
      const [item] = lista.splice(idx, 1);
      rechazados.push(id);
      avisar();
      item!.resolver({ ok: false, rechazado: true });
      return true;
    },
    alCambiar(cb) {
      oyentes.add(cb);
      return () => oyentes.delete(cb);
    },
  };
  return { instancia, aprobados, rechazados, recibidos };
}

test("RPC sudo:aprobar con 'clave-prueba-XYZ' no deja esa cadena en logs, errores ni en sudo:cambio", async (t) => {
  const CLAVE = "clave-prueba-XYZ";
  const falso = crearSudoFalso();
  nucleo.ponerSudoPedidos(falso.instancia, { plataforma: () => "linux" });

  const eventosCambio: unknown[] = [];
  const quitarCambio = nucleo.escuchar((canal, dato) => {
    if (canal === "sudo:cambio") eventosCambio.push(dato);
  });

  // Captura console.error y log.escribir para confirmar que la clave nunca aparece en ningún log.
  const logsCapturados: string[] = [];
  const origConsoleError = console.error;
  const origLogEscribir = log.escribir;
  console.error = (...args: unknown[]) => {
    logsCapturados.push(args.map(String).join(" "));
  };
  log.escribir = (nivel, donde, detalle) => {
    logsCapturados.push(`${nivel} ${donde} ${String(detalle)}`);
    origLogEscribir(nivel, donde, detalle);
  };

  // Servidor HTTP real del canal remoto (tailnet autenticada) conectado a `nucleo.llamarRemoto(..., { tailnet: true })`.
  const remoto = crearRemoto({
    dist: tmp,
    preload: path.join(tmp, "preload.cjs"),
    nombres: ["localhost", "127.0.0.1"],
    propias: [],
    entra: async () => true,
    llamar: (canal, args, cliente, ip) => nucleo.llamarRemoto(canal, args, cliente, ip, { tailnet: true }),
    consulta: () => ({}),
    seFue: nucleo.soltarRemoto,
    changelog: "",
    latidoMs: 60_000,
  });
  const srv = await remoto.escuchar("127.0.0.1", 0);
  const puerto = (srv.address() as AddressInfo).port;

  t.after(async () => {
    quitarCambio();
    console.error = origConsoleError;
    log.escribir = origLogEscribir;
    nucleo.ponerSudoPedidos(null);
    srv.closeAllConnections();
    await new Promise<void>((ok) => srv.close(() => ok()));
  });

  const rpc = (canal: string, args: unknown[]) =>
    new Promise<{ ok: boolean; valor?: unknown; error?: string }>((resolve, reject) => {
      const req = http.request(
        {
          host: "127.0.0.1",
          port: puerto,
          path: "/rpc",
          method: "POST",
          headers: {
            host: `localhost:${puerto}`,
            origin: `http://localhost:${puerto}`,
            "content-type": "application/json",
            "x-trama-cliente": "abcdef0123456789",
          },
        },
        (res) => {
          let cuerpo = "";
          res.setEncoding("utf8");
          res.on("data", (d) => (cuerpo += d));
          res.on("end", () => resolve(JSON.parse(cuerpo)));
        },
      );
      req.on("error", reject);
      req.end(JSON.stringify({ canal, args }));
    });

  // 1) MCP/motor pide sudo por el socket local (`llamarLocal`, mismo camino que `contestar_pregunta`).
  const promesaPedido = nucleo.llamarLocal(
    "sudo:pedir",
    [{ lider: "sid-lider", maquina: "local", comando: "systemctl restart foo", motivo: "aplicar cambio" }],
    "mcp-cliente-1",
  );
  await esperarHasta(() => eventosCambio.length === 1);

  // 2) El cliente tailnet lee pendientes y aprueba por POST /rpc con la clave secreta.
  const pend = await rpc("sudo:pendientes", []);
  assert.equal(pend.ok, true);
  assert.equal((pend.valor as nucleo.PedidoSudoVista[]).length, 1);
  const id = (pend.valor as nucleo.PedidoSudoVista[])[0]!.id;

  const r = await rpc("sudo:aprobar", [id, "systemctl restart foo --no-block", CLAVE]);
  assert.equal(r.ok, true);
  const resultadoPedido = await promesaPedido;
  assert.deepEqual(resultadoPedido, { ok: true, id, comando: "systemctl restart foo --no-block" });
  assert.deepEqual(falso.aprobados, [{ id, comandoFinal: "systemctl restart foo --no-block", clave: CLAVE }]);

  // 3) Verificación estricta: ni logs, ni archivo trama.log, ni payloads de `sudo:cambio`, ni `redactarArgsRpc` contienen la clave.
  assert.ok(eventosCambio.length >= 2);
  assert.equal(JSON.stringify(eventosCambio).includes(CLAVE), false, "la clave no puede aparecer en sudo:cambio");
  assert.equal(logsCapturados.join("\n").includes(CLAVE), false, "la clave no puede aparecer en logs capturados");
  if (existsSync(log.archivo)) {
    assert.equal(readFileSync(log.archivo, "utf8").includes(CLAVE), false, "la clave no puede aparecer en trama.log");
  }
  assert.equal(JSON.stringify(nucleo.redactarArgsRpc("sudo:aprobar", [id, "cmd", CLAVE])).includes(CLAVE), false);

  // 4) Incluso si `aprobar()` tira un error que nombra la clave, el canal la redacta antes de responder.
  const falsoError = crearSudoFalso({ fallarConClave: true });
  nucleo.ponerSudoPedidos(falsoError.instancia, { plataforma: () => "linux" });
  const p2 = nucleo.llamarLocal("sudo:pedir", [{ lider: "sid-2", maquina: "local", comando: "id", motivo: "test" }], "mcp-cliente-2");
  void p2.catch(() => {});
  const id2 = await pendiente(falsoError.instancia);
  const rErr = await rpc("sudo:aprobar", [id2, "id", CLAVE]);
  assert.equal(rErr.ok, false);
  assert.equal(String(rErr.error).includes(CLAVE), false, "el error de sudo:aprobar no puede devolver la clave");
  assert.match(String(rErr.error), /\[redactado\]/);
});

test("orígenes: ventana y tailnet identificada aprueban/rechazan; MCP y navegador sin identidad quedan bloqueados", async (t) => {
  const falso = crearSudoFalso();
  nucleo.ponerSudoPedidos(falso.instancia, { plataforma: () => "linux" });
  t.after(() => nucleo.ponerSudoPedidos(null));

  // `SOLO_PC_TAILNET` bloquea `sudo:pedir` desde tailnet, pero NO bloquea `sudo:pendientes/aprobar/rechazar` (el celular aprueba).
  assert.equal(nucleo.SOLO_PC_TAILNET.has("sudo:pedir"), true);
  for (const c of ["sudo:pendientes", "sudo:aprobar", "sudo:rechazar"]) {
    assert.equal(nucleo.SOLO_PC_TAILNET.has(c), false, `${c} no va en SOLO_PC_TAILNET`);
  }

  // Tailnet y navegador NO pueden abrir pedidos con `sudo:pedir`.
  await assert.rejects(
    nucleo.llamarRemoto("sudo:pedir", [{ lider: "x", maquina: "local", comando: "id", motivo: "m" }], "cel", "100.64.0.2", { tailnet: true }),
    /main\.soloPc/,
  );
  await assert.rejects(
    nucleo.llamarRemoto("sudo:pedir", [{ lider: "x", maquina: "local", comando: "id", motivo: "m" }], "web", "127.0.0.1", { local: true }),
    /sólo disponible para el motor\/MCP/,
  );

  // Creamos un pedido legítimo desde MCP (`llamarLocal`).
  const p1 = nucleo.llamarLocal("sudo:pedir", [{ lider: "sid-1", maquina: "local", comando: "pacman -Syu", motivo: "actualizar" }], "mcp-1");
  const id1 = await pendiente(falso.instancia);

  // Origen MCP (la llave de `pa`, o ninguna) NO puede listar, aprobar ni rechazar; y pedir `local:canales` ya no lo vuelve ventana.
  await assert.rejects(nucleo.llamarLocal(nucleo.CANALES, [], "mcp-1", "pa"), /sólo de la ventana/);
  await assert.rejects(nucleo.llamarLocal(nucleo.CANALES, [], "mcp-1"), /sólo de la ventana/);
  await assert.rejects(nucleo.llamarLocal("sudo:pendientes", [], "mcp-1", "pa"), /sólo de la ventana/);
  await assert.rejects(nucleo.llamarLocal("sudo:aprobar", [id1, "pacman -Syu", "clave-prueba-XYZ"], "mcp-1", "pa"), /sólo de la ventana/);
  await assert.rejects(nucleo.llamarLocal("sudo:rechazar", [id1], "mcp-1", "pa"), /sólo de la ventana/);

  // Origen navegador sin identidad (modo local `navegador: true`, loopback sin `tailnet`, o sin IP ni `tailnet`) NO puede listar, aprobar ni rechazar.
  await assert.rejects(nucleo.llamarRemoto("sudo:pendientes", [], "web", "127.0.0.1", { local: true }), /origen no autorizado/);
  await assert.rejects(nucleo.llamarRemoto("sudo:aprobar", [id1, "pacman -Syu", "clave-prueba-XYZ"], "web", "127.0.0.1", { local: true }), /origen no autorizado/);
  await assert.rejects(nucleo.llamarRemoto("sudo:rechazar", [id1], "web", "127.0.0.1", { local: true }), /origen no autorizado/);
  await assert.rejects(nucleo.llamarRemoto("sudo:aprobar", [id1, "pacman -Syu", "clave-prueba-XYZ"], "web", "127.0.0.1"), /origen no autorizado/);
  await assert.rejects(nucleo.llamarRemoto("sudo:aprobar", [id1, "pacman -Syu", "clave-prueba-XYZ"], "web"), /origen no autorizado/);

  // La ventana directa (IPC todo-en-uno: `{ sender: {} }`) SÍ puede listar y rechazar.
  const mapa = new Map(nucleo.manejadoresAnotados());
  const ventana = { sender: {} };
  const vistos = (await mapa.get("sudo:pendientes")!(ventana)) as nucleo.PedidoSudoVista[];
  assert.equal(vistos.length, 1);
  assert.equal(vistos[0]!.id, id1);
  assert.equal(await mapa.get("sudo:rechazar")!(ventana, id1), true);
  assert.deepEqual(await p1, { ok: false, rechazado: true });

  // La ventana cliente conectada al motor (`ventana-cliente.ts`, con la llave de ventana) SÍ puede aprobar. El rol es del pedido, no del
  // cliente: otro que repite su mismo id con la llave de `pa` no puede. Y una ventana no abre pedidos.
  const p2 = nucleo.llamarLocal("sudo:pedir", [{ lider: "sid-2", maquina: "local", comando: "id", motivo: "ver" }], "mcp-2");
  const id2 = await pendiente(falso.instancia);
  await nucleo.llamarLocal(nucleo.CANALES, [], "ventana-cliente-1", "ventana");
  await assert.rejects(nucleo.llamarLocal("sudo:aprobar", [id2, "id", "clave-ok"], "ventana-cliente-1", "pa"), /sólo de la ventana/);
  await assert.rejects(nucleo.llamarLocal("sudo:pedir", [{ lider: "x", comando: "id" }], "ventana-cliente-1", "ventana"), /sólo disponible para el motor\/MCP/);
  await nucleo.llamarLocal("sudo:aprobar", [id2, "id", "clave-ok"], "ventana-cliente-1", "ventana");
  assert.deepEqual(await p2, { ok: true, id: id2, comando: "id" });
  nucleo.soltarLocal("ventana-cliente-1");

  // Cliente tailnet identificado (celular) SÍ puede rechazar.
  const p3 = nucleo.llamarLocal("sudo:pedir", [{ lider: "sid-3", maquina: "local", comando: "id", motivo: "celu" }], "mcp-3");
  const id3 = await pendiente(falso.instancia);
  assert.equal(await nucleo.llamarRemoto("sudo:rechazar", [id3], "cel", "100.64.0.9", { tailnet: true }), true);
  assert.deepEqual(await p3, { ok: false, rechazado: true });
});

test("Windows: 'local' devuelve no disponible en sudo:pedir y sudo:aprobar; otra máquina remota sigue pasando", async (t) => {
  const falso = crearSudoFalso();
  nucleo.ponerSudoPedidos(falso.instancia, { plataforma: () => "win32" });
  t.after(() => nucleo.ponerSudoPedidos(null));

  await assert.rejects(
    nucleo.llamarLocal("sudo:pedir", [{ lider: "sid-w", maquina: "local", comando: "id", motivo: "win" }], "mcp-w"),
    /no disponible en Windows/i,
  );
  await assert.rejects(
    nucleo.llamarLocal("sudo:pedir", [{ lider: "sid-w", comando: "id", motivo: "win-default" }], "mcp-w"),
    /no disponible en Windows/i,
  );

  // Un pedido dirigido a otra máquina (p. ej. Linux remota) sí se acepta y aprueba.
  const pRemota = nucleo.llamarLocal("sudo:pedir", [{ lider: "sid-w", maquina: "pc", comando: "systemctl status foo", motivo: "remota" }], "mcp-w");
  const idRem = await pendiente(falso.instancia);
  const mapa = new Map(nucleo.manejadoresAnotados());
  await mapa.get("sudo:aprobar")!({ sender: {} }, idRem, "systemctl status foo", "clave-remota");
  assert.deepEqual(await pRemota, { ok: true, id: idRem, comando: "systemctl status foo" });
});

test("sudo:pedir normaliza la entrada: maquina por defecto local y validaciones de comando/lider/motivo", async (t) => {
  const falso = crearSudoFalso();
  nucleo.ponerSudoPedidos(falso.instancia, { plataforma: () => "linux" });
  t.after(() => nucleo.ponerSudoPedidos(null));

  // 1) Sin `maquina` el sudo recibe "local".
  const p1 = nucleo.llamarLocal("sudo:pedir", [{ lider: "sid-x", comando: "id", motivo: "m" }], "mcp-x");
  void p1.catch(() => {});
  await pendiente(falso.instancia);
  assert.deepEqual(falso.recibidos.at(-1), { lider: "sid-x", comando: "id", motivo: "m", maquina: "local", origen: { comprobado: false, nombre: "", proyecto: "" } });
  falso.instancia.rechazar(falso.instancia.pendientes().at(-1)!.id);

  // 2) Comando vacío, sólo espacios o no string: rechaza.
  for (const comando of ["", "   ", 42]) {
    await assert.rejects(
      nucleo.llamarLocal("sudo:pedir", [{ lider: "sid-x", comando, motivo: "m" }], "mcp-x"),
      /Pedido de sudo inválido/,
    );
  }

  // 3) Comando de 4001 caracteres: rechaza.
  await assert.rejects(
    nucleo.llamarLocal("sudo:pedir", [{ lider: "sid-x", comando: "a".repeat(4001), motivo: "m" }], "mcp-x"),
    /Pedido de sudo inválido/,
  );

  // 4) Sin `lider`: rechaza.
  await assert.rejects(
    nucleo.llamarLocal("sudo:pedir", [{ comando: "id", motivo: "m" }], "mcp-x"),
    /Pedido de sudo inválido: lider/,
  );

  // 5) Motivo de 600 caracteres llega recortado a 500.
  const p5 = nucleo.llamarLocal("sudo:pedir", [{ lider: "sid-x", comando: "id", motivo: "m".repeat(600) }], "mcp-x");
  void p5.catch(() => {});
  await pendiente(falso.instancia);
  assert.equal((falso.recibidos.at(-1) as { motivo: string }).motivo.length, 500);
  falso.instancia.rechazar(falso.instancia.pendientes().at(-1)!.id);
});
