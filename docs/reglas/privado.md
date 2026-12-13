# Reglas: Privado

Sección de trabajo privado: una carpeta cifrada (bóveda) atendida sólo por modelos locales (sin nube). La idea que manda es
**que no pueda filtrarse por construcción**; cada regla de abajo cierra una fuga concreta. La única salida hacia una nube es «Consultar a Claude», apagada por defecto y con el toque de la persona en cada envío. Sólo existe en la ventana
Electron de Linux. FALTA EN Windows: responde «no disponible».

## Qué protege y qué no

- Protege de accidentes: otro líder, un worker, un capturador de pantalla, un registro o un historial.
- No protege de un agente que entra adrede con el mismo usuario (puede buscar `/proc/<pid>/root`).
- La frase no se guarda. Sin frase ni clave de rescate se pierde todo.

## Candado para los agentes

- `motor/hooks/privado-guard.mjs` (una sola regla para todos) niega `/proc/<pid>/root` y `cwd`, `nsenter` y la ruta del
  montaje (`~/.local/share/trama/boveda`) en Bash, Read, Grep y Glob; con la bandera `privado-visible`, además las
  capturas (`grim`, `obs`, `import`, `ffmpeg -f x11grab`…). Mensaje: «Privado: fuera del alcance de los agentes».
- Lo cargan `destructive-guard` (.mjs y .sh; líderes y terminales de Claude), `guardias-worker.mjs` (workers, y también
  Codex que no es worker) y, por ellos, agy y los workers de OpenCode. **No** lo llevan los líderes de OpenCode ni de DSH.
- El guard se registra con matcher `Bash|Read|Grep|Glob` (`matcherGuard` y el jq de `instalar-producto.sh`): una instalación
  vieja lo amplía al reinstalar.
- Es contra accidentes: mira el texto del pedido. Lo cubre `tests/privado-candado.test.ts`.

## Dónde vive cada cosa

- `app/electron/privado/`: bóveda (`gocryptfs`), guardián (`unshare -Urmnp --fork`), relevo de red, lanzador (`nsenter` +
  `bwrap`), sesión del chat, bloqueo, pantalla, registro. Lo que arma argv y entorno es puro (`lanzador.ts`).
- `app/electron/privado-canales.ts`, `privado-modelo.ts`, `privado-ventana.ts`, `privado-dictado.ts`: lo que necesita
  `electron`, `locales.ts` o `cli/`. Va fuera de la carpeta por la frontera de imports.
- `app/src/privado/`: vista propia y mínima. `app/src/paneles/AjustesPrivado.tsx`: su sección en Ajustes.
- `app/scripts/privado-fugas.mjs`: busca un canario fuera de la bóveda sin mostrar lo que encuentra.

## Fronteras (las controlan tests)

- **Imports** (`tests/privado-frontera.test.ts`, también transitivos): `electron/privado/` no importa `electron`, `nucleo`,
  `log`, `bitacora`, `lider`, `remoto*`, `motor*`, `maquinas`, `locales`, `pa`, `titulo-chat`, `puntos`, `proyectos-auto`,
  `contexto-local` ni nada de `cli/`. `src/privado/` no importa `volver.ts`, `datos/fuente.ts`, `puente.ts` ni `hilo/`
  (salvo `hilo/markdown.ts` e `hilo/dictado.ts`).
- **Texto prohibido en `src/privado/`**, comentarios incluidos: `localStorage`, `sessionStorage`, `indexedDB`,
  `document.cookie`, `window.trama`, `console.`. El borrador, la cola y el scroll van en memoria o en la bóveda.
- **Canales** (`tests/privado-contrato.test.ts`): todo `privado:*` es de la ventana y se atiende sólo en `ipcMain`. Nunca
  pasa por `nucleo.difundir()`, `remoto.ts`, `motor.sock`, `maquinas.ts` ni `mcp-trama`.
- **La única costura** con el resto de la app es `electron/privado/estado.ts` (¿hay una bóveda abierta?, pedir bloqueo).

## El encierro del modelo

- El guardián se lanza con `process.execPath` y `ELECTRON_RUN_AS_NODE=1` (anda desde el `asar`). Si la ventana muere, el
  EOF de su pipe lo termina y el montaje desaparece. `RLIMIT_CORE=0` (`prlimit --core=1:1`).
- **Dos arneses, los dos sólo con el modelo local (sin nube):** Claude Code (`claude`, `/opt/trama/claude`, herramientas
  `Bash,Read,Edit,Write,Glob,Grep,Skill,ExitPlanMode,AskUserQuestion`) y DeepSeek Harness (`dsh`, vía `dsh-puente.js` + `dsh-cuerpo.ts` en loopback
  para sumar el mismo cuerpo que Claude). El arnés se elige al crear el chat y queda en `registro.json` (los viejos valen
  `claude`).
- **Encierro y lista blanca de sólo lectura:** los dos corren sin UID 0, con entorno armado desde cero (`entornoPrivado`
  / `entornoDshPrivado`, nunca `entornoLocal` ni `process.env`) pasado por el `env` del spawn, nunca por argv. Lista
  blanca de montajes de sólo lectura (`/usr`, `/etc`, `/lib`/`/lib64`/`/bin`/`/sbin` o sus enlaces, `/opt/trama/claude` y,
  para `dsh`, `bindsDsh`: `@deepseek-ai/dsh` → `/opt/trama/dsh`, `dist-electron` → `/opt/trama/app/dist-electron` y
  `package.json` → `/opt/trama/app/package.json`, rechazando `/run`, `/var/run`, `/proc`, `/sys`, `/dev`, `/tmp` y el
  montaje de la bóveda). `--tmpfs` en `/tmp`, `/run` y `/home`; **nunca `--ro-bind / /`** (dejaría conectables
  `motor.sock`, D-Bus, Wayland y `ssh-agent`). La bóveda (`/boveda`) es lo único escribible. `--new-session` le saca la
  terminal de control (sin eso, TIOCSTI escribe en la terminal de quien abrió Trama).
- **Telemetría y web:** telemetría apagada en los dos (`DISABLE_TELEMETRY`, `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC`,
  `DISABLE_AUTOUPDATER`; en `dsh` además `DSH_TELEMETRY_DISABLED=1`, que un `cordis.patch.yml` de la bóveda no puede
  revertir, y `NO_PROXY=127.0.0.1,localhost`). En `dsh`, `web_fetch` está prendida (proveedor `http`, va directo al sitio)
  y `web_search` apagada (`search: false`, `web-search-deepseek` y `web-deepseek-api` desactivados porque usan la nube de
  DeepSeek).
- **Red y DNS:** internet por `pasta` (`red.ts`, sólo IPv4 en `198.18.0.0/24`, `--map-host-loopback none`, sin reenvío
  de puertos). Adentro del guardián se prohíben LAN (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`), enlace local
  (`169.254.0.0/16`), CGNAT/Tailscale (`100.64.0.0/10`), reservadas y multicast (`224.0.0.0/4`, `240.0.0.0/4`), y el
  loopback del host no se alcanza. Al modelo local (`llama-server`) se llega sólo por el relevo (loopback del namespace →
  socket unix → `127.0.0.1`). El DNS va por un `resolv.conf` fuera de la bóveda (`$XDG_RUNTIME_DIR/trama/privado-resolv.conf`)
  montado en sólo lectura sobre el destino real de `/etc/resolv.conf` (`destinoResolv`), calculado en cada lanzamiento;
  sin destino montable (o fuera de `/etc/`, `/usr/`, `/run/`), arranca sin DNS.
- **Skills, plugins y MCP:** viven en `/boveda/estado` (`estado/claude/{skills,plugins,mcp.json}` y
  `estado/dsh/mcp.json`). Claude corre sin `--bare`, con `--setting-sources user` (`CLAUDE_CONFIG_DIR=/boveda/estado/claude`),
  `--plugin-dir /boveda/estado/claude/plugins` y `--mcp-config /boveda/estado/claude/mcp.json` + `--strict-mcp-config`;
  las skills y ajustes de `.claude` de un proyecto no se cargan. Si `estado/claude/mcp.json` está roto (`validarMcpJson`,
  sin seguir enlaces), el turno va sin MCP (`sinMcpConfig`) y avisa en el chat; en `dsh`, el puente lee
  `estado/dsh/mcp.json` adentro del encierro y si falla sigue sin MCP.

## Modos, preguntas y effort

- **Los modos son comodidad, no barrera:** el agente puede escribir `/boveda/estado/claude/settings.json` (se carga con
  `--setting-sources user`) y darse permisos o sumar hooks. La barrera es el encierro.
- Por chat, en `registro.json`: `modo` (`default` pedir aprobación, `acceptEdits`, `plan`, `bypassPermissions` automático,
  el de siempre), `modoPrevio` (sólo en plan) y `effort`. Un valor raro se olvida. Sólo los chats de Claude Code tienen
  modos: `dsh` no muestra el chip.
- `claude` corre siempre con `--permission-prompt-tool stdio` y suma `ExitPlanMode` y `AskUserQuestion`. `sesion.ts`
  contesta solo lo que diga `autoaprueba` (la misma regla que los líderes) y el resto va a la ventana; el pedido vive en
  memoria, nunca en el historial. Aprobar el plan vuelve al modo de antes.
- `useAutoModeDuringPlan: false` en el `--settings` de Privado: sin eso, en plan Claude Code usa el clasificador del modo
  auto, que con un modelo local no corre y niega todo Bash.
- El modo se cambia en vivo (`set_permission_mode`); el effort rige desde el mensaje siguiente, relanzando con `--resume`.
  Los niveles salen de `/props` (`privado:modelo-info`).
- **Retomar:** se usa `--resume` si el chat tiene turnos o si ya existe `estado/claude/projects/*/<id>.jsonl` (leído sin seguir
  enlaces): un primer turno cortado (bloqueo, cierre, caída) deja la sesión guardada y `--session-id` contestaría «already in use».
  Si igual lo contesta por stderr, `sesion.ts` relanza una vez con `--resume` y repite el mensaje.
- **Experiencia de chat propio (`src/privado/`):** herramientas con comando (`Bash`), ruta y diff (`Edit`/`Write`, vía `diferencia.ts`) y salida plegable (`Herramienta.tsx`); razonamiento plegado por defecto y actividad en vivo (`ActividadPrivada.tsx`); cola de mensajes sólo en memoria con «Mandar ya» y quitar (`Cola.tsx`, `cola.ts`, se vacía al bloquear; queda en pausa tras «Parar» o un turno con error); adjuntar varios archivos pegando o arrastrando sobre `privado:adjuntar` con miniaturas locales sólo en RAM (`AdjuntosPrivado.tsx`, `adjuntos.ts`, revocadas al quitar/desmontar/bloquear); renombrar en `registro.json` (`privado:renombrar`) y borrar con confirmación (`FilaChat.tsx`; se lleva el hilo, sus adjuntos y su transcripción); botón «Compactar» junto al contexto (`/compact`, sin tocar el borrador; `envio.ts`); y menú «/» con `/compact`, `/clear`, `/plan` y las skills del `init` de Claude (`MenuBarra.tsx`, `comandos.ts`).

## Interruptor «Internet»

Ajustes > Privado, prendido de fábrica, sólo con la bóveda abierta; se guarda en `.anfitrion/internet.json` (roto vale apagado).

- **Apagado:** el encierro entra a un segundo namespace de red del guardián (`unshare -n`, sólo loopback): sin `pasta`, rutas ni DNS. El modelo llega por `privado-relevo-sinred.sock`, que entiende HTTP (`relevoSinRedAfuera`): sólo deja los pedidos de chat y las lecturas de estado, y niega cualquier URL `http(s)`/`file:` que no sea texto (mensajes, sistema, descripciones) ni argumentos o esquema de una herramienta, porque `llama-server` las baja desde el host. El socket de las consultas a Claude sigue andando. `dsh` va sin `web_fetch` y el prompt dice que no hay internet.
- El guardián sólo sigue si esa red contesta `LISTO`, y antes de cada lanzamiento sin internet se comprueba que su pid siga en el mismo namespace (`sinRedSigue`).
- **Cuándo rige:** desde el próximo lanzamiento (con `--resume`). Al apagarlo sin turno en curso el proceso se baja ya; con uno en curso, al terminar. «Sin internet» (cabecera) sale recién cuando ningún proceso tiene red.
- Prendido queda como antes: ahí el agente puede mandar datos a cualquier sitio público.

## Consultar a Claude (`delegar.ts`)

Apagado por defecto (Ajustes > Privado, con la bóveda abierta). Es la única salida hacia una nube y la impone **el host**:
los permisos de Claude Code no cuentan, el agente puede escribirlos.

- **Recorrido:** la herramienta `consultar_claude` (`delegar-mcp.ts`, un MCP por stdio montado solo, en sólo lectura) →
  socket `$XDG_RUNTIME_DIR/trama/privado-delegar-*.sock` (0600, montado en `/run/trama/delegar.sock`; uno por proceso,
  así que el chat lo fija el host) → filtro (`filtro.ts`) → tarjeta en el chat → con el toque, `claude -p`.
  Una consulta pendiente por chat. Se cae sola al terminar el turno, al cortar la herramienta, al apagar, al bloquear o a
  los 29 minutos.
- **Qué sale:** sólo el texto de la tarjeta, byte a byte como se ve después de editarlo, más una instrucción fija de Trama
  (`SISTEMA`) y lo que Claude Code agrega a cualquier pedido (fecha, sistema operativo, shell, modelo, la ruta de la
  carpeta vacía y los datos de la cuenta). **Anthropic guarda lo enviado 30 días, con el entrenamiento apagado.**
- **Qué no sale:** archivos, adjuntos, el historial del chat, el «para qué», `CLAUDE.md`, ajustes, memoria, skills ni MCP.
- **Cómo corre:** `argvConsulta` (`--tools ""`, `--strict-mcp-config`, `--setting-sources ""`, `--safe-mode`, sin guardar
  la sesión) en una carpeta vacía en `$XDG_RUNTIME_DIR/trama`, con `entornoConsulta` armado desde cero: **nunca**
  `ANTHROPIC_*` ni otras claves (va por la suscripción) y `CLAUDE_CODE_DISABLE_ATTACHMENTS=1` (un `@ruta` no adjunta).
- **Filtro:** secretos (`secretoEn` de Trama más asignaciones cortas, tarjetas, JWT y la clave de rescate), rutas
  privadas, `@menciones`, caracteres invisibles o engañosos, huecos enormes y la lista de palabras. Se corre al llegar
  (se frena sola, sin tarjeta) y otra vez sobre lo editado. Es una segunda red: la primera es que la persona lee.
- **Bóvedas viejas:** si `.anfitrion/` ya traía algo la primera vez que el host la marca (`host`), las consultas quedan apagadas. Los pedidos frenados tienen tope por turno (`TOPE_FRENADOS`).
- **`.anfitrion/`** (dentro de la bóveda): `consultas.json` (interruptor y lista) y `consultas/<chat>.jsonl` (cada
  consulta: texto, modelo, hora y respuesta o rechazo). El encierro la tapa con un `--tmpfs`: el agente no la lee, no
  prende la función ni reescribe el registro. Un `consultas.json` roto vale apagado.
- **dsh** corta una herramienta MCP a los 60 s: a los 50 el MCP contesta «sigue pendiente» y el modelo vuelve a llamar.
  La tarjeta sólo vive mientras dura el turno.
- Lo cubre `tests/privado-delegar.test.ts` (con `claude` falso, y el real contra un servidor falso).

## El modelo local

- `privado-modelo.ts` elige por defecto **Qwen 4 sin censura** (128k, unit `qwen-llama-server-qwen4-sincensura.service`,
  alias `qwen4-sincensura`); si no está, el primer local declarado con todos sus archivos; si no, Qwen 4 (declarado en
  `modelos.json` o, en Linux, con la unit `qwen-llama-server-qwen4.service` instalada).
- **Razonamiento** (`cuerpoLocal` y `effortLocal` en `lider-arma.ts`, enviado a Claude por `CLAUDE_CODE_EXTRA_BODY` y a
  `dsh` por `TRAMA_DSH_CUERPO` + `dsh-cuerpo.ts`): no se relee el razonamiento viejo (`preserve_reasoning: false`,
  `preserve_thinking: false`), se fija tope por respuesta (`reasoning_budget_tokens`: mitad de la salida máxima
  `min(16384, floor(ctx / 4))`), los niveles se leen de `/props` (`chat_template_caps.reasoning_effort_levels`) y
  `medium` se mapea al nivel aceptado más cercano en `minimal < low < medium < high < xhigh < max` (en empate, el mayor).
- Antes de usarlo sondea `/slots`: si contesta 200, expone los prompts de todos los clientes y Privado no lo usa.
- Antes de usarlo le baja el límite de volcado al proceso (`prlimit --pid … --core=1:1`) y lo comprueba en
  `/proc/<pid>/limits`; si no puede, código `volcado`. La unit del modelo debería llevar `LimitCORE=1`, porque un
  reinicio del servicio vuelve al límite de la unit. Por eso la revisión del modelo (`/slots` y volcado) corre antes
  de cada turno, también con el `claude` ya vivo: si falla, el mensaje no se manda.
- Tampoco usa un servidor que guarde los prompts (`anotaPrompts`: `--slot-save-path`, `-v`/`--verbose`, `--log-file`,
  `--log-prompts*`, verbosidad mayor que 3 o sus variables `LLAMA_*`), mirando el `ExecStart` y el `Environment` de la unit
  de Qwen y el argv y el entorno del proceso que escucha. Llega como código `slots`.
- **Precarga y apagado al bloquear:** al abrir la bóveda se carga en segundo plano el modelo elegido; el primer mensaje espera esa misma carga.
  No se precarga con otra unit `qwen-llama-server*` activa o arrancando (`puedePrecargar`): las units se declaran
  `Conflicts=` y la precarga la bajaría; ahí se carga recién con el primer mensaje.
  Si la unit estaba inactiva y la arrancó Privado (en la precarga o con el primer mensaje), queda anotada en el ciclo;
  al cerrar el ciclo (a mano, por inactividad, por tope, al ocultar/cerrar o al salir de Trama), si sigue activa se la
  para con `systemctl --user stop <unit>` (`pararModeloPrivado`) sin esperar a que termine para cerrar la bóveda (los
  errores van al log, nunca a la ventana como fallo de bloqueo). Una unit que ya estaba activa no se toca.
  El estado viaja por `privado:evento` como `{ tipo: "modelo", estado: "cargando"|"listo"|"error", desde }` (ms), y
  `privado:modelo-info` suma `desde` mientras carga.
- Con un turno en curso, `sesion.ts` sondea `/health` cada 3 s (`saludModelo`); tras 3 fallos seguidos (sin respuesta o
  5xx) baja el `claude` y cierra el turno con `modelo-caido`. El turno cuenta, así el siguiente retoma la sesión.
- Sólo URLs de loopback. La carga en frío tarda más de un minuto: no bajar el tope de espera.

- La vista muestra modelo, estado y tokens con `privado:modelo-info` (`infoModeloPrivado`), que sondea `/health`,
  `/v1/models` y `/props` sin cargar nada ni pedir `/slots`. El relevo queda en el puerto con que se abrió la bóveda:
  un modelo que sirve en otro puerto recién anda después de bloquear y abrir.
- El panel derecho en Privado es `src/paneles/ContextoPrivado.tsx` (el de líderes queda montado y escondido).

## Cortes a mano

- Título del chat: `tituloCorto` local, nunca un modelo remoto.
- Con la bóveda abierta: `ventana:captura` y «Reportar un bug» se niegan; `contencion.ts` y `bitacora:escribir` no
  vuelcan mensajes ni stacks de la página.
- Los errores salen como códigos genéricos, sin texto, rutas, URL ni valores.
- Notificaciones y título de ventana: nada del chat. `pa` se niega dentro de la bóveda.
- **Dictar**: `handy --transcribe-file` corre con su `XDG_DATA_HOME` y el WAV en una carpeta de trabajo **fuera de la
  bóveda**: `$XDG_RUNTIME_DIR/trama/privado-dictado-*` (RAM, 0700, creada por el host con `mkdtemp`; el encierro monta un
  `/run` vacío, así que el agente no la ve). Se borra al terminar y al cerrar la bóveda (`limpiarDictados`, que además
  corta el Handy en curso); los restos de una app que se cerró a mitad se barren en el dictado siguiente. Nunca dentro de
  la bóveda: un enlace plantado llevaba al host a borrar o escribir afuera. El dictado normal y el historial real de
  Handy no se tocan.

## Frontera: el host dentro de la bóveda

Adentro manda el agente (y una página puede inyectarle órdenes): cualquier nombre puede ser un enlace, también a mitad
de un recorrido. El host sólo entra por `app/electron/privado/sin-enlaces.ts`:

- `enCarpetaSinEnlaces(raiz, partes, crear, hacer)`: cada componente con `O_DIRECTORY|O_NOFOLLOW`, siguiendo por
  `/proc/self/fd/N`.
- `abrirArchivoSinEnlaces` / `leerArchivoSinEnlaces`: `O_NOFOLLOW|O_NONBLOCK`, sólo archivos regulares y con tope
  (`TOPE_ARCHIVO`, 16 MB: `registro.json` y `mcp.json`). Un historial (`.jsonl`) no tiene tope de tamaño para abrirse:
  `leerColaSinEnlaces` trae las últimas líneas enteras (`TOPE_HISTORIAL`, 32 MB).
- `borrarSinEnlaces` / `borrarArbolSinEnlaces`: borrado recursivo por descriptor. Todo borrado recursivo dentro de la bóveda va
  por acá. Al abrir, `prepararBoveda` borra así `estado/dictado` (donde dictaba hasta 0.3.56).
- Con `crear`, un enlace o archivo donde va una carpeta se renombra a `<nombre>.enlace-<ts>` y se crea la de verdad: la
  bóveda abre igual. Al abrir la arma `prepararBoveda` (`boveda.ts`).
- `apartarSiNoEsArchivo`: lo mismo para `registro.json` (empieza una lista nueva, con `apartado`, y la barra lo avisa
  mientras no haya chats) y para un historial `.jsonl` (arranca otro con una nota en el chat).

`tests/privado-frontera.test.ts` anota cada llamada de `electron/privado*` a `node:fs` (borrar, crear, abrir, leer,
escribir, renombrar, listar, enlazar) como `función › llamada(rutas)`: una nueva falla hasta que se revise y se sume a
`PERMITIDAS`.

## Bloqueo

A los 15 min sin uso (ajustable de 1 a 120), con el botón, al ocultar o cerrar la ventana y al recargarse o caer la página. Un turno en curso lo
pospone 30 min como máximo; después se corta y se bloquea.
Antes de cortar por ese tope, el hilo del chat guarda una nota que dice por qué (si estaba esperando a la persona o no).
Mientras un chat tiene una aprobación, un plan, una pregunta o una consulta sin contestar, sale
`{ tipo: "te-espera", id, espera }` por `privado:evento`, y `privado:listar` suma `esperan: [ids]`. Al bloquear se mata al guardián y la ventana vacía su memoria.

## Pantalla

- Hyprland: `no_screen_share` por dirección de ventana, confirmado con `hyprctl` antes de pintar el chat. Sin soporte,
  aviso con ícono y palabra y decide la persona.
- Bandera `$XDG_RUNTIME_DIR/trama/privado-visible` (frena Alt+R y capturadores externos) y oscurecido: rigen **sólo
  mientras la vista de Privado está en pantalla** (`privado:vista`), no con la bóveda abierta en segundo plano.
- Al salir de la vista de Privado (si hubo selección) y al cerrar la bóveda se limpia la selección `PRIMARY`
  (`clipboard.selection?.clear()`).
- **Moonlight** (`moonlightConectado`, `viaje cliente`): con un cliente conectado quien mira es la persona y Sunshine
  recibiría negro, así que no se oscurece (estado `moonlight`, con aviso) y la bandera se pone igual. Se revisa al abrir,
  cada 15 s y al volver el foco; al desconectarse vuelve a oscurecer según el ajuste. Si no se puede saber, oscurece.

## Probar

- `node scripts/test.mjs tests/privado-*.test.ts` desde `app/` (todos usan bóveda temporal).
- Pruebas reales con el binario de `claude` (la cadena real de `tests/privado-sesion.test.ts` se saltea bajo el `HOME`
  aislado de `scripts/test.mjs` si no encuentra el binario): pasar `HILOS_CLAUDE` y `HILOS_AISLAR_PERMITE` con `$(readlink -f $(which claude))` (con el enlace, el aislamiento hace fallar el archivo). Las pruebas reales de
  `dsh` (`privado-dsh-red.test.ts` y cadena real de `privado-sesion.test.ts`) y de red (`privado-red.test.ts`) también
  corren con bóveda temporal cuando están los binarios (`dsh`, `pasta`, `gocryptfs`, `bwrap`) y red.
- Capturas con datos de ejemplo, sin bóveda: `app/scripts/captura.sh privado` (`HILOS_VARIANTE=bloqueado|crear|permiso|plan|preguntas|consulta|consulta-hecha|herramientas`).
- En una prueba nunca se abre la bóveda real: se crea una en el temporal. El canario no se imprime ni se escribe.
