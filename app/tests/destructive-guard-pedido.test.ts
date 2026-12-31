// destructive-guard y pedir-sudo (2026-12-31): deja el pedido en Panel Casa sin ejecutar nada, así que un borrado que se entiende
// pasa; lo encadenado, lo que el shell expande y lo grave, no. Cada caso corre el .mjs (Node) y el .sh (bash + python3): tienen
// que dar lo mismo. El resto de la guardia está en destructive-guard.test.ts.
import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { soloPosix } from "./plataforma.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

type Guard = "sh" | "mjs";
const GUARDS: Guard[] = process.platform === "win32" ? ["mjs"] : ["mjs", "sh"];
const HOOKS = path.join(import.meta.dirname, "..", "..", "motor", "hooks");
const casa = carpetaTemporal("trama-guard-");
after(() => rmSync(casa, { recursive: true, force: true }));

function correr(guard: Guard, command: string, extra: NodeJS.ProcessEnv = {}, tool_name = "Bash") {
  const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, HOME: casa, XDG_CONFIG_HOME: path.join(casa, "config"), ...extra };
  return new Promise<{ status: number | null; stderr: string }>((resolver, rechazar) => {
    const p = spawn(guard === "sh" ? "bash" : process.execPath, [path.join(HOOKS, `destructive-guard.${guard}`)], { env, windowsHide: true, stdio: ["pipe", "ignore", "pipe"] });
    let stderr = "";
    p.stderr.setEncoding("utf8").on("data", (t: string) => (stderr += t));
    p.on("error", rechazar);
    p.on("close", (status) => resolver({ status, stderr }));
    p.stdin.end(JSON.stringify({ tool_name, tool_input: { command } }));
  });
}

const BORRADO = "rm -r /home/usuario/.cache/vm-kernel-prueba";
const PEDIDO = `pedir-sudo "${BORRADO}" "Borra la computadora virtual de prueba" --en pc`;

/** Una carpeta grave: entera y con todo lo de adentro. */
const enteraYComodin = (d: string): [string, string][] => [d, `${d}/*`].map((x) => [`adentro, borrar ${x}`, `pedir-sudo "rm -rf ${x}" "Borra" --en pc`]);

const PASAN: [string, string][] = [
  ["el caso real", PEDIDO],
  ["comillas simples", `pedir-sudo '${BORRADO}' 'Borra la prueba' --en servidor`],
  ["un $ en comillas simples, en el para qué", `pedir-sudo '${BORRADO}' 'Libera $5 de disco' --en pc`],
  ["todas las opciones", `pedir-sudo --en=laptop "${BORRADO}" "Borra la prueba" --esperar --timeout 60 --intervalo=2.5 --sin-aviso`],
  ["varios destinos, sudo y otro comando adentro", `pedir-sudo "systemctl stop prueba && sudo rm -rf /var/lib/prueba /opt/prueba/x" "Saca la prueba"`],
  ["ruta con espacios", `pedir-sudo "rm -rf '/home/usuario/Mis cosas/vieja'" "Borra la vieja"`],
  ["comodín bajo una carpeta común", `pedir-sudo "rm -rf /home/usuario/.cache/prueba/*" "Vacía la prueba"`],
  ...[
    "/home/usuario/Proyectos/algo/build", "/home/usuario/Proyectos/algo", "/home/usuario/Imágenes/viejas/*", "/home/usuario/.local/share/prueba", "/home/usuario/.config/prueba",
    "/root/.cache/prueba", "/var/lib/cosa/tmp", "/var/lib/docker/tmp", "/home/usuario/Proyectos-viejos", "/opt/prueba/.ssh",
  ].map((d): [string, string] => [`más adentro: ${d}`, `pedir-sudo "rm -rf ${d}" "Borra" --en pc`]),
  ["tab y salto de línea entre comillas", `pedir-sudo "rm -rf /opt/prueba/x\n\trm -rf /opt/prueba/y" "Borra\tla prueba"`],
  ["un pedido sin borrado", `pedir-sudo "systemctl restart prueba" "Reinicia la prueba"`],
];

const BLOQUEAN: [string, string][] = [
  ["el mismo borrado sin pedir-sudo", BORRADO],
  ...[";", " &&", " |", " ||", " &", "\n"].flatMap((s): [string, string][] => [
    [`encadenado después con ${JSON.stringify(s)}`, `${PEDIDO}${s} ls`],
    [`encadenado antes con ${JSON.stringify(s)}`, `ls${s} ${PEDIDO}`],
    [`un borrado de verdad después de ${JSON.stringify(s)}`, `${PEDIDO}${s} ${BORRADO}`],
  ]),
  ["termina en &", `${PEDIDO} &`],
  ["$(...) en comillas dobles", `pedir-sudo "${BORRADO} $(id)" "Borra" --en pc`],
  ["backtick en comillas dobles", `pedir-sudo "${BORRADO} \`id\`" "Borra" --en pc`],
  ["variable en comillas dobles", `pedir-sudo "${BORRADO}/$X" "Borra" --en pc`],
  ["$(...) en el para qué", `pedir-sudo "${BORRADO}" "$(id)" --en pc`],
  ["$(...) suelto", `pedir-sudo "${BORRADO}" $(id) --en pc`],
  ["<(...)", `pedir-sudo "${BORRADO}" <(id) --en pc`],
  ["~ suelto", `pedir-sudo "${BORRADO}" ~ --en pc`],
  ["comodín suelto", `pedir-sudo "${BORRADO}" * --en pc`],
  ["llaves sueltas", `pedir-sudo "${BORRADO}" {a,b}`],
  ["barra invertida", `pedir-sudo "${BORRADO}" a\\ b`],
  ["$'...'", `pedir-sudo "${BORRADO}" $'a'`],
  ["redirección", `${PEDIDO} > /tmp/x`],
  ["entrada", `${PEDIDO} < /tmp/x`],
  ["heredoc", `${PEDIDO} <<'EOF'\nx\nEOF`],
  ["subshell", `(${PEDIDO})`],
  ["comentario", `${PEDIDO} # listo`],
  ["comilla doble sin cerrar", `pedir-sudo "${BORRADO}" "Borra`],
  ["comilla simple sin cerrar", `pedir-sudo "${BORRADO}" 'Borra --en pc`],
  ["--avisar", `${PEDIDO} --avisar /tmp/x.sh`],
  ["--avisar=", `${PEDIDO} --avisar=/tmp/x.sh`],
  ["--avisar entre comillas", `${PEDIDO} "--avisar" /tmp/x.sh`],
  ["--avi abreviado", `${PEDIDO} --avi /tmp/x.sh`],
  ["--esp abreviado", `${PEDIDO} --esp`],
  ["--host", `${PEDIDO} --host otro`],
  ["--dir-remoto", `${PEDIDO} --dir-remoto /tmp/x`],
  ["--local-dir", `${PEDIDO} --local-dir /tmp/x`],
  ["--panel-url", `${PEDIDO} --panel-url http://x`],
  ["opción desconocida", `${PEDIDO} --otra`],
  ["-- suelto", `pedir-sudo -- "${BORRADO}" "Borra"`],
  ["--en con otra máquina", `pedir-sudo "${BORRADO}" "Borra" --en otra`],
  ["--en sin valor", `pedir-sudo "${BORRADO}" "Borra" --en`],
  ["falta el para qué", `pedir-sudo "${BORRADO}" --en pc`],
  ["para qué vacío", `pedir-sudo "${BORRADO}" " " --en pc`],
  ["tres posicionales", `pedir-sudo "${BORRADO}" "Borra" otro`],
  ["variable delante", `PEDIR_SUDO_AVISAR=/tmp/x.sh ${PEDIDO}`],
  ["env delante", `env ${PEDIDO}`],
  ["sudo delante", `sudo ${PEDIDO}`],
  ["ssh delante", `ssh servidor ${PEDIDO}`],
  ["xargs delante", `xargs ${PEDIDO}`],
  ["bash -c", `bash -c 'pedir-sudo "${BORRADO}" "Borra" --en pc'`],
  ...["./pedir-sudo", "/tmp/pedir-sudo", "pedir-sudo-x", "xpedir-sudo", "/home/otro/.local/bin/pedir-sudo"].map((p): [string, string] => [`otro programa: ${p}`, PEDIDO.replace("pedir-sudo", p)]),

  // Lo grave, también adentro del pedido.
  ...[
    "/", "//", "/.", "/*", "/home", "/home/*", "/home/usuario", "/home/usuario/", "/home/usuario/*", "/home/usuario/.cache/..", "/home/usuario/.cache/../../otro",
    "/root", "/root/*", "/etc", "/usr", "/usr/lib", "/var", "/boot", "/srv", "/srv/datos", "/srv/datos/", "/srv//datos", "/srv/datos/*", "/srv/dat*",
    "/run/media", "/run/media/usuario/BACKUP", "/media/usuario/BACKUP", "/home/usuario/backups", "~", "$HOME",
  ].map((d): [string, string] => [`adentro, borrar ${d}`, `pedir-sudo 'rm -rf ${d}' "Borra" --en pc`]),
  ["adentro, un home entre comillas detrás de otro destino", `pedir-sudo 'rm -rf /opt/prueba/x "/home/usuario"' "Borra" --en pc`],
  ["adentro, una carpeta relativa", `pedir-sudo "rm -rf otra/carpeta" "Borra"`],
  ["adentro, la raíz con opciones largas", `pedir-sudo "rm --recursive --force /" "Borra"`],
  ["adentro, la raíz con la opción al final", `pedir-sudo "rm / -r" "Borra"`],
  ["adentro, el segundo de dos borrados", `pedir-sudo "rm -rf /opt/prueba/x; rm -rf /etc" "Borra"`],
  ["adentro, en otro renglón", `pedir-sudo "rm -rf /opt/prueba/x\nrm -rf /etc" "Borra"`],
  ["adentro, con cd", `pedir-sudo "cd / && rm -rf home" "Borra"`],
  ["adentro, xargs", `pedir-sudo "ls -d /home/usuario | xargs rm -rf /opt/prueba/x" "Borra"`],
  ["adentro, bash -c", `pedir-sudo "bash -c 'rm -rf /'" "Borra"`],
  ["adentro, un enlace a la raíz", `pedir-sudo "ln -s / /opt/prueba/x; rm -rf /opt/prueba/x/home" "Borra"`],
  ["adentro, mkfs", `pedir-sudo "mkfs.ext4 /dev/sdb1" "Formatea" --en pc`],
  ["adentro, wipefs", `pedir-sudo "wipefs -a /dev/sdb" "Formatea" --en pc`],
  ["adentro, dd a un disco", `pedir-sudo "dd if=/dev/zero of=/dev/sda" "Escribe" --en pc`],
  ["adentro, > a un disco", `pedir-sudo "cat x > /dev/sda" "Escribe" --en pc`],
  ["adentro, dd junto a un borrado que se entiende", `pedir-sudo "rm -rf /opt/prueba/x; dd if=/dev/zero of=/dev/nvme0n1" "Borra"`],

  ...["/var/lib", "/var/lib/pacman", "/var/lib/dpkg", "/var/lib/docker"].flatMap(enteraYComodin),
  ...["/home/usuario", "/root", casa].flatMap((h) => ["Proyectos", ".ssh", ".local/share"].map((d) => `${h}/${d}`)).flatMap(enteraYComodin),
  ...[
    ".gnupg", ".secretos", ".config", ".claude", ".local", ".local/state", ".local/bin", "servicios", "sistema", "dotfiles", "orquestador", "tablero", "Documentos", "Documents",
    "Imágenes", "Pictures", "Videos", "Vídeos", "Música", "Music", "Escritorio", "Desktop", "Descargas", "Downloads",
  ].map((d) => `/home/usuario/${d}`).flatMap(enteraYComodin),
  ...["/home/usuario/.ssh/viejas", "/root/.gnupg/x/y", "/home/usuario/.secretos/x"].map((d): [string, string] => [`adentro, lo de adentro de una secreta: ${d}`, `pedir-sudo "rm -rf ${d}" "Borra"`]),
  ["adentro, Proyectos con barras y puntos", `pedir-sudo "rm -rf /home//usuario/./Proyectos/" "Borra"`],
  ["adentro, Proyectos con opciones largas", `pedir-sudo "rm --recursive /home/usuario/Proyectos" "Borra"`],

  // Lo que no se ve o da vuelta el texto, en el comando y en el para qué.
  ...[
    0x00, 0x08, 0x0b, 0x0d, 0x1b, 0x7f, 0x80, 0x85, 0x9f, 0xad, 0x61c, 0x180e, 0x200b, 0x200f, 0x2028, 0x202e, 0x2060, 0x2066, 0x206f, 0xfeff,
  ].flatMap((n): [string, string][] => {
    const [u, c] = [`U+${n.toString(16).toUpperCase().padStart(4, "0")}`, String.fromCharCode(n)];
    return [
      [`${u} en el comando`, `pedir-sudo "${BORRADO}${c}" "Borra" --en pc`],
      [`${u} en el para qué`, `pedir-sudo '${BORRADO}' 'Borra ${c}la prueba' --en pc`],
    ];
  }),

  // Las demás reglas siguen mirando el pedido.
  ["adentro, la sesión gráfica", `pedir-sudo "rm -rf /opt/prueba/x; pkill hyprland" "Borra"`],
  ["adentro, un volumen de docker", `pedir-sudo "rm -rf /opt/prueba/x; docker volume rm datos" "Borra"`],
];

describe("pedir-sudo", { concurrency: 4 }, () => {
  for (const [nombre, cmd] of PASAN)
    test(`pasa: ${nombre}`, async () => {
      for (const g of GUARDS) assert.deepEqual([g, await correr(g, cmd)], [g, { status: 0, stderr: "" }]);
    });

  for (const [nombre, cmd] of BLOQUEAN)
    test(`bloquea: ${nombre}`, async () => {
      for (const g of GUARDS) {
        const r = await correr(g, cmd);
        assert.equal(r.status, 2, `${g}: ${cmd}\n${r.stderr}`);
        assert.match(r.stderr, /GUARD:/, `${g}: ${cmd}`);
      }
    });

  test("la ruta instalada vale; la carpeta personal de quien corre, no", { skip: soloPosix("rutas de Linux") }, async () => {
    for (const g of GUARDS) {
      assert.equal((await correr(g, PEDIDO.replace("pedir-sudo", `${casa}/.local/bin/pedir-sudo`))).status, 0, g);
      const HOME = "/datos/gente/usuario";
      for (const [d, espera] of [[HOME, 2], ["/datos/gente", 2], [`${HOME}/vieja`, 0]] as const)
        assert.equal((await correr(g, `pedir-sudo "rm -rf ${d}" "Borra"`, { HOME })).status, espera, `${g}: ${d}`);
    }
  });

  test("un montaje de backup de la config no se borra, ni lo que lo contiene", async () => {
    const TRAMA_GUARD_CONFIG = path.join(casa, "guard-pedidos.json");
    writeFileSync(TRAMA_GUARD_CONFIG, '{"montajes":["/mnt/datos/respaldo"]}');
    for (const g of GUARDS)
      for (const [d, espera] of [["/mnt/datos", 2], ["/mnt/datos/respaldo", 2], ["/mnt//datos/./respaldo", 2], ["/mnt/datos/respaldo/*", 2], ["/mnt/datos/resp*", 2], ["/mnt/datos/vieja", 0]] as const)
        assert.equal((await correr(g, `pedir-sudo "rm -rf ${d}" "Borra" --en pc`, { TRAMA_GUARD_CONFIG })).status, espera, `${g}: ${d}`);
  });

  test("en PowerShell no hay excepción", async () => {
    assert.equal((await correr("mjs", PEDIDO, {}, "PowerShell")).status, 2);
  });
});
