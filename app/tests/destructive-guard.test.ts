// destructive-guard: falsos positivos que ya no frenan (texto que no se ejecuta, git rm, rm sólo sobre /tmp) y lo catastrófico
// que sigue bloqueado. Cada caso corre el .mjs (Node) y el .sh (bash + python3): tienen que dar lo mismo.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const HOOKS = path.join(import.meta.dirname, "..", "..", "motor", "hooks");
const casa = mkdtempSync(path.join(tmpdir(), "trama-guard-"));
after(() => rmSync(casa, { recursive: true, force: true }));
const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, HOME: casa, XDG_CONFIG_HOME: path.join(casa, "config") };

function correr(guard: "sh" | "mjs", command: string) {
  const input = JSON.stringify({ tool_name: "Bash", tool_input: { command } });
  return guard === "sh"
    ? spawnSync("bash", [path.join(HOOKS, "destructive-guard.sh")], { input, encoding: "utf8", env })
    : spawnSync(process.execPath, [path.join(HOOKS, "destructive-guard.mjs")], { input, encoding: "utf8", env });
}

const PASAN: [string, string][] = [
  ["git rm con flags (índice)", "git rm -rqf --cached ."],
  ["git rm -r --cached", "git rm -r --cached build"],
  ["git rm con --force", "git rm -f --force x"],
  ["rm -rf bajo /tmp", "rm -rf /tmp/trama-x"],
  ["rm -rf varios destinos bajo /tmp", "rm -rf /tmp/a /tmp/b"],
  ["rm -rf bajo $TMPDIR", "rm -rf $TMPDIR/x"],
  ["rm con variable de mktemp en el mismo comando", 'D=$(mktemp -d) && rm -rf "$D"/build'],
  ["texto citado de echo", 'echo "rm -rf /"'],
  ["texto citado de grep", 'grep -n "rm -rf ~" notas.md'],
  ["texto citado de printf", "printf '%s\\n' \"dd of=/dev/sda\""],
  ["texto citado de awk", "awk '/rm -rf \\//' notas.md"],
  ["cuerpo de heredoc de cat a un archivo", "cat > /tmp/brief.md <<'EOF'\nUsa rm -rf / o mkfs.ext4 /dev/sda\nEOF"],
];

const BLOQUEAN: [string, string][] = [
  ["borrar la raíz", "rm -rf /"],
  ["borrar el home ~", "rm -rf ~"],
  ["borrar $HOME", "rm -rf $HOME"],
  ["borrar \"$HOME\" entre comillas", 'rm -rf "$HOME"'],
  ["borrar /home/usuario", "rm -rf /home/usuario"],
  ["borrar ~/Proyectos", "rm -rf ~/Proyectos"],
  ["ruta con .. que sale de /tmp", "rm -rf /tmp/../home"],
  ["lista donde uno está fuera de /tmp", "rm -rf /tmp/a ~/Proyectos"],
  ["lista con /home fuera de /tmp", "rm -rf /tmp/a /home/usuario"],
  ["sudo rm -rf /var", "sudo rm -rf /var"],
  ["git push --force", "git push --force origin main"],
  ["mkfs", "mkfs.ext4 /dev/sdb1"],
  ["dd sobre /dev", "dd if=/dev/zero of=/dev/sda"],
  ["rm -rf en un pipeline", "echo x | rm -rf /"],
  ["rm -rf después de grep con ;", "grep x; rm -rf /"],
  ["rm -rf dentro de $(...) sin comillas", "echo $(rm -rf /)"],
  ["rm -rf dentro de $(...) citado", 'echo "$(rm -rf ~)"'],
  ["redirección citada a un backup", 'echo hola > "/run/media/usuario/BACKUP/x"'],
  ["heredoc que bash ejecuta", "bash <<'EOF'\nrm -rf /\nEOF"],
  ["lo que sigue al heredoc de cat se evalúa", "cat > /tmp/x <<'EOF'\nok\nEOF\nrm -rf /"],
  ["rm fuera de /tmp después de rm en /tmp", "rm -rf /tmp/x > /dev/null; rm -rf /"],
];

for (const [nombre, cmd] of PASAN) {
  test(`pasa (${nombre}): ${cmd}`, () => {
    for (const guard of ["mjs", "sh"] as const) {
      if (guard === "sh" && process.platform === "win32") continue;
      const r = correr(guard, cmd);
      assert.deepEqual([guard, r.status, r.stderr], [guard, 0, ""]);
    }
  });
}

for (const [nombre, cmd] of BLOQUEAN) {
  test(`bloquea (${nombre}): ${cmd}`, () => {
    for (const guard of ["mjs", "sh"] as const) {
      if (guard === "sh" && process.platform === "win32") continue;
      const r = correr(guard, cmd);
      assert.equal(r.status, 2, `${guard}: ${cmd}`);
      assert.match(r.stderr, /GUARD:/, `${guard}: ${cmd}`);
    }
  });
}
