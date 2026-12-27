// Qué comando con sudo se corre desde Trama (electron/sudo-comando.ts): la lista de lo que da igual desde qué carpeta se corra, un solo sudo
// (el programa ve el `SUDO_USER` de la persona y no a root) y los caracteres que no se ven. Nunca llama al sudo de verdad: el de acá es un
// guion que además va primero en el PATH, por si algo lo llama por su nombre.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { testPosix } from "./plataforma.ts";
import { correSolo, escaparDireccion, escaparInvisibles, partesDeComando, porQueNoCorre, sinSudo, tieneFinales, tieneInvisibles, tieneParecidas } from "../electron/sudo-comando.ts";
import { correrSudo, crearSudoPedidos, type Registro } from "../electron/sudo-pedidos.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

// Fuera de `/tmp`: de ahí no se corre nada.
const raiz = path.join(import.meta.dirname, "..", "bench-resultados");
mkdirSync(raiz, { recursive: true });
const tmp = realpathSync(carpetaTemporal("prueba-sudo-", raiz));
after(() => rmSync(tmp, { recursive: true, force: true }));
const casa = path.join(tmp, "casa");
const bin = path.join(tmp, "bin");
for (const d of [casa, bin]) mkdirSync(d);
const guion = (dir: string, nombre: string, cuerpo: string) => {
  const f = path.join(dir, nombre);
  writeFileSync(f, `#!/bin/sh\n${cuerpo}\n`);
  chmodSync(f, 0o755);
  return f;
};
/** Como sudo: el que lo llama (`QUIEN`, al principio ana) queda en `SUDO_USER`, y lo que corre es root. */
const sudo = guion(
  bin,
  "sudo",
  `case "$1" in -S) read -r _;; esac
while [ "$1" = -S ] || [ "$1" = -k ] || [ "$1" = -p ]; do [ "$1" = -p ] && shift; shift; done
[ "$1" = -- ] && shift
SUDO_USER="\${QUIEN:-ana}"; SUDO_UID="\${QUIEN_UID:-1234}"; SUDO_GID="$SUDO_UID"; QUIEN=root; QUIEN_UID=0
export SUDO_USER SUDO_UID SUDO_GID QUIEN QUIEN_UID
exec "$@"`,
);
const ver = guion(tmp, "ver.sh", 'echo "$SUDO_USER $SUDO_UID $SUDO_GID en $(pwd)"');

const INVERTIDO = "systemctl restart caddy \u202Egnp.oediv\u202C";

test("del tablero se corre sólo lo que da igual en qué carpeta corra", () => {
  const si = [
    "sudo paccache -rk1 && sudo paccache -ruk0",
    "sudo dmesg | sudo tail -n 40",
    "sudo systemctl restart caddy",
    "sudo /usr/bin/systemctl enable --now caddy.service",
    "sudo smartctl -a /dev/sda",
    "sudo journalctl -u caddy --since '1 hour ago' --no-pager",
    "sudo /home/ana/shark/sudo/instalar.sh",
    "sudo /home/ana/shark/sudo/instalar.sh --seco /etc/x",
    "sudo chown -R root:root /srv/datos",
    "sudo rm -r /var/cache/x; sudo mkdir -p -m 755 /var/cache/x",
    "sudo pacman -S --needed --noconfirm ripgrep",
  ];
  for (const c of si) assert.ok(correSolo(c), c);
  const no = [
    // La carpeta: `.`, `..`, comodines, rutas relativas y nombres sueltos que pueden ser un archivo de ahí.
    ...["sudo chown -R root .", "sudo chown -R root ..", "sudo rm -r *", "sudo rm -r ./x", "sudo rm -r x", "sudo rm -r /srv/../home", "sudo rm -r /srv/.", "sudo cat datos/x", "sudo tail 40"],
    ...["sudo rm -r /srv/*", "sudo rm /srv/?", "sudo ls", "sudo du -s", "sudo ln -s /srv/x", "sudo pacman -U x.pkg.tar.zst", "sudo apt install x.deb"],
    // Los programas que la miran, por su nombre o por su ruta, y los que Trama no conoce.
    ...["sudo make install", "sudo /usr/bin/make install", "sudo npm install -g x", "sudo cargo run", "sudo /home/ana/.cargo/bin/cargo run", "sudo git pull", "sudo ./x", "sudo programa", "sudo /opt/x/programa"],
    ...["sudo /home/ana/x/instalar.sh datos", "sudo /home/ana/x/instalar.sh --de=datos"],
    // Lo que el shell cambia, y lo que no corre entero como root.
    ...["cd x && sudo ./y", "sudo cat ~/x", "sudo cat $HOME/x", 'sudo cat "$HOME/x"', "sudo cat /a > /b", "sudo cat /a | tee /b", "sudo cat /a & sudo cat /b", "sudo cat $(b)", "sudo cat {/a,/b}", "sudo cat /a\nsudo cat /b"],
    ...["sudo cat /a;", "sudo -u ana id", "sudo /tmp/x.sh", "sudo /home/../tmp/x.sh", "sudo su", "sudo bash", "sudo sh -c 'a; b'", "sudo sudo id", "sudo cd /", "id", ""],
  ];
  for (const c of no) assert.ok(!correSolo(c), c);
});

test("`/proc` y `/dev/fd` no van en ningún argumento: son otro nombre de la carpeta donde corre o de la entrada", () => {
  for (const c of ["sudo rm -r /proc/self/x/Documentos", "sudo cat /proc/self/fd/0", "sudo cat /dev/fd/0", "sudo tee -a /dev/stdin", "sudo cp /srv/a /proc/1/b", "sudo chown -R ana /proc", "sudo /home/ana/x.sh /dev/fd/3", "sudo id && sudo ls /proc/self", "sudo journalctl '--output=a /proc/x'"]) assert.ok(!correSolo(c), c);
  for (const c of ["sudo rm -r /srv/proc/x", "sudo ls /home/ana/dev/fd"]) assert.ok(correSolo(c), c);
});

test("el sudo de cada tramo se saca; si no se puede sacar, no corre", () => {
  const casos: [string, string | null][] = [
    ["systemctl restart caddy", "systemctl restart caddy"],
    ["sudo id", "env id"],
    ["sudo a && sudo b | sudo c; /usr/bin/sudo d", "env a && env b | env c; env d"],
    ["sudo cd /srv", "env cd /srv"],
    ["a && \\\n  sudo b", "a && \\\n  env b"],
    ["sudo a 'x && sudo y'", null],
    ["echo $(sudo a)", "echo $(env a)"],
    ["grep sudo /var/log/auth.log | tail", "grep sudo /var/log/auth.log | tail"],
    ["pacman -S --noconfirm sudo", "pacman -S --noconfirm sudo"],
    ["cat /etc/pam.d/sudo /etc/sudoers", "cat /etc/pam.d/sudo /etc/sudoers"],
    ["sudo -u ana id", null],
    ["sudo -i", null],
    ["sh -c 'sudo id'", null],
    ["xargs sudo rm", null],
    ["for f in a; do sudo rm $f; done", null],
    ['grep "$(sudo cat /a)" /b', null],
    ["cat > /etc/x <<FIN\nsudo id\nFIN", null],
  ];
  for (const [comando, queda] of casos) assert.equal(sinSudo(comando), queda, comando);
});

testPosix("el programa ve SUDO_USER, SUDO_UID y SUDO_GID de la persona, en la carpeta personal, como en una terminal", async (t) => {
  const antes = { PATH: process.env.PATH, HOME: process.env.HOME };
  t.after(() => Object.assign(process.env, antes));
  Object.assign(process.env, { PATH: `${bin}:${antes.PATH}`, HOME: casa });
  // La otra máquina: lo que llega se corre con el sudo de mentira.
  const ssh = guion(bin, "ssh", `for o; do :; done\neval "$(printf '%s' "$o" | sed 's#/usr/bin/sudo#sudo#')"`);
  const correr = correrSudo({ local: {}, otra: { host: "otra.invalid" } }, { sudo, ssh, plataforma: "linux" });
  for (const maquina of ["local", "otra"])
    for (const comando of [`sudo ${ver}`, ver, `sudo ${ver} && sudo ${ver}`]) {
      const r = await correr(maquina, comando, "x");
      assert.equal(r.error, undefined);
      for (const l of r.salida.trim().split("\n")) assert.equal(l, `ana 1234 1234 en ${casa}`, `${maquina}: ${comando}`);
    }
  assert.equal((await correr("local", `sudo -E ${ver}`, "x")).error, "sudo adentro", "si no se puede asegurar, no corre");
  assert.equal((await correr("local", `${ver} \u202Ex`, "x")).error, "invisibles");
});

test("los caracteres que no se ven o dan vuelta el texto se ven escapados", () => {
  assert.equal(escaparInvisibles(INVERTIDO), "systemctl restart caddy \\u202Egnp.oediv\\u202C");
  for (const c of ["\u200B", "\u202E", "\u2066", "\u00A0", "\u3164", "\u2028", "\u{E0041}", "\uFEFF", "\u0007", "\r", "\u115F", "\u2800", "\uFFF0", "\uFFF8", "\u{E0080}", "\u{E0FFF}", "\u2065", "\u{1BCA0}"]) {
    assert.ok(tieneInvisibles(`rm${c} x`), JSON.stringify(c));
    assert.match(escaparInvisibles(c), /^\\u(\{[0-9A-F]+\}|[0-9A-F]{4})$/);
    assert.ok(!correSolo(`sudo systemctl restart${c} caddy`));
  }
  for (const c of ["echo 'año ñandú → listo'", "a\n\tb"]) assert.ok(!tieneInvisibles(c), c);
  assert.equal(escaparDireccion("Cuidado ⚠️ \u202Eodot"), "Cuidado ⚠️ \\u202Eodot", "un emoji queda como es");
});

test("una letra o un signo que se ve como uno común sin serlo queda señalado con su código", () => {
  const cirilica = "systemctl r\u0435start caddy";
  assert.deepEqual(partesDeComando(cirilica), [{ texto: "systemctl r" }, { texto: "\\u0435", parecida: true }, { texto: "start caddy" }]);
  for (const c of ["\u0430", "\u03BF", "\u0578", "\uFF52", "\u{1D69B}", "\u217C", "\u0261", "\u037E", ..."‐‑‒–—―−⁄∕⧸∖∣ǀ“”‘’′‚∶ː∼˜∗⁎․؛‹›"]) assert.ok(tieneParecidas(`rm${c}`), c);
  assert.deepEqual(partesDeComando("id \u2212u \u2215srv"), [{ texto: "id " }, { texto: "\\u2212", parecida: true }, { texto: "u " }, { texto: "\\u2215", parecida: true }, { texto: "srv" }]);
  for (const c of ["echo 'año ñandú → listo ⚠️' 1º", "echo 漢字", "a\n\tb"]) assert.ok(!tieneParecidas(c), c);
  assert.equal(partesDeComando(INVERTIDO).map((p) => p.texto).join(""), escaparInvisibles(INVERTIDO), "lo que no se ve sigue escapado");
});

test("los espacios del final de una línea quedan a la vista, y una barra invertida con espacios después no se aprueba", async () => {
  const engaña = "echo listo: \\ \n  touch /srv/x";
  assert.deepEqual(partesDeComando("a b  \nc\t\nd"), [{ texto: "a b" }, { texto: "··", final: true }, { texto: "\nc" }, { texto: "→", final: true }, { texto: "\nd" }]);
  assert.deepEqual([tieneFinales(engaña), tieneFinales("a \\\n  b")], [true, false]);
  for (const c of [engaña, "echo a \\\t\nid", "echo a \\  \t \nid", "echo a\nid \\ "]) assert.equal(porQueNoCorre(c), "barra suelta", JSON.stringify(c));
  for (const c of ["echo a \\\n  b", "echo a  \nid", "echo mi\\ archivo"]) assert.equal(porQueNoCorre(c), null, JSON.stringify(c));
  const s = crearSudoPedidos({ ahora: () => 1, guardia: () => null, auditar: () => {}, maquinas: { local: {} }, archivos: async () => ({ archivos: [] }), trabar: async () => {}, comprobar: async () => assert.fail("no llega"), correr: async () => assert.fail("no corre") });
  const r = await s.pedir({ lider: "L", comando: engaña, motivo: "m", maquina: "local" });
  assert.match((r as { motivo: string }).motivo, /lo de abajo corre aparte/);
  assert.deepEqual(await s.correrSuelto({ id: "t", origen: { comprobado: false, nombre: "", proyecto: "" }, maquina: "local", comando: engaña, clave: "x" }), { error: "barra suelta" });
});

const tick = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
};
test("un pedido de un líder con caracteres invisibles se ve y se puede rechazar, pero no aprobar; uno con sudo adentro vuelve al líder", async () => {
  const corridos: string[] = [];
  const claves: string[] = [];
  const audit: Registro[] = [];
  const s = crearSudoPedidos({
    ahora: () => 1,
    guardia: () => null,
    auditar: (r) => audit.push(r),
    maquinas: { local: {} },
    archivos: async () => ({ archivos: [] }),
    trabar: async () => {}, comprobar: async (_m, c) => (claves.push(c), { ok: true }),
    correr: async (_m, c) => (corridos.push(c), { codigo: 0, salida: "", stderr: "" }),
  });
  const pedido = s.pedir({ lider: "L", comando: INVERTIDO, motivo: "m", maquina: "local" });
  await tick();
  const [p] = s.pendientes();
  assert.equal(p!.comando, INVERTIDO, "llega como es: lo escapa la ventana");
  assert.deepEqual(await s.aprobar(p!.id, INVERTIDO, "x"), { error: "invisibles" });
  assert.deepEqual(await s.aprobar(p!.id, "sudo -u ana id", "x"), { error: "sudo adentro" }, "tampoco uno editado así");
  assert.deepEqual(await s.aprobar(p!.id, "id", ""), { error: "clave_vacia" }, "vacía no se manda");
  assert.equal(s.pendientes().length, 1);
  s.rechazar(p!.id);
  assert.deepEqual(await pedido, { estado: "rechazado" });

  const r = await s.pedir({ lider: "L", comando: "sh -c 'sudo id'", motivo: "m", maquina: "local" });
  assert.equal(r.estado, "error");
  assert.match((r as { motivo: string }).motivo, /ya corre entero como root/);
  const suelto = { id: "t", origen: { comprobado: false, nombre: "", proyecto: "" }, maquina: "local" };
  assert.deepEqual(await s.correrSuelto({ ...suelto, comando: INVERTIDO, clave: "x" }), { error: "invisibles" });
  assert.deepEqual(await s.correrSuelto({ ...suelto, comando: "sudo id", clave: "" }), { error: "clave_vacia" });
  assert.deepEqual([corridos, claves], [[], []], "ni sudo ni la comprobación de la contraseña");
});
