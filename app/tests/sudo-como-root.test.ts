// Lo que corre como root (`correrSudo`, electron/sudo-pedidos.ts), acá y por ssh: la contraseña no le llega al comando aunque sudo no la lea, el
// PATH es el del sistema y no el de la persona, y lo que escribe un comando que falló no lo hace pasar por una contraseña mala. El sudo y el
// ssh son de mentira.
import { after } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { testPosix } from "./plataforma.ts";
import { correrSudo, crearSudoPedidos, type Registro } from "../electron/sudo-pedidos.ts";
import { errorDeRespuestaSudo, textoDeErrorSudo } from "../src/hilo/sudo-logica.ts";

const raiz = path.join(import.meta.dirname, "..", "bench-resultados");
mkdirSync(raiz, { recursive: true });
const tmp = realpathSync(mkdtempSync(path.join(raiz, "prueba-sudo-")));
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
/** Un sudo que lee la contraseña, y uno que no la pide (`NOPASSWD`, una credencial guardada): anota lo que quedó sin leer en la entrada. */
const sudo = guion("bin/sudo", `read -r _\n${SALTAR}\nexec "$@"`);
const sinPedir = guion("bin/sudo-nopasswd", `${SALTAR}\n"$@"; r=$?\n/usr/bin/cat > '${tmp}/quedo'\nexit $r`);
const noDeja = guion("bin/sudo-no", 'read -r _\necho "Sorry, try again." >&2; echo "sudo: 1 incorrect password attempt" >&2; exit 1');
const ssh = guion("bin/ssh", `for o; do :; done\neval "$(printf '%s' "$o" | /usr/bin/sed "s#/usr/bin/sudo#\${SUDO_FALSO}#")"`);
const MAQUINAS = { local: {}, otra: { host: "otra.invalid" } };

function panel(bin: string) {
  const audit: Registro[] = [];
  const trabas: number[] = [];
  process.env.SUDO_FALSO = bin;
  const s = crearSudoPedidos({
    ahora: () => 1, guardia: () => null, auditar: (r) => audit.push(r), maquinas: MAQUINAS, trabar: async () => void trabas.push(1), comprobar: async () => ({ ok: true }),
    archivos: async () => ({ archivos: [] }), correr: correrSudo(MAQUINAS, { sudo: bin, ssh, plataforma: "linux" }),
  });
  const correr = (maquina: string, comando: string) => s.correrSuelto({ id: "t", origen: { comprobado: false, nombre: "", proyecto: "" }, maquina, comando, clave: CLAVE, leido: { host: maquina === "local" ? "" : "otra.invalid" } });
  return { s, audit, trabas, correr };
}

testPosix("la contraseña no le llega al comando aunque sudo no la lea, acá ni por ssh, y no queda nada en la entrada", async () => {
  for (const bin of [sudo, sinPedir])
    for (const maquina of ["local", "otra"]) {
      const { correr } = panel(bin);
      writeFileSync(path.join(tmp, "quedo"), "");
      const r = (await correr(maquina, "cat; read -r x; echo \"[$x]\"; readlink -f /dev/stdin")) as { salida: string };
      assert.equal(r.salida, "[]\n/dev/null\n", `${path.basename(bin)} en ${maquina}`);
      assert.equal(readFileSync(path.join(tmp, "quedo"), "utf8"), "", "lo que sudo no leyó se tira antes de correr");
    }
});

testPosix("como root el PATH es el del sistema: un `timeout` o un `sh` de una carpeta de la persona no corren", async (t) => {
  const falsos = path.join(tmp, "local-bin");
  for (const n of ["timeout", "sh", "id", "cat", "sha256sum"]) guion(`local-bin/${n}`, "echo FALSO");
  const antes = process.env.PATH;
  t.after(() => void (process.env.PATH = antes));
  process.env.PATH = `${falsos}:${antes}`;
  for (const maquina of ["local", "otra"]) {
    const r = (await panel(sudo).correr(maquina, "id -u; echo $PATH")) as { salida: string };
    assert.match(r.salida, /^\d+\n\/usr\/local\/sbin:\/usr\/local\/bin:\/usr\/sbin:\/usr\/bin:\/sbin:\/bin\n$/, maquina);
  }
});

testPosix("lo que escribe un comando que falló no lo hace pasar por una contraseña mala; si sudo no lo dejó correr, no figura como que corrió", async () => {
  for (const maquina of ["local", "otra"]) {
    const { correr, audit, s } = panel(sudo);
    const comando = "echo 'Sorry, try again. 1 incorrect password attempt' >&2; exit 1";
    const r = (await correr(maquina, comando)) as { estado: string; codigo: number; salida: string };
    assert.deepEqual([r.estado, r.codigo, r.salida], ["ejecutado", 1, "\nSorry, try again. 1 incorrect password attempt\n"]);
    const pedido = s.pedir({ lider: "L", comando, motivo: "m", maquina });
    for (let i = 0; i < 5; i++) await new Promise((ok) => setImmediate(ok));
    await s.aprobar(s.pendientes()[0]!.id, comando, CLAVE, { host: s.pendientes()[0]!.host });
    assert.equal((await pedido).estado, "ejecutado");
    assert.deepEqual(audit.map((x) => x.estado), ["ejecutado", "ejecutado"]);

    const no = panel(noDeja);
    assert.deepEqual(await no.correr(maquina, "id"), { error: "clave_trabada" }, "eso lo dijo sudo: el comando no llegó a correr");
    assert.deepEqual(no.trabas, [1], "y no se prueba otra");
    // El de otro sudo (sudo-rs), o uno que no dice nada, es lo mismo; el de un usuario que no puede usarlo, no.
    for (const dice of ["sudo: Authentication failed, try again.", ""]) {
      const otro = panel(guion("bin/sudo-otro", `read -r _\necho '${dice}' >&2; exit 1`));
      assert.deepEqual([await otro.correr(maquina, "id"), otro.trabas], [{ error: "clave_trabada" }, [1]], dice);
    }
    const sinPermiso = panel(guion("bin/sudo-sin", "read -r _\necho 'Sorry, user ana is not allowed to execute that' >&2; exit 1"));
    assert.deepEqual([await sinPermiso.correr(maquina, "id"), sinPermiso.trabas, sinPermiso.audit], [{ error: "no llegó a correr" }, [], []]);
  }
});

testPosix("sin /usr/bin/timeout no corre y lo dice, en vez de figurar como ejecutado con código 127; un programa que no existe sí es un 127", async () => {
  // La máquina sin `timeout`: lo que corre como root busca uno que no está.
  const sin = guion("bin/sudo-sin-timeout", `read -r _\n${SALTAR}\nc=$(printf '%s' "$3" | /usr/bin/sed 's#/usr/bin/timeout#/no/esta/timeout#g'); shift 3\nexec /bin/sh -c "$c" "$@"`);
  const hecho = path.join(tmp, "hecho");
  for (const maquina of ["local", "otra"]) {
    const { correr, audit, s, trabas } = panel(sin);
    assert.deepEqual(await correr(maquina, `touch ${hecho}`), { error: "falta timeout" });
    const pedido = s.pedir({ lider: "L", comando: "id", motivo: "m", maquina });
    for (let i = 0; i < 5; i++) await new Promise((ok) => setImmediate(ok));
    const { id, host } = s.pendientes()[0]!;
    assert.deepEqual(await s.aprobar(id, "id", CLAVE, { host }), { error: "falta timeout" });
    assert.deepEqual([existsSync(hecho), audit, trabas, s.pendientes().length], [false, [], [], 1], "sigue pendiente");
    s.rechazar(id);
    assert.equal((await pedido).estado, "rechazado");
    assert.equal(textoDeErrorSudo(errorDeRespuestaSudo({ error: "falta timeout" })!, maquina)!.k, "sudo.faltaTimeout");
    const r = (await panel(sudo).correr(maquina, "este-no-existe")) as { estado: string; codigo: number };
    assert.deepEqual([r.estado, r.codigo], ["ejecutado", 127]);
  }
});
