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
- **Lo de Claude y Cursor que Grok lee solo** va apagado por entorno (`SIN_COMPAT`: `GROK_{CLAUDE,CURSOR}_{AGENTS,RULES,HOOKS,MCPS,SKILLS}_ENABLED=false`): los hooks de Trama no corren dos veces y las reglas llegan una sola vez, en el pedido que arma `pa`. Excepción conocida: el `AGENTS.md` propio de Grok se lee sólo en una carpeta que la persona marcó de confianza; los worktrees no lo son, pero con `--aca` en una carpeta de confianza llega dos veces.
- El candado de secretos (`motores/privacidad.ts`, destino `"xAI"`) y el encierro de credenciales (`encierro.ts`) valen igual que en los otros motores ajenos.

## Qué encierra al worker

Un hook de Grok se puede apagar desde el mismo Grok, así que ninguna de estas garantías depende de uno. Todo sale de `armarGrok` y `prepararPerfil` (`motores/grok.ts`); si el encierro no se puede armar, la corrida no se lanza.

**Linux: lo garantiza el kernel.** `pa` escribe un perfil propio en `$GROK_HOME/sandbox.toml` y lanza con `--sandbox <perfil>`. Grok aplica Landlock y bubblewrap a todo su proceso, o no arranca.

- **Escribir** (`extends = "workspace"`): sólo el worktree, lo que git necesita de ese worktree, `~/.grok`, `/tmp` y los cachés de npm y cargo. El árbol principal queda de sólo lectura. bubblewrap prende `no_new_privs`: `sudo` no eleva.
- **`--leer`** (`extends = "read-only"`, `workspace_write = false`): no escribe en el proyecto. Si la carpeta igual quedara escribible (un proyecto dentro de `/tmp`), Grok se niega a arrancar. Landlock no cubre permisos ni fechas de archivos, por eso además van `dontAsk`, las herramientas de escribir quitadas y `mkdir`, `touch` y los MCP negados.
- **Secretos** (`deny`): los de `tapados` (encierro.ts) que existen al arrancar. Los comodines los resuelve `pa`: con uno sobre la carpeta personal Grok recorre todo y no arranca.
- **Nombre del perfil:** `trama-{leer|escribir}-<hash de la carpeta>`. Grok lo guarda con la sesión y al retomarla exige el mismo, por eso es estable y `--seguir` no puede pasar de leer a escribir. Va entre marcas `# >>> trama` / `# <<< trama`; lo de la persona no se toca y los de carpetas que ya no están se sacan solos.
- **Hace falta `bwrap`, y que ande.** El chequeo lo prueba (`faltaParaEncierro`): si falta o el sistema no lo deja, la corrida pasa a otro candidato.
- **Una ruta con `[`, `*`, `{` o `\`** (`app/[id]/.env`) va al perfil con `?` en esos lugares: en `deny` son siempre comodines, o no dejan arrancar.
- **El `.git` común queda escribible** (objetos y ramas), porque sin él no se puede commitear. Ahí el kernel no alcanza y van dos frenos más:
  - **La guardia de comandos** (`motor/hooks/grok-guard.mjs`, la pone `ponerGuardia` en `$GROK_HOME/hooks/trama-guardia.json`): las reglas de los workers (`guardiasWorker("grok", …)`), `destructive-guard.mjs`, y lo que daña el repo: `rm -r` y `find -delete` afuera del worktree o en `.git`, `git update-ref -d`, `reflog expire`, `gc --prune`. Va con `failClosed`: si no arranca o se cae, el comando no corre.
  - **Reglas `--deny`** con las formas literales más comunes, por si el hook no cargó. Son prefijos: no ven otras formas.
  - Límite: un programa propio (`python -c …`) que escriba en ese `.git` no lo frena nadie, igual que en Codex y OpenCode.
- **El hook es global**, porque `grok -p` no acepta uno por corrida. En las sesiones de la persona (sin `PA_WORKER`) sale sin mirar nada. Efecto conocido: con un hook puesto, el Grok interactivo pregunta una vez por carpeta si es de confianza.

**Windows: no hay aislamiento de disco, así que Grok no tiene terminal.** Nada garantiza qué toca un comando: las reglas son prefijos literales y un hook se puede apagar.

- `--deny Bash`, `--deny MCPTool` y las herramientas de terminal quitadas. Lee, busca y edita archivos; no corre pruebas ni commitea (lo hace `pa` al terminar). `pa` lo avisa al lanzar y el pedido se lo dice al worker.
- `--sandbox workspace --permission-mode dontAsk`, con un `--allow` por herramienta. `Edit` y `Write` quedan en las carpetas del perfil.
- **Secretos, todos:** primero los patrones por nombre (`**/.env`, `**/*.env`, `**/.secretos/**`…) y después una regla por cada uno de los demás de `tapados`. Si no entran en la línea de comandos de Windows (`noEntraEnWindows`), no se lanza y se dice.
- **`--leer` no se ofrece con Grok en Windows**: `pa` sale 2 y `reparto` no lo elige para leer.

**Límites conocidos, en las dos:** `auth.json` de Grok no se puede tapar en el perfil (el mismo proceso lo necesita), así que lo cubre la regla `--deny Read(<casa>/auth*)`, que frena la herramienta de leer y los comandos que Grok reconoce, no cualquier programa. Un secreto que aparece a mitad de la corrida no queda tapado.

## Llamada, salida e hilo

- Pedido por stdin (`-p -`), `--cwd <rutaTrabajo>`, `--no-memory --no-plan --no-subagents`, `--max-turns <N>`, `--disable-web-search` si `web === false`, y los shims de git y cargo en el `PATH`. En Linux, al escribir, `--always-approve`: el límite es el perfil.
- **Sesión:** `-s <uuid>` nuevo por corrida (es el `.sid`) y `-r <uuid>` para `--seguir`. Grok no deja crear dos con el mismo id: una corrida relanzada estrena uno. Al pasar de Claude a Grok, o al revés, la conversación no se retoma: el otro no la tiene.
- **Sin turnos** (`error_max_turns`): el cierre (`Lanzamiento.cierre`) retoma la misma sesión con `CIERRE_TAREA` y su tope corto, y su salida va atrás de la que ya está. Si Grok no dijo qué sesión era, no se relanza.
- **`--seguir` de una sesión que no existe** (murió antes de crearla): arranca una nueva en la misma rama y lo avisa (`grokSinConversacion`).
- **Salida:** `--output-format streaming-messages-json` es casi el `stream-json` de Claude, y se lee con lo mismo (`hilo-stream.ts`, `workers-formato.ts`). `grokAJson` cubre lo distinto: en un error el texto viene en `errors[]`, `total_cost_usd` va en 0 y un proceso que muere antes no deja `result`.

## Cupo y `reparto`

- **Sin lectura de cupo:** `grok usage` dice el uso del plan, pero en modo comando a veces contesta que no puede, y su formato no está documentado. Hasta verlo con una sesión no se lee: sale «sin lectura» y se usa hasta que corte (`cupo-grok.ts`). El corte se lee del error del programa (`errorDeGrok`: `errors[]` o stderr), nunca de lo que escribió el worker. Ahí `grok` queda agotado hasta la hora que diga (o 1 h) y el trabajo pasa al siguiente candidato.
- **¿Hay sesión?** Sin `auth.json` no se lanza nada. Con él, `reparto` usa lo último que contestó `grok models` (`grok-sesion.json`, vale 10 minutos o hasta que `auth.json` cambie). Sólo la primera vez lo espera, hasta 4 s; después vuelve a preguntar mientras lee los otros cupos. Si no contesta, eso queda anotado un minuto y `cuentas` dice «sesión sin verificar». `REPARTO_GROK=0` lo apaga.
- **Sin sesión `reparto` no cambia en nada**: ni lo que elige ni lo que muestra.
- **Calidad:** la de Artificial Analysis. Un modelo sin medir toma la del Grok anterior más cercano y lo dice en el motivo. Nunca la de uno más nuevo: si no hay anterior queda como estimada, que no se elige sola para código.
- **Prudencia:** sin historial propio (5 corridas o más con 50 % ok en ese tipo) entra sólo en `lectura` y `mecanico`, en cualquier perfil. Vuelve si no queda nadie más. Con `-m` corre lo que sea.

## API que exporta la parte 1 para la parte 2

- `hallarGrok()` (`app/electron/binario.ts`, re-exportada en `app/electron/grok.ts`)
- `grokListo()` (`app/electron/cli/grok-modelos.ts`, re-exportada en `app/electron/grok.ts`)
- `modelosGrok()` (`app/electron/cli/grok-modelos.ts`, re-exportada en `app/electron/grok.ts`)
- `armarGrok(...)` y `prepararPerfil(...)`, que en Linux va antes y le da el `perfil` (`app/electron/cli/pa/motores/grok.ts`, re-exportada en `app/electron/grok.ts`)
