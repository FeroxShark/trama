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
- **Lo de Claude y Cursor que Grok lee solo** va apagado por entorno (`SIN_COMPAT`: `GROK_{CLAUDE,CURSOR}_{AGENTS,RULES,HOOKS,MCPS,SKILLS}_ENABLED=false`): los hooks de Trama no corren dos veces y las reglas llegan una sola vez, en el pedido que arma `pa`. Excepción conocida: en Linux Grok lee también el `AGENTS.md` del repo, así que ése llega dos veces (ver «El hook es de la corrida»).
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
  - **La guardia de comandos** (`motor/hooks/grok-guard.mjs`), en todas las herramientas: las reglas de los workers (`guardiasWorker("grok", …)`), `destructive-guard.mjs`, y lo que daña el repo: `rm -r` y `find -delete` afuera del worktree o en `.git`, `git update-ref -d`, `reflog expire`, `gc --prune`. Va con `failClosed`: si no arranca o se cae, no corre.
    - La raíz permitida es el worktree de la corrida, que llega como argumento: el `cwd` o el `working_directory` del comando no la cambian. Algo entero en `/tmp`, con la ruta escrita, se puede borrar. `~` es la casa, y `~usuario` y `$HOME` cuentan como afuera. Vaciar la raíz (`rm -r *`, `find . -delete` sin filtro) se frena como `rm -r .`.
    - Mira adentro de `bash -c` (y `sh`, `zsh`…), `eval`, `env -S`, `$(…)` y los heredocs. Lo que ahí no se puede leer (`bash -c "$X"`, `curl … | sh`) se niega.
    - Sólo pasan las herramientas de su lista (`DE_CLAUDE`). `monitor` y un MCP que trae un comando se revisan como la terminal.
  - **Reglas `--deny`** con las formas literales más comunes, por si el hook no cargó. Son prefijos: no ven otras formas.
  - Límite: un programa propio (`python -c …`) que escriba en ese `.git` no lo frena nadie, igual que en Codex y OpenCode.
- **El hook es de la corrida, no de la persona** (`ponerGuardia`): `pa` lo escribe en `<worktree>/.grok/hooks/trama-guardia-<pid>-<id>.json` y lo saca al terminar. En `~/.grok/hooks` no queda nada. Cada corrida tiene su archivo, git no los ve (un `.gitignore` al lado o, si el repo ya trae el suyo, una línea que queda en `.git/info/exclude`) y los de un `pa` que murió se barren en la siguiente.
  - Grok lo lee por `GROK_FOLDER_TRUST=0` en el entorno de esa corrida. Lo respalda su documentación (`~/.grok/docs/user-guide/10-hooks.md`, «Trusting a project»): «disabling folder-trust (`GROK_FOLDER_TRUST=0` …) ungates those surfaces together». `--trust` no va, porque anota la carpeta en `trusted_folders.toml`.
  - Efecto: en esa corrida también se cargan los hooks, MCP, skills y `AGENTS.md` propios del repo, todo adentro del encierro (con `--leer`, los MCP siguen negados). El `AGENTS.md` llega dos veces: `pa` lo sigue mandando, por si Grok no lo leyó.
  - Con `--aca` o `--leer` la carpeta es la de la persona. Si abre Grok ahí mientras tanto, un `/bin/sh` sale con 0 sin `PA_WORKER`, antes de llamar a node.
  - Grok no lee hooks de proyecto en la carpeta personal, en `/` ni en `/tmp` (`sinHooksDeProyecto`): ahí no se lanza para escribir, y con `--leer` va sin guardia, porque el perfil ya deja todo en sólo lectura.
  - Límite: si un administrador fija `[folder_trust] enabled = true` en `requirements.toml`, la variable no vale y la guardia no corre. Quedan el encierro y las reglas `--deny`.
  - Descartado: un `GROK_HOME` propio con un enlace a la sesión. El perfil sólo deja escribir en `$GROK_HOME`, así que Grok no podría guardar la sesión renovada; y darle permiso sobre `~/.grok` se lo daría también a los comandos del worker.
- **Las herramientas van por lista de lo permitido** (`--tools`): leer, buscar, editar, terminal, `monitor`, internet y tareas. Sin subagentes, workflows (`GROK_WORKFLOWS=0`) ni tareas programadas, que correrían cosas por su cuenta.

**Windows: no hay aislamiento de disco, así que Grok no tiene terminal.** Nada garantiza qué toca un comando: las reglas son prefijos literales y un hook se puede apagar.

- `--deny Bash`, `--deny MCPTool` y las herramientas que corren comandos quitadas (también `monitor`, que además no está en `--tools`). Lee, busca y edita archivos; no corre pruebas ni commitea. Lo hace `pa` al terminar, salvo con `--aca`, y el pedido dice cuál de las dos. `pa` lo avisa al lanzar y el pedido se lo dice al worker.
- `--sandbox workspace --permission-mode dontAsk`, con un `--allow` por herramienta. `Edit` y `Write` quedan en las carpetas del perfil.
- **Secretos, todos:** primero los patrones por nombre (`**/.env`, `**/*.env`, `**/.secretos/**`…) y después una regla por cada uno de los demás de `tapados`. Si no entran en la línea de comandos de Windows (`noEntraEnWindows`), no se lanza y se dice.
- **`--leer` no se ofrece con Grok en Windows**: `pa` sale 2 y `reparto` no lo elige para leer.

**Límites conocidos, en las dos:** `auth.json` de Grok no se puede tapar en el perfil (el mismo proceso lo necesita), así que lo cubre la regla `--deny Read(<casa>/auth*)`, que frena la herramienta de leer y los comandos que Grok reconoce, no cualquier programa. Un secreto que aparece a mitad de la corrida no queda tapado.

## Llamada, salida e hilo

- Pedido por stdin (`-p -`), `--cwd <rutaTrabajo>`, `--no-memory --no-plan --no-subagents`, `--max-turns <N>`, `--disable-web-search` si `web === false`, y los shims de git y cargo en el `PATH`. En Linux, al escribir, `--always-approve`: el límite es el perfil.
- **Sesión:** `-s <uuid>` nuevo por corrida (es el `.sid`) y `-r <uuid>` para `--seguir`. Grok no deja crear dos con el mismo id: una corrida relanzada estrena uno. Al pasar de Claude a Grok, o al revés, la conversación no se retoma: el otro no la tiene.
- **Sin turnos** (`error_max_turns`): el cierre (`Lanzamiento.cierre`) retoma la misma sesión con `CIERRE_TAREA` y su tope corto, y su salida va atrás de la que ya está. Si Grok no dijo qué sesión era, no se relanza.
- **`--seguir` de una sesión que no existe** (murió antes de crearla): arranca una nueva en la misma rama y lo avisa (`grokSinConversacion`). Como no vio la conversación, recibe el pedido nuevo y también la tarea original (el `.hilo` de la corrida que abrió la rama).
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

## La ventana: conectar y elegirlo para workers

- **Estados** (`sondearGrok`, `electron/cuentas.ts`): sin instalar, sin sesión, conectado, y «no contesta» (el programa falla o se cuelga). Sin `auth.json` no se lanza nada; con él vale el veredicto de `grok-sesion.json` y, si venció, se corre `grok models`, uno a la vez. Si tarda más que los otros proveedores, no los demora: sale lo último que se supo.
- **Conectar** (`electron/grok-login.ts`, `src/paneles/ConectarGrok.tsx`): `grok login --device-code`, un solo login a la vez, 15 minutos si el programa no dice cuánto. El código vive en memoria: no se guarda ni se loguea, y el aviso `grok:cambio` lleva sólo la fase. El enlace sale sólo si es https de `x.ai` o `grok.com` (`grok-enlace.ts`, la misma regla en el main y en la ventana); uno ajeno no se muestra y se sigue esperando el oficial hasta el plazo. Cancelar, vencer y salir de Trama matan el árbol del programa.
- **Quién puede:** los canales `grok:*` son `ventana-menos-local`: por la tailnet no existen, como `cuentas:login`; el navegador del modo local (la carcasa de Windows) sí. En el celular la fila dice que se hace desde la PC.
- **Desconectar:** `grok logout`. **Instalar:** sólo el enlace oficial; Trama nunca corre el instalador.
- **Datos para entrenar:** la pieza `DatosEntrenar` con lo de `src/datos/proveedores.ts`. Nunca se dice «comprobado».
- **Elegirlo:** en los tipos de tarea (un id por esfuerzo, `modelosDeGrok`), en «Modelos para workers» y en el chat. Nunca en el orquestador (`validarEleccion` lo rechaza). Sin sesión no se ofrece y la pantalla dice por qué.
- **Pruebas y capturas:** `scripts/grok-falso.mjs` y las variantes `cupos-grok-*`. Nunca el `grok` de verdad.

## El chat (un líder con Grok)

- **Por ACP (`grok agent stdio`) y no con `-p` por turno:** con `-p` los permisos no se pueden preguntar ni contestar desde la ventana, sólo quedaría aprobar todo o negar todo. ACP los pide uno por uno, deja cortar un turno y retomar la sesión. Lo corre el mismo puente que dsh y OpenCode (`electron/dsh-puente.ts`); lo propio de Grok está en `electron/grok-lider.ts`.
- **Modelo:** `grok:<modelo>` con el esfuerzo aparte (el id de los workers lo lleva pegado; `normalizar` lo separa). En el selector salen los de la cuenta (`grokSinLanzar`, sin correr nada); sin conectar, uno solo que lleva a Plan y cupos.
- **Permisos:** Grok va siempre en su modo de preguntar y el modo del chat lo aplica Trama al contestar (`decidirGrok`). Orden: lo que no se entiende se niega, el candado de secretos (`esSecreto`), el modo plan, la guardia (`grok-guard.mjs lider`, que corre `destructive-guard.mjs`) y recién ahí el modo. Valen los cuatro: preguntar, aceptar ediciones (sólo dentro de la carpeta), plan y sin preguntar.
- **No arranca con permisos dados por adelantado** (`grok-permisos.ts`): se lanza con `--permission-mode default`, y si la configuración de Grok o la de Claude trae «aprobar todo», un `allow` que no sea de sólo leer (`WebFetch(domain:…)` pasa sólo si es de la persona, no de un archivo del repo), «siempre» guardados del proyecto, o un archivo o carpeta que no se entiende o no se puede leer, el chat termina con el motivo. Los modos y bloques de permisos se buscan a cualquier profundidad (`version_overrides`, `experiments`, `campaigns`), y una forma desconocida también frena. Con `[claude_compat] imported = true` los `allow` de Claude ya no cuentan.
- **Windows:** la terminal es PowerShell, y la guardia la juzga con las reglas de PowerShell.
- **Nunca se contesta «siempre»** (`soloUnaVez`): Grok lo guardaría en la carpeta de la persona. Tampoco se pasa `--always-approve`.
- **Modo plan:** relanza Grok con `--deny Edit` y retoma la misma sesión. Los comandos que Grok pide se preguntan, también si se entró desde «sin preguntar» (en los chats de Grok `lider.ts` no usa el modo anterior). Los que Grok da por de sólo leer (y `mkdir` y `touch` sueltos, guía 22) no llegan a preguntarse.
- **Leer no pide permiso:** ahí el candado son las reglas `--deny Read(...)` de `reglasSecretosGrok`, que salen de la misma lista que `esSecreto` y `clavesMovidas` (`archivos-secretos.ts`). Un secreto nuevo se agrega allá, con su patrón. Lo que cae en la casa va también con `~/`. En Linux cada patrón va además sin distinguir mayúsculas (`[eE]`, clases que la guía admite; sin comprobar con cuenta). **En Windows no:** no entran holgadas en la línea de comandos, y no está comprobado si Grok distingue mayúsculas ahí.
- **Segunda barrera:** la guardia va además como hook de un plugin de Trama (`--plugin-dir`, en el estado de Trama), para lo que Grok corre sin preguntar. Trama no escribe en `~/.grok`.
- **Apagado:** subagentes, workflows y memoria de Grok, porque trabajarían sin que Trama los vea. Los conectores de Trama sí le llegan.
- **Lo que no se puede asegurar:** lo que la persona permita «siempre» desde el `grok` de la terminal con el chat ya abierto no se pregunta, y si la carpeta no está marcada como de confianza en Grok, el hook del plugin puede no correr. No se usa `GROK_FOLDER_TRUST=0`: cargaría los hooks y MCP del repo. El líder tampoco lleva sandbox: taparía las credenciales que `pa` necesita para delegar. Y Grok sólo se entera de que se negó algo, no del motivo: ése lo muestra la ventana.
- **Retomar:** `session/resume`, o `session/load` si no lo sabe (lo que reenvía no se vuelve a mostrar). Sólo si Grok dice que la sesión no existe se abre otra con lo hablado; sin sesión iniciada, sin cupo o sin red no se tira.
- **Pruebas y capturas:** `tests/grok-chat.test.ts` con `scripts/grok-acp-falso.mjs` (lo abre `grok-falso.mjs`). `HILOS_VARIANTE=grok` con `modelo` o `lider-permiso`, y `grok-sin` con `modelo`.
