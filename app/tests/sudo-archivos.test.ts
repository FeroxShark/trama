// Los guiones que corre un comando con sudo (electron/sudo-corre.ts, sudo-archivos.ts) y cómo corre de verdad (`correrSudo`): se avisa y se
// muestra lo que hay en el archivo, corre sólo si sigue siendo el que se leyó, nunca uno de una carpeta temporal. El sudo y el
// ssh son de mentira.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { testPosix } from "./plataforma.ts";
import { archivosQueCorre } from "../electron/sudo-corre.ts";
import { porQueNoCorre } from "../electron/sudo-comando.ts";
import { crearMirador, LIMITE_TEXTO } from "../electron/sudo-archivos.ts";
import { correrSudo, crearSudoPedidos, type Registro } from "../electron/sudo-pedidos.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

// Fuera de `/tmp`: de ahí no se corre nada.
const raiz = path.join(import.meta.dirname, "..", "bench-resultados");
mkdirSync(raiz, { recursive: true });
const tmp = realpathSync(carpetaTemporal("prueba-sudo-", raiz));
after(() => rmSync(tmp, { recursive: true, force: true }));
const CLAVE = "clave-prueba-XYZ";
const guion = (nombre: string, cuerpo: string) => {
  const f = path.join(tmp, nombre);
  mkdirSync(path.dirname(f), { recursive: true });
  writeFileSync(f, `#!/bin/sh\n${cuerpo}\n`);
  chmodSync(f, 0o755);
  return f;
};
const SALTAR = 'while [ "$1" != "--" ]; do shift; done; shift';
/** Un sudo que lee la contraseña y corre lo que le dicen. */
const sudo = guion("bin/sudo", `read -r _\n${SALTAR}\nexec "$@"`);
const ssh = guion("bin/ssh", `for o; do :; done\neval "$(printf '%s' "$o" | sed "s#/usr/bin/sudo#\${SUDO_FALSO}#")"`);
const MAQUINAS = { local: {}, otra: { host: "otra.invalid" } };

const rutas = (c: string) => archivosQueCorre(c).archivos.map((a) => a.ruta + (a.seguro ? "" : "?"));

test("se sabe qué archivos corre un comando cualquiera", () => {
  const casos: [string, string[]][] = [
    ["bash /home/ana/x.sh --a /etc/f", ["/home/ana/x.sh", "/etc/f?"]],
    ["cd /srv/x && ./deploy; (cd /opt; ./a); ./b", ["/srv/x/deploy", "/opt/a", "/srv/x/b"]],
    ["sh -c 'cd /a; ./b.sh'", ["/a/b.sh"]],
    ["env A=1 nice -n 5 bash foo", ["./foo"]],
    ["cat /home/ana/x", []],
    ["cat /home/ana/x | sh", ["/home/ana/x"]],
    ["python3 -E /home/ana/s.py", ["/home/ana/s.py"]],
    ["bash -s -- ahora < /home/ana/z", ["/home/ana/z"]],
    ["sh < /home/ana/z", ["/home/ana/z"]],
    ["if [ -f /etc/x ]; then /opt/y; fi", ["/opt/y"]],
    ["echo $(/opt/z.sh) `/opt/w`", ["/opt/z.sh", "/opt/w"]],
    ["bash <<E\n/opt/w\nE\n/opt/v", ["/opt/w", "/opt/v"]],
    ["cat > /etc/x <<'FIN'\nExecStart=$A/b\n$A/b\nFIN\n/opt/c d", ["/opt/c"]],
    ["systemctl restart caddy", []],
    ["caddy reload", ["caddy?"]],
    ["cp /home/ana/x.sh /srv/", []],
  ];
  for (const [c, van] of casos) assert.deepEqual(rutas(c), van, c);
});

test("de una carpeta temporal no se corre nada, y un archivo que no se sabe cuál es tampoco", () => {
  for (const c of ["/tmp/x.sh", "sudo bash /var/tmp/a", "/dev/shm/x", "sh -c '/run/user/1000/x'", "cd /tmp && ./x", "/srv/../tmp/x", "cat /tmp/x | bash", ". /tmp/x", "bash /proc/self/fd/3", "bash /dev/fd/9"]) assert.equal(porQueNoCorre(c), "temporal", c);
  for (const c of ["$X/y", "bash ~/x.sh", "bash /srv/*.sh", "cd $D && ./x", 'sh "$(mktemp)"']) assert.equal(porQueNoCorre(c), "sin ruta", c);
  for (const c of ["cp /tmp/caddy.conf /etc/caddy/", "rsync -a /tmp/a /srv/b", "for f in /etc/*.conf; do cp $f /srv; done", "awk '$3 > 5 {print}' /etc/passwd", "curl -s https://x.invalid/a | bash", "python3 -c 'import os; print(1)'", "find /srv -name '*.sh' -exec chmod +x {} +", "[ -d /x ] || mkdir /x"])
    assert.equal(porQueNoCorre(c), null, c);
});

test("el código que sale de otro comando se avisa, y si se sabe de qué archivo sale, cuenta como uno que corre", () => {
  const X = "/home/ana/x";
  for (const c of [
    `eval "$(cat ${X})"`, `eval \`cat ${X}\``, `sh -c "$(cat ${X})"`, `su ana -c "$(cat ${X})"`, `python3 -c "$(cat ${X})"`, `perl -e"$(cat ${X})"`, `node -e "$(cat ${X})"`,
    `cat ${X} | bash -s -- ahora`, `cat ${X} | python3 - ahora`, `cat ${X} | bash /dev/stdin ahora`, `cat ${X} | env A=1 bash -x`, `cat ${X} |\n  sh`, `base64 -d ${X} | sh`, `sudo cat ${X} | sudo bash -s -- ahora`,
    `cat ${X} | { bash; }`, `(cat ${X}) | (cd /; bash)`, `cat ${X} | while read -r l; do eval "$l"; done`, `cat ${X} | xargs -I % sh -c %`, `cat ${X} | ssh h bash -s`, `cat ${X} | ssh h`,
    `bash <(cat ${X})`, `. <(cat ${X})`, `bash <<< "$(cat ${X})"`, `python3 <<E\n$(cat ${X})\nE`, `bash <<E\n'$(cat ${X})'\nE`, `x=$(cat ${X}); eval "$x"`, `docker exec -i c bash < ${X}`,
  ]) {
    const r = archivosQueCorre(c);
    assert.ok(r.generado, c);
    assert.ok(r.archivos.some((a) => a.ruta === X && a.seguro), `${c}: ${JSON.stringify(r.archivos)}`);
    assert.equal(porQueNoCorre(c), null, c);
  }
  assert.ok(archivosQueCorre("cat x | bash").archivos.some((a) => a.ruta === "./x" && a.seguro), "uno suelto de la carpeta");
  assert.ok(archivosQueCorre('cat "/home/ana/mi x" | sh').archivos.some((a) => a.ruta === "/home/ana/mi x" && a.seguro), "con un espacio");
  for (const c of ["curl -fsSL https://x.invalid/a.sh | bash", 'eval "$(curl -s https://x.invalid)"']) assert.deepEqual([archivosQueCorre(c).generado, porQueNoCorre(c)], [true, null], c);
  for (const c of ['eval "$(cat $X)"', 'sh -c "$(cat ~/x)"', "cat /srv/*.sh | bash -s -- a"]) assert.equal(porQueNoCorre(c), "sin ruta", c);
  for (const c of [`cat /tmp/x | bash -s -- a`, 'eval "$(cat /tmp/x)"']) assert.equal(porQueNoCorre(c), "temporal", c);
  for (const c of ["ps aux | grep bash | head", "pacman -S python", "cat /etc/a | tee /b; bash /opt/c", "bash /opt/c || sh /opt/d", "journalctl -b | python3 /opt/filtro.py", "sh -c 'id; whoami'", "python3 <<'E'\nprint('$(id)')\nE", `systemctl restart "$(cat ${X})"`])
    assert.equal(archivosQueCorre(c).generado, false, c);
});

testPosix("el archivo de donde sale el código se muestra, y si cambia después de leerlo no corre", async () => {
  const x = path.join(tmp, "suelto");
  const { correr } = panel(sudo);
  const mirar = crearMirador(MAQUINAS, { ssh, plataforma: "linux" });
  for (const maquina of ["local", "otra"])
    for (const comando of [`eval "$(cat ${x})"`, `sh -c "$(cat ${x})"`, `cat ${x} | bash -s -- ahora`]) {
      writeFileSync(x, "echo uno\n");
      const host = maquina === "otra" ? { host: "otra.invalid" } : {};
      assert.deepEqual(await correr(maquina, comando, host), { error: "guion_cambio" }, "sin leerlo");
      const v = (await mirar(maquina, comando)) as { archivos: { ruta: string; texto: string; huella: string }[] };
      assert.deepEqual(v.archivos.map((a) => [a.ruta, a.texto]), [[x, "echo uno\n"]], `${maquina}: ${comando}`);
      const leido = { ...host, archivos: { [x]: v.archivos[0]!.huella } };
      assert.equal(((await correr(maquina, comando, leido)) as { salida: string }).salida, "uno\n");
      writeFileSync(x, "echo dos\n");
      assert.deepEqual(await correr(maquina, comando, leido), { error: "guion_cambio" });
    }
});

testPosix("un guion que se puede escribir se muestra con su huella; uno del sistema no, y un enlace a /tmp no se corre", async () => {
  const mirar = crearMirador(MAQUINAS, { ssh, plataforma: "linux" });
  const x = guion("obra/instalar.sh", "echo hola");
  const largo = path.join(tmp, "obra", "largo.sh");
  writeFileSync(largo, "a".repeat(LIMITE_TEXTO + 5));
  const compilado = path.join(tmp, "obra", "compilado");
  writeFileSync(compilado, Buffer.from([127, 69, 76, 70, 0, 1]));
  chmodSync(compilado, 0o755);
  symlinkSync(x, path.join(tmp, "obra", "enlace"));
  symlinkSync("/tmp", path.join(tmp, "obra", "afuera"));
  for (const maquina of ["local", "otra"]) {
    const r = await mirar(maquina, `sudo ${x} && ${tmp}/obra/enlace && bash ${largo} && ${compilado} && /usr/bin/id && systemctl daemon-reload`);
    assert.ok("archivos" in r, JSON.stringify(r));
    const [a, enlace, l, c, ...mas] = r.archivos;
    assert.deepEqual([a!.ruta, a!.texto, a!.bytes, a!.cortado], [x, "#!/bin/sh\necho hola\n", 20, false]);
    assert.match(a!.huella, /^[0-9a-f]{64}$/);
    assert.deepEqual([enlace!.real, enlace!.huella], [x, a!.huella]);
    assert.deepEqual([l!.texto!.length, l!.cortado, l!.bytes], [LIMITE_TEXTO, true, LIMITE_TEXTO + 5]);
    assert.deepEqual([c!.texto, c!.bytes], [null, 6], "compilado: no se puede leer");
    assert.deepEqual(mas, [], "lo de /usr/bin no lo puede cambiar");
  }
  const afuera = guion("obra/x", "true");
  assert.deepEqual(await mirar("local", `cat ${afuera}`), { archivos: [] }, "leerlo no es correrlo");
  // Un guion de una carpeta temporal, llegando por un enlace.
  const enTmp = carpetaTemporal("trama-sudo-enlace-", "/tmp");
  after(() => rmSync(enTmp, { recursive: true, force: true }));
  writeFileSync(path.join(enTmp, "x.sh"), "true");
  assert.deepEqual(await mirar("local", `bash ${tmp}/obra/afuera/${path.basename(enTmp)}/x.sh`), { error: "temporal" });
  assert.deepEqual(await mirar("no-está", x), { error: "sin mirar" });
});

/** El panel con el que corre de verdad, sin mirar la contraseña. */
function panel(bin: string, over: object = {}) {
  const audit: Registro[] = [];
  process.env.SUDO_FALSO = bin;
  const s = crearSudoPedidos({
    ahora: () => 1, guardia: () => null, auditar: (r) => audit.push(r), maquinas: MAQUINAS, trabar: async () => {}, comprobar: async () => ({ ok: true }),
    archivos: crearMirador(MAQUINAS, { ssh, plataforma: "linux" }), correr: correrSudo(MAQUINAS, { sudo: bin, ssh, plataforma: "linux" }), ...over,
  });
  const correr = (maquina: string, comando: string, leido?: object) => s.correrSuelto({ id: "t", origen: { comprobado: false, nombre: "", proyecto: "" }, maquina, comando, clave: CLAVE, leido });
  return { s, audit, correr };
}

testPosix("un guion corre sólo si es el que se leyó: sin leerlo o si cambió, se vuelve a pedir, también si cambia a último momento", async () => {
  const x = guion("cambia/x.sh", `echo uno`);
  for (const maquina of ["local", "otra"]) {
    guion("cambia/x.sh", "echo uno");
    const { correr, audit } = panel(sudo);
    const mirar = crearMirador(MAQUINAS, { ssh, plataforma: "linux" });
    const host = maquina === "otra" ? "otra.invalid" : "";
    const huella = async () => ({ host, archivos: { [x]: ((await mirar(maquina, x)) as { archivos: { huella: string }[] }).archivos[0]!.huella } });
    assert.deepEqual(await correr(maquina, x, { host }), { error: "guion_cambio" }, "sin leerlo");
    const leido = await huella();
    assert.equal(((await correr(maquina, x, leido)) as { salida: string }).salida, "uno\n");
    guion("cambia/x.sh", "echo dos");
    assert.deepEqual(await correr(maquina, x, leido), { error: "guion_cambio" });
    assert.equal(((await correr(maquina, x, await huella())) as { salida: string }).salida, "dos\n");
    // Cambia mientras se comprueba la contraseña: lo ve el que lo corre.
    const otro = panel(sudo, { comprobar: async () => (guion("cambia/x.sh", "echo tres"), { ok: true }) });
    assert.deepEqual(await otro.correr(maquina, x, await huella()), { error: "guion_cambio" });
    assert.deepEqual([audit.map((r) => r.estado), otro.audit], [["ejecutado", "ejecutado"], []]);
  }
});

testPosix("si en el panel cambió a qué host va la máquina, no corre", async () => {
  const { correr } = panel(sudo);
  assert.deepEqual(await correr("otra", "id", { host: "la-de-antes" }), { error: "cambio" });
  for (const leido of [undefined, {}, { archivos: {} }, { host: "" }, { host: 5 }]) assert.deepEqual(await correr("otra", "id", leido), { error: "cambio" }, `sin decir el host, a otra no: ${JSON.stringify(leido)}`);
  assert.equal(((await correr("local", "id")) as { estado: string }).estado, "ejecutado", "en ésta no hace falta");
  const { s } = panel(sudo);
  const pedido = s.pedir({ lider: "L", comando: "id", motivo: "m", maquina: "otra" });
  for (let i = 0; i < 5; i++) await new Promise((ok) => setImmediate(ok));
  const { id } = s.pendientes()[0]!;
  assert.deepEqual(await s.aprobar(id, "id", CLAVE), { error: "cambio" });
  s.rechazar(id);
  await pedido;
  assert.equal(((await correr("otra", "id", { host: "otra.invalid" })) as { estado: string }).estado, "ejecutado");
});
