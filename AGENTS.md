# Trama

App de escritorio para manejar los workers de `pa`. Traspaso completo: `motor/docs/traspaso.md`.
Leé las reglas completas del área según la tabla de abajo.

## Cómo se trabaja

- **Idioma:** todo en español rioplatense (código comentado en español, interfaz es + en).
- **Accesibilidad:** ningún estado puede depender sólo del rojo o el verde: siempre con palabra o ícono.
- **CSS:** sólo con los tokens que ya existen (`app/src/tokens.css`). Textos en `app/src/i18n/es.ts` y `en.ts`, con las
mismas claves y las mismas `{variables}`.
- **Claves y secretos:** nunca se pegan ni se loguean. Viven sólo en `~/.config/trama/claves.env`.
- **Windows:** nada de bash, WSL ni Git Bash, ni siquiera de respaldo (ver `motor/docs/port-windows-plan.md`).
- **Linux y Windows:** aplicá cada cambio a las dos plataformas (instalador, servicio, ventana, canales, rutas, binarios).
  Si queda una pendiente, indicá en RESULTADO "FALTA EN <Linux|Windows>: …". Todo canal nuevo de la ventana va también
  en la carcasa nativa (`tests/nucleo.test.ts`).
- **Sin consolas ni programas ajenos en Windows:** todo `spawn`/`execFile`/`fork` lleva `windowsHide: true` (en `app/electron`, `windows/src` y
`motor/**/*.mjs`; lo controla `tests/rutas.test.ts`, con la lista `aPropósito` de excepciones). Y Trama nunca ejecuta `ollama`
en Windows (su cliente puede abrir «Welcome to Ollama»): del servidor sólo se sondea el puerto y se mira `where`.
- **Binarios de terceros en Windows (`agy`, `claude`):** buscalos con `resolverAgy`/`resolverClaude` (PATH, `%USERPROFILE%\.local\bin`, prefijo de npm; puede ser `.exe` o `.cmd`) y lanzalos con `paraLanzar`, nunca `execFile`/`spawn` directo. Para detectar: `hallarAgy`/`hallarClaude` (null si no está); nada de `enPath("agy")` a secas (no ve el prefijo de npm ni `%LOCALAPPDATA%\Programs\Antigravity\bin`). En Linux el resolvedor también mira `/usr/bin/agy`: un test que quiera «agy ausente» inyecta el buscador. Ningún texto de la interfaz nombra Ubuntu ni WSL (la carcasa es siempre nativa). Lo controla `tests/cuentas-windows.test.ts`.
- **Cuentas:** no rotar cuentas de Claude ni de OpenCode para esquivar límites.
- **PR:** no se abren salvo que el dueño lo pida. Sin nombres de modelos de IA en commits ni en PR.
- **CHANGELOG:** cada versión va en `CHANGELOG.md` y `CHANGELOG.en.md` con iguales viñetas y markdown.
- **Publicar:** `scripts/version.sh X.Y.Z` (o `--dry-run`) actualiza versión, lock y CHANGELOG, commitea y taguea sin empujar.
- **Antes de cada commit**, desde `app/`: `npx tsc -p tsconfig.json --noEmit`, `npx tsc -p tsconfig.electron.json --noEmit`,
`npx vite build`, `npm test` (y `npm run test:paridad` si tocás el motor).
- **Chequeo rápido:** desde `app/`, `npm run check:changed` compara contra main (`HEAD~1` en main) y corre tsc, tests y
  paridad afectados (sale 124 si algo se cuelga; completa con `--paridad-completa`). Un test: `node scripts/test.mjs tests/x.test.ts`.

- **Memoria:** las baterías enteras (`npm test`, `check:changed`, `prueba-*.mjs`, `--integrar --tests`) van de a una en la máquina
  (`app/electron/turno.ts`; la integración pasa delante). Un worker que no consigue el turno en 180 s sale 75 sin correr nada: se
  vuelve a lanzar. `pa` mide cada scope (`memoria.tsv`) y reserva según el tipo de corrida (`cli/pa/memoria.ts`, sólo en el TS).
  Las consultas a `opencode` van con `--standalone` (`electron/opencode-consulta.ts`); las pruebas ven uno falso (`scripts/falsos/`).

- **Motor congelado:** el `pa` de bash (`motor/bin/pa`) y el `reparto` de python (`motor/bin/reparto`) están congelados
  desde 2026-11-10: sin funciones nuevas; corre el TS (`app/electron/cli`). `test:paridad` vale para lo ya portado.
- **Tests:** no esperan por reloj (`esperarHasta` de `app/tests/esperar.ts` o `mock.timers`); una ruta real de Windows
  (`os.tmpdir()`, `path.join`) nunca se mezcla con `plat: "linux"`. La regla entera: `docs/reglas/tests.md`.

- **Advisor de Claude Code (2026-11-15):** la elección vive en la clave `advisor` de `~/.config/trama/modelos.json`, `{ "sonnet": "opus", "opus": "fable" }`
  (familia del modelo principal → familia del asesor; sólo asesores de una familia más fuerte: haiku < sonnet < opus < fable; sin la clave no hay asesor).
  Trama la lee al abrir un líder de Claude y pasa `--advisor <familia>` (`electron/advisor.ts`, `asesorDeLider`); `pa` puede leer la misma clave para sus workers.
  Sólo anda si no hay `DISABLE_TELEMETRY`, `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` ni `CLAUDE_CODE_DISABLE_ADVISOR_TOOL` (entorno o `env` de `~/.claude/settings.json`) y con la API de Anthropic; si no, no se pasa.

## Segunda opinión sobre un plan (2026-11-15)

- **«Revisar con otro modelo»** (`app/electron/revision-plan.ts`; lo puro, que comparte la ventana, en `revision-plan-texto.ts`: sin imports de Node): en el plan de un líder (`PedidoPermiso`, `app/src/hilo/Lider.tsx`) el botón abre `SeguirCon` con `de="revisar"` (default Gemini Neon). El main corre al revisor de una sola vez por suscripción (`correrRevisor`: `claude -p` sólo con Read/Grep/Glob, `codex exec` en sólo lectura, o `agy` en una carpeta vacía; nunca una API key), niega el `ExitPlanMode` pendiente y manda al líder un mensaje que empieza con `[[revision-de-plan modelo=".." nombre=".."]]`: la ventana lo dibuja como `TarjetaRevision` en vez de un globo de la persona (`YoEditable`). Sólo Claude, Gemini o ChatGPT (`codexListo`) no desactivados en Ajustes (`revisoresPermitidos`, canal `lider:revisores`). Si el revisor falla, el plan sigue pendiente. Lo cubre `tests/revision-plan.test.ts`. Debate: `docs/modo-debate-diseno.md`.

## Si tocás… leé

| Si tocás | Leé |
|---|---|
| `app/src/barra/` | `docs/reglas/barra.md` |
| `app/src/hilo/`, `app/electron/cola.ts`, `app/electron/titulo-estable.ts`, `app/electron/actividad-lider.ts`, `app/electron/carpeta-auto.ts`, `app/electron/reemplazos.ts` | `docs/reglas/lideres.md` |
| `app/tests/`, `app/scripts/test.mjs` | `docs/reglas/tests.md` |
| `app/electron/cli/`, `motor/bin/`, `motor/hooks/` | `docs/reglas/procesos.md`, `docs/reglas/reparto.md`, `docs/reglas/internet-workers.md` |
| `app/src/paneles/LimpiarTablero.tsx`, `app/src/datos/tablero-*.ts`, `app/src/hilo/tablero-dejado.ts` | `docs/reglas/tablero.md` |
| `app/electron/proyectos-borrar.ts`, `app/src/paneles/AjustesLimpieza.tsx` | `docs/reglas/proyectos.md` |
| `app/electron/descubrir.ts`, `app/electron/plugins-claude.ts`, `app/electron/usos-historial.ts` | `docs/reglas/conectores.md` |
| `app/electron/tarea-salida.ts`, `app/src/hilo/Fondo.tsx` | `docs/reglas/fondo.md` |
| capturas, `pantalla`, `app/scripts/captura.sh` | `docs/reglas/pantalla.md` |
| `app/electron/privado/`, `app/electron/privado-*.ts`, `app/src/privado/`, `app/src/paneles/AjustesPrivado.tsx`, `app/scripts/privado-fugas.mjs` | `docs/reglas/privado.md` |
| `reportes/`, `app/electron/reporte-anonimo.ts`, `app/electron/reportes-reglas.ts`, `app/src/barra/Reporte.tsx` | `docs/reglas/reportes.md` |

## Mapa rápido

- `app/`: Electron + React 19 + Vite + TS. Main en `electron/`; IPC en `nucleo.ts`, `preload.cts` y `src/puente.ts`.
  Interfaz en `src/` (barra lateral `barra/`, ajustes `paneles/`, hilos `hilo/`). Tests con `node --test` vía `scripts/test.mjs`.
  Capturas sin ventana: `app/scripts/captura.sh <estado>` (requiere build; estados en `Captura`, `src/modo.ts`).
- `motor/`: `bin/{pa,reparto,tablero,cuentas,trama-estado}`, hooks en `hooks/*.mjs`, runner en `opencode/`.
- `windows/`: carcasa nativa (instalador, servicio, ventana, canales, rutas, binarios).
- CI en `.github/workflows/ci.yml` (`linux` y `windows`).

## Trampas conocidas

- **Wayland en la laptop (2026-11-15):** `ozone-platform-hint=auto` cae en X11 (XWayland, ventana borrosa con escala 1.25) si al proceso le falta `WAYLAND_DISPLAY` y tiene `DISPLAY`. Lo relanza el actualizador o el motor con un entorno sin sesión gráfica. Por eso `app/electron/wayland.ts` exporta el socket `wayland-N` y fuerza `ozone-platform=wayland` (test `wayland-sesion.test.ts`); el lanzador de `scripts/instalar.sh` hace lo mismo. Si tocás uno, tocá el otro.
- **Sesión de agy (2026-12-10):** agy guarda el token de Google en el llavero y, si el llavero tarda 5 s o está bloqueado, usa una hora el archivo `~/.gemini/antigravity-cli/antigravity-oauth-token`; con el login sólo en el llavero, en esa hora pide iniciar sesión de nuevo. `fijarAlmacenAgy` (`app/electron/binario.ts`) pone `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1` si el archivo existe (motor y CLI, no en Windows): la sesión sale siempre del archivo. Test `almacen-agy.test.ts`.
