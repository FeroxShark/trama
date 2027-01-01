// Clasificación real de comandos de consola (`comando-logica.ts`), tapado de secretos, escenas del líder/worker y gesto de la lista.
// Más de 25 comandos reales de cada estilo (lee, busca, escribe, delega, corre), incluidos los difíciles con heredocs, comillas,
// lazos, tuberías, Windows/PowerShell y prioridades.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { HaceLider, Herramienta } from "../src/datos/contrato.ts";
import { gestoDe, recibirGesto, retencionInicial, avanzarGesto, faltaGesto } from "../src/barra/gesto-logica.ts";
import { decir } from "../src/hilo/actividad-logica.ts";
import { claveQueToca, esArchivoDeClaves, queHaceComando, renglonesDeComando, taparRenglones } from "../src/hilo/comando-logica.ts";
import { avanzar, colaInicial, MINIMO_MS, recibir } from "../src/hilo/logo-trabaja-logica.ts";
import { aplicarTrabajo, armarTrabajando, escenaDeWorker, sinTrabajo, type DatosTrabajando } from "../src/hilo/trabajando.ts";
import { TOPE_LARGO, TOPE_RENGLONES } from "../src/hilo/trabajando-tipos.ts";
import { cambiarIdioma } from "../src/i18n/index.ts";

const det = (id: string, nombre: string, entrada: Record<string, unknown>, mas: Partial<Herramienta> = {}): Herramienta => ({
  id,
  nombre,
  entrada,
  resultado: { texto: "", error: false },
  ...mas,
});
const hace = (nombre: string, detalle: string | null, desc?: string): HaceLider => ({
  que: "herramienta",
  nombre,
  detalle,
  ...(desc ? { desc } : {}),
});
const base: DatosTrabajando = {
  ahora: 10_000,
  desde: 1000,
  fin: null,
  hace: null,
  memoria: sinTrabajo,
  pasos: [],
  pedido: null,
  techo: { workers: [], cerrados: [] },
  corridas: [],
};

// ---- 1. Al menos 25 comandos reales de cada estilo ----

const COMANDOS_LEE: [string, string | null][] = [
  ["cat app/src/hilo/trabajando.ts", "app/src/hilo/trabajando.ts"],
  ["cat -n README.md", "README.md"],
  ["cd ~/proyectos/demo && cat package.json", "package.json"],
  ["sed -n '1,80p' app/src/hilo/LogoTrabaja.tsx", "app/src/hilo/LogoTrabaja.tsx"],
  ["sed -n 190,215p src/hilo/dictado-chat.ts", "src/hilo/dictado-chat.ts"],
  ["sed -n -e '10,40p' docs/reglas/fondo.md", "docs/reglas/fondo.md"],
  ["sed --quiet '1,20p' app/tsconfig.json", "app/tsconfig.json"],
  ["head -n 50 app/src/hilo/vivo.ts", "app/src/hilo/vivo.ts"],
  ["head -40 package-lock.json", "package-lock.json"],
  ["tail -n 30 logs/salida.log", "logs/salida.log"],
  ["tail -50 app/src/i18n/es.ts", "app/src/i18n/es.ts"],
  ["less app/src/hilo/escena-trabaja.css", "app/src/hilo/escena-trabaja.css"],
  ["ls -la app/src/hilo/", "app/src/hilo/"],
  ["ls -1 app/tests", "app/tests"],
  ["wc -l app/src/hilo/trabajando.ts", "app/src/hilo/trabajando.ts"],
  ["wc -l < app/src/hilo/LogoTrabaja.tsx", "app/src/hilo/LogoTrabaja.tsx"],
  ["jq '.scripts' app/package.json", "app/package.json"],
  ["jq -r '.version' package.json", "package.json"],
  ["git status", null],
  ["git -C /srv/demo status --short", null],
  ["git diff --stat", null],
  ["git diff -- app/src/hilo/trabajando.ts", "app/src/hilo/trabajando.ts"],
  ["git log -n 10 --oneline", null],
  ["git show HEAD:app/package.json", "app/package.json"],
  ["Get-Content -Path C:\\proj\\app\\package.json -TotalCount 30", "C:\\proj\\app\\package.json"],
  ["Get-ChildItem -Path C:\\proj\\src", "C:\\proj\\src"],
  ["type C:\\proj\\README.md", "C:\\proj\\README.md"],
  ["for f in *.ts; do cat $f; done", null],
  ["echo '=== cabecera ===' && head -n 20 src/index.ts && date", "src/index.ts"],
  ["cat src/a.ts | head -n 30 | wc -l", "src/a.ts"],
];

const COMANDOS_BUSCA: [string, string | null][] = [
  ["grep -rn 'armarTrabajando' app/src/", "armarTrabajando"],
  ["grep -nE 'iconoDe|delegaPa' app/src/hilo/actividad-logica.ts", "iconoDe|delegaPa"],
  ["grep -e 'MINIMO_MS' app/src/hilo/", "MINIMO_MS"],
  ["grep --regexp='export function' app/src/hilo/trabajando.ts", "export function"],
  ["egrep -rn 'TODO|FIXME' app/src", "TODO|FIXME"],
  ["fgrep -l 'ocultarSecretos' app/src/hilo/*.ts", "ocultarSecretos"],
  ["rg 'queHaceComando' app/src", "queHaceComando"],
  ["rg -n -t ts 'useGesto' app/src", "useGesto"],
  ["rg --glob '*.tsx' 'LogoTrabaja' app/src", "LogoTrabaja"],
  ["rg -C 3 'esEspera' app/src/hilo/", "esEspera"],
  ["find app/src -name '*.css'", "*.css"],
  ["find . -maxdepth 3 -iname '*trabaja*'", "*trabaja*"],
  ["find app/tests -type f -name '*.test.ts'", "*.test.ts"],
  ["find /srv/demo/src -path '*/hilo/*'", "*/hilo/*"],
  ["fd 'trabaja' app/src", "trabaja"],
  ["fd -e tsx 'Logo' app/src", "Logo"],
  ["fd --type f --extension mjs prueba app/scripts", "prueba"],
  ["Select-String -Pattern 'MINIMO_MS' -Path app\\src\\hilo\\*.ts", "MINIMO_MS"],
  ["select-string 'armarTrabajando' app\\src\\hilo\\trabajando.ts", "armarTrabajando"],
  ["git grep -n 'delegaPa' app/src", "delegaPa"],
  ["git -C /srv/demo grep -nE 'escenaDeWorker|armarTrabajando' src | head -20", "escenaDeWorker|armarTrabajando"],
  ["cd ~/demo && grep -rn 'trabaja.leyendo' app/src/i18n/ | head -10", "trabaja.leyendo"],
  ["cat app/src/hilo/vivo.ts | grep -n 'aplicarTrabajo'", "aplicarTrabajo"],
  ["git log --oneline -50 | grep 'escena'", "escena"],
  ["LC_ALL=C grep -c 'test(' app/tests/trabajando.test.ts", "test("],
  ["if grep -q 'MINIMO_MS' app/src/hilo/logo-trabaja-logica.ts; then cat app/src/hilo/logo-trabaja-logica.ts; fi", "MINIMO_MS"],
];

const COMANDOS_ESCRIBE: [string, string | null][] = [
  ["cat > /tmp/nota.txt <<'EOF'\nhola mundo\nEOF", "/tmp/nota.txt"],
  ["cat >> /tmp/nota.txt <<'EOF'\nsegunda línea\nEOF", "/tmp/nota.txt"],
  ['cat > src/nuevo.ts <<"FIN"\nexport const x = 1;\nFIN', "src/nuevo.ts"],
  ["cat > src/otro.ts <<-EOF\n\texport const y = 2;\n\tEOF", "src/otro.ts"],
  ["cat <<'EOF' > /tmp/brief.md\nObjetivo: arreglar\nEOF", "/tmp/brief.md"],
  ["cat <<'E' >> /tmp/log.md\n- listo\nE", "/tmp/log.md"],
  ["cd /srv/demo && cat > src/config.json <<'JSON'\n{\"ok\": true}\nJSON", "src/config.json"],
  ["cat > /tmp/brief.md <<'E'\nNo lanzar todavía: pa trama \"falso\"\nE", "/tmp/brief.md"],
  ["cat > /tmp/guia.md <<'EOF'\nEjemplos:\nnpm test\ngit push\nEOF", "/tmp/guia.md"],
  ["tee /tmp/salida.txt <<'EOF'\nprimero\nsegundo\nEOF", "/tmp/salida.txt"],
  ["tee -a /tmp/registro.txt <<'EOF'\nagregado\nEOF", "/tmp/registro.txt"],
  ["cat <<'EOF' | tee /tmp/copia.txt\nrenglon 1\nrenglon 2\nEOF", "/tmp/copia.txt"],
  ["sed -i 's/700/900/g' app/src/hilo/logo-trabaja-logica.ts", "app/src/hilo/logo-trabaja-logica.ts"],
  ["sed -i.bak 's/viejo/nuevo/' src/a.ts", "src/a.ts"],
  ["sed -i '' 's/a/b/' src/b.ts", "src/b.ts"],
  ["sed --in-place 's/foo/bar/g' src/c.ts", "src/c.ts"],
  ["sed -i -e 's/uno/dos/' -e 's/tres/cuatro/' src/d.ts", "src/d.ts"],
  ["sed -iE 's/const x = [0-9]+/const x = 1/' src/e.ts", "src/e.ts"],
  ["Set-Content -Path C:\\proj\\nota.txt -Value 'hola'", "C:\\proj\\nota.txt"],
  ["set-content nota.md 'texto'", "nota.md"],
  ["Out-File -FilePath C:\\proj\\salida.log -Encoding utf8", "C:\\proj\\salida.log"],
  ["out-file -Path res.txt", "res.txt"],
  ["cat > /tmp/a.ts <<'E'\nconst a = 1;\nE\nwc -l /tmp/a.ts", "/tmp/a.ts"],
  ["echo 'escribiendo' && cat > src/z.ts <<'E'\nexport default 1;\nE", "src/z.ts"],
  ["[ -d src ] && sed -i 's/x/y/' src/archivo.ts && head -5 src/archivo.ts", "src/archivo.ts"],
  ["cat > /tmp/b.md <<'E'\npa trama --async \"texto en heredoc\"\nE\ncat /tmp/b.md", "/tmp/b.md"],
];

const COMANDOS_DELEGA: [string, string][] = [
  ['pa trama "arreglar la escena"', "trama · arreglar la escena"],
  ['cd ~ && pa trama --async "revisar el celular"', "trama · revisar el celular"],
  ['pa trama --tipo mecanico "agregar pruebas"', "trama · agregar pruebas"],
  ['pa trama --modelo opus "diseñar el módulo"', "trama · diseñar el módulo"],
  ['pa trama --effort high --async "corregir bordes"', "trama · corregir bordes"],
  ['cat > /tmp/b.md <<\'E\'\nObjetivo: probar\nE\ncd ~ && pa trama --async "hacer lo de /tmp/b.md"', "trama · hacer lo de /tmp/b.md"],
  ['cat > /tmp/b1.md <<\'E\'\nparte 1\nE\npa trama --tipo pensar "ejecutar /tmp/b1.md"', "trama · ejecutar /tmp/b1.md"],
  ['export PA_NOTA=1 && cd ~ && pa hilos "limpiar imports"', "hilos · limpiar imports"],
  ['echo "lanzando" && pa trama --rama main "chequear build"', "trama · chequear build"],
  ['pa demo-app --async --tipo rapido "arreglar botón"', "demo-app · arreglar botón"],
  ['pa mi.proy "subir capturas"', "mi.proy · subir capturas"],
  ['pa proy_2 --esfuerzo medium "refactor corto"', "proy_2 · refactor corto"],
  ['(cd ~ && pa trama --async "revisar css")', "trama · revisar css"],
  ['git status && pa trama "corregir estilos"', "trama · corregir estilos"],
  ['npm test || pa trama "arreglar test roto"', "trama · arreglar test roto"],
  ['cat > /tmp/brief.txt <<\'EOF\'\nDetalle largo\nEOF\ncd ~ && pa trama --async -f /tmp/brief.txt', "trama · /tmp/brief.txt"],
  ['pa trama --en pc-casa "compilar allá"', "trama · compilar allá"],
  ['pa trama --jefe sid-123 "tarea del jefe"', "trama · tarea del jefe"],
  ['PA_TIPO=mecanico pa trama "correr lint"', "trama · correr lint"],
  ['true && pa trama "uno"', "trama · uno"],
  ['cat a.ts | head -5; pa trama "seguir con a.ts"', "trama · seguir con a.ts"],
  ['grep -q TODO a.ts && pa trama "cerrar pendientes"', "trama · cerrar pendientes"],
  ['sed -i "s/a/b/" f.ts && pa trama "verificar cambio"', "trama · verificar cambio"],
  ['pa trama -- --no-es-flag', "trama · --no-es-flag"],
  ['pa.exe trama "probar en windows"', "trama · probar en windows"],
  ['~/.local/bin/pa trama --async "ruta absoluta"', "trama · ruta absoluta"],
];

const COMANDOS_CORRE: string[] = [
  "npm test",
  "cd app && npx tsc -p tsconfig.json --noEmit",
  "npx vite build",
  "npm run check:changed",
  "node scripts/test.mjs tests/trabajando.test.ts",
  "npm test > /tmp/test.log 2>&1",
  "npm test 2>&1 | tail -20",
  "npm test | grep FAIL",
  'git commit -m "cat x"',
  'git commit -m "pa trama arreglar todo"',
  "git add app/src/hilo/comando-logica.ts",
  "git push origin main",
  "git checkout -b nueva-rama",
  "python3 - <<'E'\nimport os\nprint('cat x')\nE",
  "bash -s <<'E'\ncat /etc/hosts\nE",
  "ssh servidor 'bash -s' <<'E'\ncat /etc/hosts\npa trama \"no\"\nE",
  "ssh user@host 'cat /var/log/app.log'",
  "pa --integrar trama",
  'pa trama --no-integrar 20261228-100000-1 "rechazado"',
  "pa --hilos",
  "pa --hilo 20261228-100000-1",
  "pa --parar 20261228-100000-1",
  "pa --esperar trama --id 20261228-100000-1",
  "cargo test --workspace",
  "curl -s https://ejemplo.org/api | jq '.ok'",
  "rm -r /tmp/prueba-viejos",
  "mkdir -p /tmp/capturas",
  "sleep 5",
  "echo 'hola mundo' > /tmp/no-es-heredoc.txt",
  "cat a.ts > b.ts",
  "programa-desconocido --flag valor",
];

test("al menos 25 comandos reales de cada estilo se clasifican bien", () => {
  assert.ok(COMANDOS_LEE.length >= 25);
  assert.ok(COMANDOS_BUSCA.length >= 25);
  assert.ok(COMANDOS_ESCRIBE.length >= 25);
  assert.ok(COMANDOS_DELEGA.length >= 25);
  assert.ok(COMANDOS_CORRE.length >= 25);

  for (const [cmd, archivo] of COMANDOS_LEE) {
    const r = queHaceComando(cmd);
    assert.equal(r.que, "lee", `lee: ${cmd}`);
    if (archivo !== null) assert.equal(r.archivo, archivo, `archivo lee: ${cmd}`);
  }
  for (const [cmd, dato] of COMANDOS_BUSCA) {
    const r = queHaceComando(cmd);
    assert.equal(r.que, "busca", `busca: ${cmd}`);
    if (dato !== null) assert.equal(r.dato, dato, `dato busca: ${cmd}`);
  }
  for (const [cmd, archivo] of COMANDOS_ESCRIBE) {
    const r = queHaceComando(cmd);
    assert.equal(r.que, "escribe", `escribe: ${cmd}`);
    if (archivo !== null) assert.equal(r.archivo, archivo, `archivo escribe: ${cmd}`);
  }
  for (const [cmd, dato] of COMANDOS_DELEGA) {
    const r = queHaceComando(cmd);
    assert.equal(r.que, "delega", `delega: ${cmd}`);
    assert.equal(r.dato, dato, `dato delega: ${cmd}`);
  }
  for (const cmd of COMANDOS_CORRE) {
    const r = queHaceComando(cmd);
    assert.equal(r.que, "corre", `corre: ${cmd}`);
  }
});

test("heredoc: saca los renglones exactos para escribe y nunca parsea su cuerpo como comando", () => {
  const cmd = "cat > src/ejemplo.ts <<'EOF'\nexport const a = 1;\n// pa trama \"no es comando\"\n// npm test\nexport const b = 2;\nEOF";
  const r = queHaceComando(cmd);
  assert.equal(r.que, "escribe");
  assert.equal(r.archivo, "src/ejemplo.ts");
  assert.deepEqual(r.renglones, ["export const a = 1;", '// pa trama "no es comando"', "// npm test", "export const b = 2;"]);

  // Con <<- saca las tabulaciones del principio.
  const conTabs = "cat > src/ind.ts <<-FIN\n\tconst x = 1;\n\t\tconst y = 2;\n\tFIN";
  assert.deepEqual(queHaceComando(conTabs).renglones, ["const x = 1;", "const y = 2;"]);

  // Heredoc seguido de `pa`: el `pa` de adentro no cuenta, el de afuera sí.
  const delega = "cat > /tmp/b.md <<'E'\npa otro \"adentro\"\nE\ncd ~ && pa trama --async \"afuera\"";
  assert.deepEqual(queHaceComando(delega), { que: "delega", archivo: null, dato: "trama · afuera", renglones: [] });

  // Comando aplanado a una sola línea (como llega en `HaceLider.detalle`): tampoco se confunde con lo de adentro del heredoc.
  const aplanado = "cat > /tmp/b.md <<'E' texto && pa falso \"adentro\" E";
  assert.equal(queHaceComando(aplanado).que, "escribe");
  const aplanadoDelega = "cat > /tmp/b.md <<'E' texto E cd ~ && pa trama --async \"afuera\"";
  assert.equal(queHaceComando(aplanadoDelega).que, "delega");
});

test("prioridad cuando se mezclan acciones: delega > escribe > corre > busca > lee", () => {
  assert.equal(queHaceComando("cat a.ts && grep foo a.ts").que, "busca");
  assert.equal(queHaceComando("grep foo a.ts && npm test").que, "corre");
  assert.equal(queHaceComando("npm test && sed -i 's/a/b/' a.ts").que, "escribe");
  assert.equal(queHaceComando("cat > f.txt <<'E'\nhola\nE\npa trama \"seguir\"").que, "delega");
});

test("archivos de claves y tapado de secretos en comandos de lectura, búsqueda y escritura", () => {
  for (const ruta of [".env", "/p/.env.local", "~/.config/trama/claves.env", "C:\\Users\\ana\\.ssh\\id_rsa", "/p/x.secreto", "/p/credentials.json"]) {
    assert.equal(esArchivoDeClaves(ruta), true, ruta);
  }
  for (const ruta of ["src/trabajando.ts", "ejemplo.env", ".env.example", "src/secrets.ts", "app/package.json"]) {
    assert.equal(esArchivoDeClaves(ruta), false, ruta);
  }

  const clave = "sk-ant-api03-secreto1234567890abcdef";
  // Heredoc sobre un archivo de claves: NO muestra renglones.
  const cmdEnv = `cat > /p/.env <<'E'\nVALOR_SIN_NOMBRE_OBVIO\nAPI_KEY=${clave}\nE`;
  const escEnv = armarTrabajando({
    ...base,
    hace: hace("Bash", cmdEnv),
    pasos: [det("e1", "Bash", { command: cmdEnv })],
  })!;
  assert.equal(escEnv.estado, "escribiendo");
  assert.equal(escEnv.que, ".env");
  assert.deepEqual(escEnv.renglones, []);

  // Heredoc normal con un secreto adentro: se tapa y respeta topes.
  const muchas = Array.from({ length: 60 }, (_, i) => (i === 55 ? `const token = "${clave}";` : `const n${i} = "${"x".repeat(400)}";`));
  const tapadas = taparRenglones(muchas);
  assert.equal(tapadas.length, TOPE_RENGLONES);
  assert.ok(tapadas.every((l) => l.length <= TOPE_LARGO));
  assert.ok(!JSON.stringify(tapadas).includes("secreto123456"));
});

test("escena del líder: lee con sed -n, busca con rg, escribe con cat > f <<'E' y delega con pa tras heredoc", () => {
  cambiarIdioma("es");
  // 1. Lee con sed -n: muestra archivo y renglones de salida; descripción manda como título.
  const cmdLee = "sed -n '1,5p' src/carrito.ts";
  const memLee = aplicarTrabajo(sinTrabajo, { tipo: "salida", id: "b1", lineas: ["export function abrir() {", "  return []", "}"], error: false });
  const lee = armarTrabajando({
    ...base,
    hace: hace("Bash", cmdLee, "Leer el carrito"),
    memoria: memLee,
    pasos: [det("b1", "Bash", { command: cmdLee, description: "Leer el carrito" })],
  })!;
  assert.equal(lee.estado, "leyendo");
  assert.equal(lee.que, "carrito.ts");
  assert.deepEqual(lee.dicho, { d: "Leer el carrito" });
  assert.equal(lee.renglones.length, 3);
  assert.equal(lee.renglones[0]!.k, "igual");

  // Cuando termina bien y el modelo sigue pensando, queda a la vista (igual que Read).
  const leePiensa = armarTrabajando({
    ...base,
    hace: { que: "pidiendo", nombre: null, detalle: null },
    memoria: memLee,
    pasos: [det("b1", "Bash", { command: cmdLee, description: "Leer el carrito" })],
  })!;
  assert.equal(leePiensa.estado, "leyendo");
  assert.equal(leePiensa.clave, lee.clave);
  assert.equal(leePiensa.renglones.length, 3);

  // Si salió con error, no se retiene como leyendo: pasa a pensando con golpe de fallo.
  const leeError = armarTrabajando({
    ...base,
    hace: { que: "pidiendo", nombre: null, detalle: null },
    pasos: [det("b1e", "Bash", { command: cmdLee }, { resultado: { texto: "No such file", error: true } })],
  })!;
  assert.equal(leeError.estado, "pensando");
  assert.equal(leeError.golpe?.tipo, "fallo");

  // 2. Escribe con cat > f <<'E': muestra archivo y renglones con `k: "mas"` como un Write.
  const cmdEsc = "cat > src/pagar.ts <<'E'\nexport function pagar(n: number) {\n  return n * 1.21;\n}\nE";
  const esc = armarTrabajando({
    ...base,
    hace: hace("Bash", cmdEsc, "Escribir el cálculo de pago"),
    pasos: [det("b2", "Bash", { command: cmdEsc, description: "Escribir el cálculo de pago" })],
  })!;
  assert.equal(esc.estado, "escribiendo");
  assert.equal(esc.que, "pagar.ts");
  assert.deepEqual(esc.dicho, { d: "Escribir el cálculo de pago" });
  assert.deepEqual(esc.renglones, [
    { k: "mas", texto: "export function pagar(n: number) {" },
    { k: "mas", texto: "  return n * 1.21;" },
    { k: "mas", texto: "}" },
  ]);
  // Recién terminado bien, sigue a la vista mientras piensa.
  const escPiensa = armarTrabajando({
    ...base,
    hace: { que: "pidiendo", nombre: null, detalle: null },
    pasos: [det("b2", "Bash", { command: cmdEsc, description: "Escribir el cálculo de pago" })],
  })!;
  assert.equal(escPiensa.estado, "escribiendo");
  assert.equal(escPiensa.clave, esc.clave);

  // 3. Busca con rg: muestra lo buscado y sigue a la vista mientras piensa.
  const cmdBus = "rg 'calcularEnvio' src/";
  const bus = armarTrabajando({
    ...base,
    hace: hace("Bash", cmdBus),
    pasos: [det("b3", "Bash", { command: cmdBus })],
  })!;
  assert.equal(bus.estado, "buscando");
  assert.equal(bus.que, "calcularEnvio");
  const busPiensa = armarTrabajando({
    ...base,
    hace: { que: "pidiendo", nombre: null, detalle: null },
    pasos: [det("b3", "Bash", { command: cmdBus })],
  })!;
  assert.equal(busPiensa.estado, "buscando");
  assert.equal(busPiensa.que, "calcularEnvio");

  // 4. Delega con cat > brief + cd ~ && pa trama --async ...
  const cmdDel = "cat > /tmp/b.md <<'E'\nObjetivo: probar\nE\ncd ~ && pa trama --async \"probar la escena\"";
  const del = armarTrabajando({
    ...base,
    hace: hace("Bash", cmdDel),
    pasos: [det("b4", "Bash", { command: cmdDel })],
  })!;
  assert.equal(del.estado, "delegando");
  assert.equal(del.que, "trama · probar la escena");
  assert.match(decir(del.dicho!), /trama · probar la escena/);
});

test("escena del worker y gesto de la lista de chats usan queHaceComando", () => {
  // Worker leyendo con sed -n.
  const wLee = escenaDeWorker({
    id: "w1",
    nombre: "Bash",
    detalle: "sed -n '1,10p' src/a.ts",
    entrada: { command: "sed -n '1,10p' src/a.ts" },
    resultado: { texto: "", error: false },
    evento: { tipo: "salida", id: "w1", lineas: ["const x = 1;"], error: false },
  });
  assert.equal(wLee.estado, "leyendo");
  assert.equal(wLee.que, "a.ts");
  assert.deepEqual(wLee.renglones, [{ k: "igual", texto: "const x = 1;" }]);

  // Worker escribiendo con cat > f <<'E'.
  const wEsc = escenaDeWorker({
    id: "w2",
    nombre: "Bash",
    detalle: "cat > src/nuevo.ts <<'E'\nconst ok = true;\nE",
    entrada: { command: "cat > src/nuevo.ts <<'E'\nconst ok = true;\nE" },
    resultado: null,
    evento: null,
  });
  assert.equal(wEsc.estado, "escribiendo");
  assert.equal(wEsc.que, "nuevo.ts");
  assert.deepEqual(wEsc.renglones, [{ k: "mas", texto: "const ok = true;" }]);

  // Lista de chats (`gestoDe`).
  const de = (detalle: string, desc?: string) => gestoDe({ estado: "corre", hace: hace("Bash", detalle, desc), compactando: false, ayudantes: 0 });
  assert.equal(de("sed -n '1,30p' src/a.ts").gesto, "lee");
  assert.equal(de("rg 'foo' src/").gesto, "busca");
  assert.equal(de("cat > src/a.ts <<'E'\nhola\nE").gesto, "escribe");
  assert.equal(de("cat > /tmp/b.md <<'E' brief E cd ~ && pa trama --async \"tarea\"").gesto, "reparte");
  assert.equal(de("npm test").gesto, "corre");
  assert.deepEqual(de("sed -n '1,30p' src/a.ts", "Mirar el módulo").frase, { d: "Mirar el módulo" });

  // Retención mínima de gestos en la lista: respeta MINIMO_MS, pasa al último y no retiene al parar ni con movimiento reducido.
  let r = retencionInicial(de("sed -n '1,10p' a.ts"), 0);
  r = recibirGesto(r, de("rg 'x' src/"), 100);
  r = recibirGesto(r, de("cat > b.ts <<'E'\nx\nE"), 250);
  assert.equal(r.visible.gesto, "lee");
  assert.equal(r.pendiente?.gesto, "escribe");
  assert.equal(faltaGesto(r, 250), MINIMO_MS - 250);
  r = avanzarGesto(r, MINIMO_MS);
  assert.equal(r.visible.gesto, "escribe");
  // Dejar de correr (`quieto`) entra al instante.
  const quieto = recibirGesto(r, { gesto: "quieto", frase: null }, MINIMO_MS + 50);
  assert.equal(quieto.visible.gesto, "quieto");
  // Con movimiento reducido entra al instante.
  const sinRet = recibirGesto(retencionInicial(de("sed -n '1,10p' a.ts"), 0), de("rg 'x' src/"), 50, true);
  assert.equal(sinRet.visible.gesto, "busca");
});

test("escena del worker: cat > brief <<'E' seguido de cd ~ && pa trama --async es repartir", () => {
  cambiarIdioma("es");
  const cmd = "cat > /tmp/b.md <<'E'\nObjetivo: probar\nE\ncd ~ && pa trama --async \"probar la escena\"";
  const w = escenaDeWorker({ id: "w3", nombre: "Bash", detalle: cmd, entrada: { command: cmd }, resultado: null, evento: null });
  assert.equal(w.estado, "delegando");
  assert.equal(w.que, "trama · probar la escena");
});

test("escena retenida: tres comandos seguidos pasan al último; te necesita, terminó y un error entran al instante", () => {
  cambiarIdioma("es");
  const de = (id: string, cmd: string, mas: Partial<DatosTrabajando> = {}, error = false) =>
    armarTrabajando({
      ...base,
      hace: hace("Bash", cmd),
      pasos: [det(id, "Bash", { command: cmd }, { resultado: { texto: error ? "falló" : "", error } })],
      ...mas,
    })!;
  const lee = de("r1", "sed -n '1,5p' a.ts");
  const escribe = de("r2", "cat > b.ts <<'E'\nx\nE");
  const reparte = de("r3", "cat > /tmp/b.md <<'E'\nx\nE\ncd ~ && pa trama --async \"seguir\"");

  let c = recibir(colaInicial(lee, 0), escribe, 100);
  c = recibir(c, reparte, 200);
  assert.equal(c.visible.estado, "leyendo");
  c = avanzar(c, MINIMO_MS);
  assert.equal(c.visible.estado, "delegando");
  assert.equal(c.pendiente, null);

  const parado = { desde: null, fin: 5000, hace: null };
  const necesita = de("r4", "ls", { ...parado, ultimoTexto: "¿Sigo con la segunda parte?" });
  assert.equal(necesita.estado, "esperando");
  assert.equal(recibir(colaInicial(lee, 0), necesita, 50).visible.estado, "esperando");

  const termino = de("r5", "ls", { ...parado, resumen: { segundos: 4, archivos: [], comandos: 1 } } as Partial<DatosTrabajando>);
  assert.equal(recibir(colaInicial(lee, 0), { ...termino, estado: "termino", clave: "termino:r5" }, 50).visible.estado, "termino");

  const mal = de("r6", "npm test", { hace: { que: "pidiendo", nombre: null, detalle: null } }, true);
  assert.equal(recibir(colaInicial(lee, 0), mal, 50).visible.clave, mal.clave);

  // En la lista, «te necesita», «terminó» y un turno cortado no corren: quedan quietos y entran en el acto.
  const g = gestoDe({ estado: "corre", hace: hace("Bash", "ls"), compactando: false, ayudantes: 0 });
  for (const estado of ["espera", "listo", "corto"] as const) {
    const q = gestoDe({ estado, hace: null, compactando: false, ayudantes: 0 });
    assert.equal(recibirGesto(retencionInicial(g, 0), q, 50).visible.gesto, "quieto", estado);
  }
});

test("mientras el modelo escribe el comando siguiente, la lectura o escritura recién hecha sigue a la vista", () => {
  cambiarIdioma("es");
  const h = hace("Bash", null);
  const leido = det("s1", "Bash", { command: "sed -n '1,5p' a.ts" });
  const corrido = det("s2", "Bash", { command: "npm test" });
  assert.equal(armarTrabajando({ ...base, hace: h, pasos: [leido] })!.estado, "leyendo");
  // Sin una lectura o escritura recién hecha, queda como antes.
  assert.equal(armarTrabajando({ ...base, hace: h, pasos: [corrido] })!.estado, "corriendo");
  const de = (x: HaceLider) => gestoDe({ estado: "corre", hace: x, compactando: false, ayudantes: 0 });
  const r = retencionInicial(de(hace("Bash", "sed -n '1,5p' a.ts")), 0);
  assert.equal(recibirGesto(r, de(h), MINIMO_MS * 2).visible.gesto, "lee");
  assert.equal(recibirGesto(retencionInicial(de(hace("Bash", "npm test")), 0), de(h), MINIMO_MS * 2).visible.gesto, "corre");
});

const cambios = (cmd: string) => queHaceComando(cmd).cambios?.map((c) => `${c.k === "mas" ? "+" : "-"}${c.texto}`) ?? null;

test("sed -i: cualquier delimitador, con -e, varias órdenes y varios sed al mismo archivo", () => {
  assert.deepEqual(cambios("sed -i 's#/obra/vieja#/obra/nueva#g' a.py"), ["-/obra/vieja", "+/obra/nueva"]);
  assert.deepEqual(cambios("sed -i -e 's|a\\.b|c|' -e 's,uno\\,dos,tres,' a.py"), ["-a.b", "+c", "-uno,dos", "+tres"]);
  assert.deepEqual(cambios("sed --in-place=.bak 's/x\\/y/z/; 12s/\\$HOME/casa/' a.sh"), ["-x/y", "+z", "-$HOME", "+casa"]);
  assert.deepEqual(cambios("sed -i 's/^viejo$//' a.py && sed -i 's/hola/& chau/' a.py"), ["-viejo", "-hola", "+hola chau"]);
  assert.deepEqual(cambios("sed -i 's/a/uno\\ndos/' a.py"), ["-a", "+uno", "+dos"]);
  // Otro archivo no se mezcla; si del primero no se sabe nada, va el que sí, con su nombre.
  assert.deepEqual(cambios("sed -i 's/a/b/' a.py; sed -i 's/c/d/' b.py"), ["-a", "+b"]);
  const segundo = queHaceComando("sed -i '3d' a.py; sed -i 's/c/d/' b.py");
  assert.deepEqual([segundo.archivo, segundo.cambios?.length], ["b.py", 2]);
  const heredoc = queHaceComando("sed -i 's/a/b/' a.py; cat > c.md <<'E'\ntexto\nE");
  assert.deepEqual([heredoc.archivo, heredoc.renglones], ["a.py", []]);
});

test("sed -i: si no es una sustitución clara, no inventa", () => {
  for (const cmd of [
    "sed -i '3d' a.py",
    "sed -i '/x/a\\nuevo' a.py",
    "sed -i -f cambios.sed a.py",
    "sed -i 's/^/  /' a.py",
    "sed -i 's/.*/x/' a.py",
    'sed -i "s/$VIEJO/$NUEVO/" a.py',
    "sed -i 's/\\(a\\)b/\\1/' a.py",
    "sed -i 's/a/b/w salida.txt' a.py",
    "sed -E -i 's/(a)/b/' a.py",
    "sed -i -E 's/a|b/x/' a.py",
    "sed -i 's/foo\\|bar/x/' a.py",
    "sed -i 's/a\\+/b/' a.py",
    "sed -i 's/a/b/; 4d' a.py",
    "sed -i 's/sin cerrar a.py",
  ])
    assert.equal(cambios(cmd), null, cmd);
});

test("el comando en renglones: uno por orden, sin el cd del principio y con la sangría del heredoc", () => {
  assert.deepEqual(renglonesDeComando("cd /obra || exit 1; cd sub && make"), ["make"]);
  assert.deepEqual(renglonesDeComando("echo 'a; b && c' \\\n  --fin; ls"), ["echo 'a; b && c' --fin;", "ls"]);
  assert.deepEqual(renglonesDeComando("cd \"/obra con espacio\"\npython3 - <<E\nif x:\n    y(); z()\nE"), ["python3 - <<E", "if x:", "    y(); z()", "E"]);
});

test("un comando que toca claves se reconoce; nombrarlas en lo que se escribe o un `process.env`, no", () => {
  for (const cmd of ["cat .env", "source ./.env && npm start", "echo x > /obra/.env", "python3 - <<E\nopen('.env').read()\nE", 'bash -c "cat .env"', "curl -d @secretos/a --config=.netrc u"])
    assert.ok(claveQueToca(cmd), cmd);
  for (const cmd of ["cat > LEEME.md <<E\ncopiá `.env` de la plantilla\nE", "node -e 'console.log(process.env.HOME, process.env)'", "cat .env.example", "npm test"])
    assert.equal(claveQueToca(cmd), null, cmd);
});

test("un filtro detrás de una tubería no convierte una lectura o una búsqueda en «corre»", () => {
  assert.equal(queHaceComando("cat a.ts | cut -c1-80").que, "lee");
  assert.equal(queHaceComando("grep -n x a.ts | sort | uniq -c").que, "busca");
  assert.equal(queHaceComando("ls src | tr '\\n' ' ' | column -t").que, "lee");
  assert.equal(queHaceComando("cat a.ts | sed s/a/b/").que, "lee");
  assert.equal(queHaceComando("npm test | sort").que, "corre");
  assert.equal(queHaceComando("sort a.txt").que, "corre");
  assert.equal(queHaceComando("cat a | sort > b").que, "corre");
});
