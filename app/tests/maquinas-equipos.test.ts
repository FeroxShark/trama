// electron/maquinas-equipos.ts: los equipos de `tailscale status --json` para elegir otra máquina con un toque. Con JSON de muestra (sin
// correr Tailscale): quién está, de quién es, qué URL del motor le toca y que un id sugerido siempre sea válido para maquinas.json.
import { test } from "node:test";
import assert from "node:assert/strict";
import { equiposDe, idDe, PUERTO_MOTOR } from "../electron/maquinas-equipos.ts";
import { parsearMaquinas } from "../electron/maquinas-config.ts";

const estado = (extra: Record<string, unknown> = {}) => ({
  BackendState: "Running",
  Self: { HostName: "laptop", UserID: 7, TailscaleIPs: ["100.64.0.20"], Online: true },
  Peer: {
    "nodekey:a": { HostName: "Desktop-PC", DNSName: "desktop-pc.tail.ts.net.", TailscaleIPs: ["100.64.0.10", "fd7a::10"], OS: "windows", Online: true, UserID: 7, Tags: [] },
    "nodekey:b": { HostName: "servidor", DNSName: "servidor.tail.ts.net.", TailscaleIPs: ["100.64.0.11"], OS: "linux", Online: false, UserID: 7, Tags: [] },
    "nodekey:c": { HostName: "ajeno", DNSName: "ajeno.tail.ts.net.", TailscaleIPs: ["100.64.0.12"], OS: "android", Online: true, UserID: 99, Tags: [] },
    "nodekey:d": { HostName: "etiquetada", DNSName: "etiquetada.tail.ts.net.", TailscaleIPs: ["100.64.0.13"], OS: "linux", Online: true, UserID: 7, Tags: ["tag:ci"] },
    "nodekey:e": { HostName: "sin-ip", DNSName: "sin-ip.tail.ts.net.", TailscaleIPs: ["fd7a::5"], OS: "linux", Online: true, UserID: 7, Tags: [] },
  },
  MagicDNSSuffix: "tail.ts.net.",
  ...extra,
});

test("sin JSON o con Tailscale apagado: lo dice, sin inventar equipos", () => {
  assert.deepEqual(equiposDe(null), { estado: "sinTailscale" });
  assert.deepEqual(equiposDe("texto"), { estado: "sinTailscale" });
  assert.deepEqual(equiposDe({ BackendState: "Stopped", Self: {}, Peer: {} }), { estado: "apagado" });
});

test("los pares: nombre, id sugerido y URL del motor en la IPv4 de la tailnet", () => {
  const r = equiposDe(estado());
  assert.equal(r.estado, "ok");
  if (r.estado !== "ok") return;
  const pc = r.equipos.find((e) => e.nombre === "desktop-pc");
  assert.ok(pc, "el HostName va en minúsculas");
  assert.deepEqual(pc, {
    nombre: "desktop-pc",
    id: "desktop-pc",
    url: `http://100.64.0.10:${PUERTO_MOTOR}`,
    sistema: "windows",
    enLinea: true,
    mismoUsuario: true,
    etiquetado: false,
  });
});

test("de quién es y si está en línea: se marca, no se esconde", () => {
  const r = equiposDe(estado());
  if (r.estado !== "ok") assert.fail("ok");
  const por = (n: string) => r.equipos.find((e) => e.nombre === n)!;
  assert.equal(por("ajeno").mismoUsuario, false);
  assert.equal(por("servidor").enLinea, false);
  assert.equal(por("etiquetada").etiquetado, true);
  assert.equal(por("sin-ip").url, null, "sin IPv4 no hay URL: no se puede elegir");
});

test("orden: en línea y de la misma cuenta primero", () => {
  const r = equiposDe(estado());
  if (r.estado !== "ok") assert.fail("ok");
  assert.equal(r.equipos[0].nombre, "desktop-pc");
  assert.equal(r.equipos[r.equipos.length - 1].nombre, "servidor");
});

test("idDe: siempre un id que maquinas.json acepta", () => {
  for (const n of ["Desktop-PC", "Mi máquina nueva", "123 casa", "  ", "--x--", "Servidor de la oficina de atrás del todo", "ÑANDÚ"]) {
    const id = idDe(n);
    const r = parsearMaquinas({ version: 1, esta: "pc", maquinas: [{ id, nombre: n, url: "http://100.64.0.1:8791" }] });
    assert.ok(!("error" in r) && r.malas.length === 0, `${n} → ${id}`);
  }
  assert.equal(idDe("Mi máquina nueva"), "mi-maquina-nueva");
  assert.equal(idDe("123 casa"), "m123-casa");
});
