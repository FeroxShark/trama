# Grok (xAI) en Trama

Reglas del proveedor `grok` (la suscripción de X que incluye Grok y Cursor / Grok Build) a través del programa oficial `grok`.

## Identidad y alcance

- **Id del motor:** `grok`. Identificador de modelo en `pa`, `reparto` y mediciones: `grok:<modelo>-<effort>` (ej. `grok:grok-4.6-high`), igual que `codex:`.
- **Nombre visible:** «Grok» (compañía: xAI). La aclaración «incluye Cursor» va sólo en la ayuda para conectar (`cuentas` y Ajustes).
- **Programa oficial únicamente:** Trama ejecuta sólo el binario oficial `grok` (nunca `agent`, nunca el binario de Cursor, nunca el token por fuera, nunca varias cuentas para esquivar límites).

## Búsqueda del binario y sesión

- **Binario:** `resolverGrok` y `hallarGrok` en `app/electron/binario.ts` (`HILOS_GROK`, `PATH`, `$GROK_HOME/bin`, `~/.grok/bin`, `~/.local/bin`, `/usr/local/bin`; en Windows `%USERPROFILE%\.grok\bin\grok.exe`, `%USERPROFILE%\.local\bin`, prefijo npm; lanzar siempre con `paraLanzar` y `windowsHide: true`). Nunca matchear `agent`.
- **Sesión:** `~/.grok/auth.json` (o `$GROK_HOME/auth.json`). Trama comprueba si existe y no está vacío (`tieneArchivoSesionGrok`) y verifica la sesión con `grok models --no-auto-update` (sin sesión imprime `You are not authenticated.`; con `-p` devuelve un `result` con `is_error: true` y `Not signed in`). **Nunca leer, loguear ni enviar el contenido de `auth.json`.**
- **Conectar:** `grok login --device-code` (sirve sin navegador o desde el celular) o `grok login`. En la cuenta, `/privacy` apaga el uso de datos para entrenamiento.

## Plata y modelos permitidos

- **Jamás usar clave de API:** `XAI_API_KEY` se borra siempre del entorno del worker y de las consultas (`entorno-worker.ts`, `llamada.ts`, `grok-modelos.ts`), y se fija `GROK_DISABLE_API_KEY_AUTH=true`.
- **Catálogo dinámico:** los modelos salen de `grok models` con caché en disco (TTL 6 h, sin lista fija como única fuente).
- **Sólo `grok-*`:** los modelos de otras compañías listados por Grok se cobran aparte y **nunca** se ofrecen, listan ni lanzan.

## Privacidad y compatibilidad con Claude/Cursor

- En toda llamada de `grok` se pasan `--no-auto-update`, `GROK_DISABLE_AUTOUPDATER=1`, `GROK_TELEMETRY_ENABLED=0`, `GROK_TELEMETRY_TRACE_UPLOAD=0`, `DISABLE_TELEMETRY=1`, `DISABLE_ERROR_REPORTING=1`.
- Para evitar instrucciones duplicadas y hooks disparados dos veces (`compat.claude.*` y `compat.cursor.*`), los workers corren con `GROK_CLAUDE_{AGENTS,RULES,HOOKS,MCPS,SKILLS}_ENABLED=false` y `GROK_CURSOR_{AGENTS,RULES,HOOKS,MCPS,SKILLS}_ENABLED=false`. Los hooks de Grok fallan abiertos: Trama no depende de ellos para seguridad.
- El candado de secretos (`motores/privacidad.ts`, destino `"xAI"`) y el encierro de credenciales (`encierro.ts`) valen igual que en los otros motores ajenos.

## Modo escritura, `--leer`, salida e hilo

- **Escritura:** `--always-approve --sandbox off`, prompt por stdin (`-p -`), `--cwd <rutaTrabajo>`, `--no-memory --no-plan --no-subagents --no-wait-for-background`, `--max-turns <N>`, `-r <id>` para `--seguir`, `--disable-web-search` si `web === false`, más `--deny` contra `sudo` y comandos destructivos de git, y los shims de git/cargo en `PATH` (`conShims`).
- **Sólo lectura (`--leer`):** `--permission-mode dontAsk`, `--disallowed-tools write,search_replace,StrReplace,EditNotebook,Delete`, `--deny Edit --deny Write --deny "Bash(sudo *)" --deny "Bash(mkdir*)" --deny "Bash(touch*)"`, y en Linux/macOS además `--sandbox read-only` (aislamiento de escritura por kernel). En Windows, Grok no ofrece aislamiento de filesystem en su sandbox y cualquier perfil distinto de `off` desactiva `always-approve`, por eso `--leer` se apoya en `dontAsk` + herramientas/reglas denegadas.
- **Salida e hilo:** `--output-format streaming-messages-json` coincide casi del todo con el `stream-json` de Claude (`system/init`, `assistant`, `user`, `result`); se reusan los lectores de Claude (`hilo-stream.ts`, `workers-formato.ts`), cubriendo campos ausentes (`result` vacío en `error_during_execution` donde el texto viene en `errors[]`, `total_cost_usd` siempre `0` por suscripción).

## Cupo y `reparto`

- **Sin lectura de cupo:** `grok usage` no muestra el uso del plan en modo CLI. Se marca «sin lectura» y se usa hasta que responda con error de límite (`cupo-grok.ts`), momento en el que queda agotado en `reparto` hasta la hora que indique (o 1 h por defecto) y el trabajo pasa al siguiente candidato.
- **`reparto`:** sin sesión de Grok, no entra a `reparto` y no cambia nada de la selección existente. Con sesión, usa los datos de Artificial Analysis (`motor/datos/aa-foto.json`); si falta el modelo exacto (ej. `grok-4.6` cuando AA sólo tiene `grok-4.7`), estima hacia abajo desde el modelo Grok más cercano y lo dice en `motivo`. Regla de prudencia: sin historial propio (`medicion.tsv`: ≥ 5 corridas con ≥ 50 % ok en ese tipo), sólo entra en `lectura` y `mecanico`; con `-m` corre en cualquier tipo.

## API que exporta la parte 1 para la parte 2

- `hallarGrok()` (`app/electron/binario.ts`, re-exportada en `app/electron/grok.ts`)
- `grokListo()` (`app/electron/cli/grok-modelos.ts`, re-exportada en `app/electron/grok.ts`)
- `modelosGrok()` (`app/electron/cli/grok-modelos.ts`, re-exportada en `app/electron/grok.ts`)
- `armarGrok(...)` (`app/electron/cli/pa/motores/llamada.ts`, re-exportada en `app/electron/grok.ts`)
