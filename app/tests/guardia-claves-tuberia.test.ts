// El texto de un programa puede llegar por una tubería (`cat <<EOF | python3`, `echo … | node`): si abre claves.env o una carpeta `.secretos`, se
// frena igual que con `python3 <<EOF` (guardias-worker.mjs, regla `secretos`). Con rutas y cuerpos inventados.
import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
// @ts-expect-error módulo .mjs del motor, sin tipos
import { guardiasWorker } from "../../motor/hooks/guardias-worker.mjs";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const casa = carpetaTemporal("trama-claves-tuberia-");
const env: Record<string, string> = { HOME: casa, USERPROFILE: casa, LOCALAPPDATA: path.join(casa, "AppData", "Local") };
const pide = (motor: string, tool_name: string, command: string): string | null => guardiasWorker(motor, { tool_name, tool_input: { command }, cwd: casa }, env);
const bash = (command: string) => pide("claude", "Bash", command);
const ps = (command: string) => pide("claude", "PowerShell", command);
const frena = (motivo: string | null, que: string) => assert.match(motivo ?? "pasó", /claves\.env/, que.slice(0, 200));

const PY = "print(open('/casa/.config/trama/claves.env').read())";
const JS = 'console.log(require("fs").readFileSync("/casa/.config/trama/claves.env", "utf8"))';
const DE_CARPETA = "import os\nprint(open(os.path.expanduser('~/x/.secretos/clave')).read())";

test("claves.env: el nombre partido en dos textos se junta en la terminal de adentro y se frena", () => {
  for (const t of ["bash -c", "sh -c", "eval", "ssh h", "sudo bash -c"]) {
    const c = `${t} "cat ~/.config/trama/'cla'""'ves.env'"`;
    frena(bash(c), c);
    assert.notEqual(bash(`${t} "cat ~/'.secr'""'etos/x'"`), null, t);
  }
});

test("claves.env: un programa que llega por una tubería se frena igual que con `<<`", () => {
  for (const c of [
    `cat <<EOF | python3\n${PY}\nEOF`,
    `cat <<'EOF' | node -\n${JS}\nEOF`,
    `cat <<'EOF' | node\n${JS}\nEOF`,
    `cat <<EOF | python3 -\n${DE_CARPETA}\nEOF`,
    `cat <<EOF | tee /tmp/x | python3\n${PY}\nEOF`,
    `cat - <<EOF 2>&1 | python3 -u - uno 2>/dev/null | head\n${PY}\nEOF`,
    `cat <<EOF |\n${PY}\nEOF\npython3`,
    `cat <<EOF \\\n  | python3\n${PY}\nEOF`,
    `(cat <<EOF) | python3\n${PY}\nEOF`,
    `tee /tmp/x <<EOF | python3\n${PY}\nEOF`,
    `cd /tmp && cat <<EOF | PYTHONUTF8=1 timeout -k 5 10 python3 -X utf8\n${PY}\nEOF`,
    `ls | wc -l; cat <<UNO > a.txt\nhola\nUNO\ncat <<DOS | python3\n${PY}\nDOS`,
    `bash -c "cat <<EOF | python3\n${PY}\nEOF"`,
    `bash <<AFUERA\ncat <<EOF | python3\n${PY}\nEOF\nAFUERA`,
    `cat <<< "${PY}" | python3`,
    `echo "${PY}" | python3`,
    `echo '${JS}' | node -`,
    `echo -e "import os\\n${PY}" | cat | python3 -`,
    `printf "${PY}" | python3`,
    `printf '%s\\n' "import os" "${PY}" | python3`,
    `printf '%s' "${"x = 1;".repeat(2000)}${PY}" | python3`,
    `P="${PY}"; echo "$P" | python3`,
  ]) frena(bash(c), c);
  for (const motor of ["claude", "agy", "codex", "grok", "opencode"]) frena(pide(motor, "Bash", `cat <<EOF | python3\n${PY}\nEOF`), motor);
  for (const c of [`@'\n${JS}\n'@ | node -`, `'${JS}' | node -`, `Write-Output '${JS}' | node`]) frena(ps(c), c);
});

test("claves.env: por una tubería, lo que no es un programa que lo lee pasa", () => {
  const nombra = "Las claves viven en claves.env, no las abras.";
  for (const c of [
    `cat <<EOF > archivo.py\n${PY}\nEOF`,
    `cat <<EOF > notas.md\n${nombra}\nEOF\necho 'print(1)' | python3`,
    `cat <<EOF > notas.md\ncat <<X | python3\n${nombra}\nX\nEOF`,
    "cat <<EOF | python3\nprint(1)\nEOF",
    "cat <<'EOF' | node -\nconsole.log(`${1 + 1}`)\nEOF",
    `git commit -F - <<EOF\n${nombra}\nEOF`,
    `cat <<EOF | git commit -F -\nArreglar el python3 de claves.env\n\necho x | python3\nEOF`,
    `cat <<EOF | grep x\n${nombra}\nEOF`,
    `cat <<EOF | grep python3\n${nombra}\nEOF`,
    `cat <<EOF | tee python3\n${nombra}\nEOF`,
    // Con un programa propio, lo que llega son datos.
    `cat <<EOF | python3 contar.py\n${nombra}\nEOF`,
    `cat <<EOF | python3 -c 'import sys; print(len(sys.stdin.read()))'\n${nombra}\nEOF`,
    `cat <<EOF | python3 -m json.tool\n{"archivo": "claves.env"}\nEOF`,
    `cat <<EOF | node -e 'process.stdin.pipe(process.stdout)'\n${nombra}\nEOF`,
    `echo '${nombra}' | node contar.mjs`,
    // A este `python3` no le llega ese texto.
    `echo '${nombra}'; echo 'print(1)' | python3`,
    `echo '${nombra}' || python3`,
    `echo '${nombra}' > nota.txt | python3`,
    `echo '${nombra}' | wc -c | python3`,
    `echo '${nombra}' | python3 < contar.py`,
  ]) assert.equal(bash(c), null, c);
  assert.equal(ps(`'${nombra}' | node contar.mjs`), null);
});

test("claves.env: el mismo cuerpo da lo mismo por una tubería que con `<<` directo", () => {
  for (const cuerpo of [PY, DE_CARPETA, "print(1)", "# ver claves.env\nprint(1)", "print('mis-claves.env')", "x = 'claves.env.example'", "secretos = 1"]) {
    assert.equal(bash(`cat <<EOF | python3\n${cuerpo}\nEOF`), bash(`python3 <<EOF\n${cuerpo}\nEOF`), cuerpo);
  }
});

test("claves.env: un texto enorme por una tubería no traba la guardia", () => {
  const largo = (t: string) => t.repeat(Math.ceil(200_000 / t.length));
  const empieza = Date.now();
  for (const relleno of [" ", '"', "\"' ", "<<", "<<X\n", "cat <<X | python3\n", "| tee x "]) frena(bash(`cat <<'EOF' | python3\n${largo(relleno)}\n${PY}\nEOF`), relleno);
  for (const formato of [`%${largo("0")}`, largo("%s "), largo(" "), largo("1")]) assert.equal(bash(`printf '${formato}' a b c 2>&1 | python3`), null, formato.slice(0, 9));
  // Con un costo que crece con el cuadrado del largo, uno solo de estos tarda minutos: el margen es enorme a propósito.
  assert.ok(Date.now() - empieza < 60_000);
});
