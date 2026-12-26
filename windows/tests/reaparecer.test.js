"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { anotar, gastar, VALE_MS } = require("../src/reaparecer");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "trama-reaparecer-"));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const marca = (n) => path.join(tmp, n, "reaparecer.json");

test("a la vista vuelve a la vista y escondida vuelve escondida", () => {
  for (const visible of [true, false]) {
    const f = marca(String(visible));
    anotar(f, { visible, foco: visible, version: "0.4.1" });
    assert.deepEqual(gastar(f), { visible, foco: visible, version: "0.4.1" });
    assert.equal(gastar(f), null, "se gasta una sola vez");
  }
});

test("vencida o rota: se arranca como siempre", () => {
  const f = marca("vencida");
  anotar(f, { visible: true, foco: true, version: "1" }, 1000);
  assert.equal(gastar(f, 1000 + VALE_MS), null);
  assert.equal(fs.existsSync(f), false);
  anotar(f, { visible: true, foco: true, version: "1" });
  fs.writeFileSync(f, "{roto");
  assert.equal(gastar(f), null);
  assert.equal(gastar(tmp), null);
});
