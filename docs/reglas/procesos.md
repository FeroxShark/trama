# Reglas: procesos

Salieron de `AGENTS.md` (sección «Cómo se trabaja» y «Mapa rápido»): van enteras, sin resumir.

## Build nuevo con motor

- **Build nuevo con motor:** la ventana cliente compara la huella del build (`selloDe`) al arrancar; un `resinc` sin `saliendo` con build cambiado relanza la ventana (`vueltaDelMotor`, `electron/relanzar.ts`), y si no se puede saber, sólo recarga la página. Un canal nuevo del main que la ventana vieja no tiene hace rechazar el pedido: `resultadoCarpeta` lo distingue de «no es una carpeta» y dice que hay que reiniciar Trama.

## La llave del socket local (2026-12-21)

- **Todo pedido a `motor.sock` lleva `x-trama-llave`** (`app/electron/llave.ts`; en Windows, a la named pipe). Dos archivos 0600 en la carpeta del socket, nuevos en cada
  arranque del motor: `ventana.llave` (la ventana: todos los canales y `/eventos`) y `pa.llave` (`pa` y el MCP de Trama: sólo `CANALES_PA`). Sin una buena, 401 en todo,
  con el motivo en el JSON de siempre (`{ ok: false, error }`): un cliente viejo lo muestra en vez de quedar mudo.
- **Quién es ventana lo dice la llave de cada pedido** (`{ local, ventana: true }` en el origen), nunca haber pedido `local:canales` ni el id del cliente. Sin rol, `llamarLocal` trata como `pa`.
- **Un canal nuevo que use `cli/` va a `CANALES_PA`**; `tests/llave.test.ts` falla si falta o sobra. Un script que hable con el socket (`scripts/prueba-*.mjs`) manda la de la ventana.
- **La ventana de antes de las llaves** que seguía abierta al actualizar recibe un `resinc` en `/eventos` y se relanza sola con el build nuevo. Si no
  puede (una AppImage: el build que ve en su disco es el suyo) recarga y vuelve sin `desde`: `avisarVieja` (`local.ts`) le abre un flujo que sólo trae el aviso, repetido, y nada
  del núcleo. Con un 401 quedaba en «Reconectando» para siempre. Sale por lo que esa página ya sabe mostrar (`trama:actualizacion` en `hecho`: «Reiniciá la ventana», con botón)
  y por el texto de `SIN_LLAVE.falta` (en los dos idiomas). Se prueba con la versión anterior compilada aparte: `scripts/prueba-ventana-vieja.mjs <carpeta>`.
- **Una ventana a la que el motor le rechaza la llave tres veces seguidas**, sin otra en el archivo, manda `VENTANA_VIEJA` por `remoto:conexion` y la página dice «cerrá y abrí Trama».
  Ese canal lleva `true`, `false` o `"vieja"`: comparar con `=== true` / `=== false`, nunca por verdadero.
- Límite: un proceso del mismo usuario puede leer esos archivos. No es una frontera contra algo que ya corre como la persona; por eso lo delicado pide además la contraseña.

## Lo que pide la contraseña y quién pide sudo (2026-12-21)

- **Actualizar Trama desde el celular** (`electron/clave-pc.ts`, `actualizarDesdeCelular` en `nucleo.ts`): por la tailnet, `trama:actualizar` lleva la contraseña del usuario de la PC en el mismo pedido que instala; el núcleo la comprueba y no guarda ningún «ya confirmó». Orden: `sudo -k -n -v` (si sale 0 no pide contraseña y no hay con qué confirmar), `unix_chkpwd` (una mala termina acá) y recién con una buena `sudo -k -S -v`. Decide el código de salida: el texto de sudo-rs es otro, y sólo se lee para avisar antes de tiempo que ese usuario no puede usar sudo. Es así porque una contraseña mala por `sudo -S` le suma **dos** fallos a `pam_faillock`, que a los tres bloquea sudo y el desbloqueo de pantalla. Tope: 2 malas cada 15 min, en `<estado>/clave-celular.json`, anotadas antes de comprobar. Si `unix_chkpwd` acepta una y sudo no (`rootpw`, otro PAM), al **primer** rechazo queda `trabado` (en el mismo archivo, escrito antes de llamar a sudo) y no se comprueba ninguna más hasta que la persona lo destrabe: «Destrabar», en la tarjeta, en «Esperan sudo» y en Ajustes > General aunque el panel esté apagado (canal `sudo:destrabar`). Destrabar no borra los fallos, así que igual hay que esperar los 15 min: sudo nunca ve dos malas seguidas. Leer lo que falta durante una comprobación no cuenta el intento que está en curso (la lista mostraría «Frenado» de más). El tiempo es el que lleva prendida la máquina (`relojReal`: `boot_id` y `os.uptime`), nunca `Date.now`: cambiar la hora no da intentos ni traba el tope; tras reiniciar la máquina, un fallo anterior cuenta desde que prendió. Buscar una versión nueva (`trama:buscar`) anda desde el celular sin contraseña. La contraseña va sólo por stdin. Los tests usan programas falsos: nunca una contraseña mala contra el sudo real.
- **La contraseña del panel de sudo** pasa por lo mismo (`comprobar` de `sudo-pedidos.ts` → `comprobarClaveSudo` en `nucleo.ts`): nunca se llama a `sudo -S` con una que `unix_chkpwd` no dio por buena. Las dos puertas usan la misma instancia y el mismo archivo: **dos malas en total entre las dos**, y la tercera se frena sin correr ningún programa y dice cuánto falta (`clave_tope`, `minutos`). Si la da por buena y sudo la rechaza al correr el comando, también se traba (`trabar`), y mientras sudo no aceptó una no se prueba otra (`conClave`). En otra máquina corre lo mismo por ssh (`DestinoClave`) y cuenta en el mismo tope. Una prueba que use la instancia del núcleo pasa siempre `bins` a `ponerSudoPedidos` y un `ponerClavePc` de mentira: sin eso llamaría al sudo real.
- **«Esperan sudo»** (`electron/sudo-espera.ts`, `src/hilo/{ColaSudo.tsx,sudo-espera-vivo.ts,sudo-tanda.ts}`, canales `sudo:espera`, `sudo:aprobarTablero` y `sudo:rechazarTablero`): los pedidos de todos los líderes y los comandos con sudo del campo `prueba` de los items abiertos (menos `ideas`). Se abre del aviso del riel o de la tarjeta de un chat. Se decide de a uno, sin «aprobar todo», y lo aprobado corre en orden.
  - **La contraseña** queda sólo en el campo, que no se edita con la cola andando. Se vacía al mandar el último (nada en la cola ni por decidir, sin esperar a que termine), a los 3 min de escrita corra o no un comando (`OLVIDO_MS`), al cerrar y si no sirvió, que corta la cola. Vacía no se manda nunca y no gasta un intento (`clave_vacia`).
  - **«Ya lo leí»** va en todos los pedidos y vale para ese comando en esa máquina (`llaveLeido`). Cuando algo mueve las filas, «Aprobar» y «Ya lo leí» no toman clics por `PAUSA_MS`: un botón nuevo que cambie el lugar de las filas entra en la `firma` de `ColaSudo`.
  - **Del tablero corre sólo** lo que está entre comillas invertidas y pasa `correSolo` (`electron/sudo-comando.ts`), una lista de lo permitido: programas conocidos con sus opciones, o un `.sh` por su ruta, y sólo rutas absolutas. Un programa nuevo se suma ahí sólo si con eso no mira la carpeta. Lo demás, «copiar», con el porqué (`PorqueCopiar`). Un texto de más de 2000 caracteres lo dice y no corre. Aprobar lleva el texto leído: si el item cambió, no corre. Al resolver el último comando del item, la respuesta queda en el tablero (`responder`); el item no se cierra. Se audita con `comprobado: false`.
  - **`ssh <host> 'sudo …'`** va a la máquina del panel con ese host, nunca por su nombre; si pueden ser dos, no corre. La fila muestra el host y la carpeta (`~`, que `correrSudo` pone).
  - Apagado no hay lista ni aviso en ninguna plataforma. Prendido en Windows sin otra máquina, los comandos se copian (también los que están entre comillas invertidas y dicen «administrador»).
- **Cómo corre como root** (`ADENTRO` en `sudo-pedidos.ts`, igual acá y por ssh): `sudo -S -k` corre `/bin/sh -c ADENTRO`, que fija el PATH del sistema (`PATH_ROOT`, sin nada de la carpeta de la persona), tira lo que sudo no haya leído de la entrada, pone `/dev/null` en su lugar, compara la huella de cada guion y recién ahí corre el comando. Así la contraseña no le llega nunca, tampoco con `NOPASSWD`. Antes de correr escribe una marca al azar: con la marca, nada de lo que diga el comando se lee como «contraseña mala». El comando es siempre el último argumento y `ADENTRO` va en una sola línea. Sin `/usr/bin/timeout` no corre y lo dice (`falta timeout`): un 127 es sólo de un comando que no existe.
- **No se sabe si corrió:** si ssh se corta (255) o nadie contesta en `esperaMs` (el límite de allá y 30 s; ssh se corta solo al minuto sin respuesta), el error es `sin respuesta` (no llegó la marca) o `sin final` (empezó). El pedido se suelta, hay que leerlo de nuevo para repetirlo, y al líder le llega «no sé si llegó a correr», nunca «rechazado» ni «vencido». A `sudo` no lo puede matar un proceso sin root: se deja de esperar.
- **Lo que va por ssh** pasa por `citado` (`sudo-comando.ts`): el shell de entrada de la otra máquina puede ser fish, que cambia `\\` también entre comillas simples. Una aprobación para otra máquina que no dice el host (una página vieja) da `cambio`.
- **Guiones** (`electron/sudo-corre.ts`, qué archivos corre un comando; `electron/sudo-archivos.ts`, qué hay en ellos): si el comando corre un archivo que otro que no es root puede cambiar, la fila y la tarjeta dicen «Corre lo que haya en este archivo» y lo muestran (`sudo:archivos`, sólo para lo que está esperando). «Ya lo leí» guarda la huella de cada uno; se compara antes de pedir nada a sudo y otra vez como root, y si cambió (`guion_cambio`) hay que leerlo de nuevo.
  - Lo de `/tmp`, `/var/tmp`, `/dev/shm` y `/run/user` no corre: sólo se copia. Si no se puede saber qué archivo es (variables, comodines, `~`), al líder le vuelve un error para que mande la ruta entera.
  - **Código que sale de otro comando** (`generado`: `eval "$(…)"`, `… | bash -s`, `. <(…)`, `<<<`, un documento con `$(…)`): se avisa siempre («También corre lo que escriba otro comando»), y todo archivo que el comando lea se muestra con su huella como si corriera. Si ese archivo no se puede saber, no corre.
  - Límite: se comprueba el guion, no lo que él llame, y entre la huella y el arranque queda un instante. No es una frontera contra algo que ya corre como la persona.
- **La tarjeta del chat** (`TarjetaSudo.tsx`) usa lo mismo que la lista (`ComandoSudo.tsx`): el comando entero, con las líneas numeradas y cuántas son, nunca bajo un scroll propio; el host; y «Ya lo leí» atado al comando y a la máquina antes de poder escribir la contraseña. Editar el comando lo vuelve a pedir.
  - Los espacios del final de una línea se ven (`·`, `→`), y una barra invertida con espacios después no se aprueba (`barra suelta`): parece que une las líneas y no las une. Las letras y los signos que se ven como los comunes (`‐`, `−`, `∕`) van con su código.
- **Un solo sudo:** `correrSudo` saca el `sudo` de cada tramo (`sinSudo`: va `env` en su lugar), porque uno adentro de otro deja `SUDO_USER=root` y el programa tiene que ver a la persona. Si no se puede sacar (con opciones, entre comillas), no corre: a un líder se le devuelve el error para que lo mande sin sudo.
- **Caracteres invisibles o que dan vuelta el texto:** un comando con alguno no se aprueba ni se copia, y se muestra escapado (`escaparInvisibles`, con la lista de `reportes-reglas.ts`), también en la tarjeta del chat y en el historial. En los textos que lo acompañan se escapan sólo los de dirección (`escaparDireccion`), que un emoji lleva invisibles. Una letra de otro alfabeto igual a una latina (`tieneParecidas`) no frena, pero se marca en el comando y se avisa con palabras, venga del tablero o de un líder.
- **Quién pide sudo:** el núcleo reconoce al líder por `TRAMA_LIDER_ETIQUETA` (`huerfanos.ts`), que el MCP manda en `sudo:pedir`; el sid que dice el pedido no prueba nada. Sin una etiqueta viva, `origen.comprobado` es `false` y la tarjeta sale en cualquier chat, resaltada. La etiqueta no va a la ventana ni a la auditoría.
- **Historial de sudo** (`electron/sudo-historial.ts`, canal `sudo:historial`, Ajustes > General): lee el final de `<estado>/sudo-auditoria.jsonl` (0600; `cerrarAuditoria` se lo pone también a la que ya estaba, al arrancar y al anotar) y cuenta las contraseñas malas de 24 h, también las de actualizar desde el celular. Sólo para la ventana y el celular identificado. Se ve con el panel apagado si hay algo anotado; no lo prende.

## Con qué entra el navegador del modo local (2026-12-22)

- **La cookie `trama` lleva una sesión** (`electron/sesiones-web.ts`), no el token: no sirve en `/?t=` ni para armar un `/?e=`. En disco queda su huella, en `sesiones-web.json` al lado del token (0600).
  Vale 30 días desde el último uso. **Para cortar todas, borrar ese archivo** (Linux y Windows, con el motor andando; los eventos abiertos se cortan en el próximo latido); cambiar el token también las corta.
- **La cookie de antes (el token mismo) sigue entrando** y se cambia por una sesión al cargar la página.
- **`trama-motor url` nunca manda el token al puerto:** si lo que contesta no trae `x-trama-entrada`, pide `trama-motor restart` y sale 1. Puede ser un motor viejo u otro programa, y no hay cómo saberlo.
- **La carcasa de Windows no anota direcciones enteras:** van por `sinConsulta` (`windows/src/pasos-comun.js`), que saca el código.

## El `.pid` de una corrida

- **`<id>.pid` de una corrida:** nunca preguntes `kill0`/`vivo` sobre ese número a secas: pasa por `pidDeCorrida` (`app/electron/cli/base/proc.ts`;
atajos `pidCorridaVivo` y `corridaEnCola` en `cli/pa/corridas.ts`; respaldo bash: `pid_de_corrida` en `motor/bin/pa`). Un pid viejo puede ser el TID de un hilo
ajeno o un pid reciclado, y `--parar` mataría a otro programa. Es de la corrida si es proceso (Linux: Tgid == Pid), no zombie y arrancó a más tardar 2 s
después del mtime del `.pid` (el padre lo escribe después de lanzar al hijo). Fin de una corrida: `.listo` / `.entregado` (el `.json` NO: existe desde que arranca).

## El `.running` de un worker

- **`<proyecto>.running` de un worker:** mismo criterio que el `.pid`, y sólo por `pidDeRunning` / `pidDeCampoRunning` (`cli/base/proc.ts`; atajo `runningVivo` en
`cli/pa/corridas.ts`; respaldo bash: `vivo` en `motor/bin/pa`). Nunca `kill0`/`vivo` sobre el `pid=` o `pa_pid=` a secas: un `.running` huérfano (pa o Trama
muertos a lo bruto, en Windows `taskkill /F` no corre el trap) lleva un número que otro programa recicló. Sin proceso real la fila dice `murio`, `pa --parar` cierra el
rastro (anota `fin=`, borra el `.running`) y `--matar` nunca señala un pid no validado. El límite de sesión (76) NO deja zombis: `pa` sale limpio (el trap borra el
`.running`, deja `.listo` y `fin`), escribe `limite-<cuenta>` y nada reanuda solo cuando vuelve la cuota; sólo `-m a,b,c` pasa al siguiente modelo en esa misma corrida.

## Dónde está el motor para `pa`

- **Dónde está el motor para `pa`:** `resolverMotor` (`app/electron/cli/pa/entorno.ts`) lo busca en este orden: `TRAMA_MOTOR_DIR`, `<raíz>/motor` (checkout, worktree),
el payload de Windows (`<raíz>\bin` + `app\hooks`, sin carpeta `motor`), `<raíz>/fuente/motor` (instalación de escritorio de Linux: la app compilada vive en
`~/.local/share/trama/app`), el checkout anotado en `~/.config/trama/checkout` y el enlace de `~/.local/bin/pa`. Todo lo que `pa` lanza del motor (`reparto`,
`tablero`, `cuentas`, `repos-empujar`, hooks de latido y guardia) cuelga de `pa.bin`/`pa.hooks`; si falta, `avisarFalta` lo dice por stderr (nunca callado).
Nada de `path.join(…, "..", "motor")` suelto. Si un worker sale siempre con el modelo por defecto, mirá primero el aviso «pa: no encuentro …».

## Huérfanos de los líderes (`pactl subscribe` y compañía)

- **Trampa:** el Bash tool de Claude corre cada comando en su propia sesión (setsid). Un watcher lanzado desde un líder (un `pactl subscribe`) sale del grupo del líder, así que `barrerGrupo` no lo ve; y si el motor muere a lo bruto o lo relanza systemd con `KillMode=process`, nadie lo barre y queda en el cgroup `trama-motor.service` (2026-11-11: 20 vivos llenaron el cupo de pipewire-pulse). Node no tiene PR_SET_PDEATHSIG: la salida es la etiqueta.
- **Cómo se barre:** cada líder sale con `TRAMA_LIDER_ETIQUETA=<pid motor>:<arranque motor>:<azar>` en el entorno (`electron/huerfanos.ts`, `lider.ts`). Al salir el líder se manda TERM (KILL a los 3 s) a todo proceso con esa etiqueta; al arrancar el motor se barre lo de los motores que ya no están. `pa --async` sale con la etiqueta vacía: sus workers sobreviven a los relanzos del motor a propósito.
- **No hay `pactl` en el repo:** el watcher lo lanza una herramienta del líder o un script del usuario. «Un solo suscriptor» no se puede imponer desde el motor; lo que sí garantiza el motor es que no queden huérfanos.
- Sólo Linux (lee `/proc`); en Windows es no-op. Test: `app/tests/huerfanos.test.ts`.

## Cada chat en su propio scope (2026-12-17, Linux)

- **Por qué:** systemd-oomd mata cgroups enteros. Con los chats como hijos del motor, uno que llenaba la RAM tiraba `trama-motor.service` con todos (2026-11-28, dos veces).
- **Cómo (`electron/scope.ts`, `enScope`):** cada chat (los cinco motores) y cada revisor nace en `trama-chats.slice/trama-chat-<sid>-<azar>.scope`, con todo lo que lance; cada `pa --async`, en `trama-pa.slice` (el worker de adentro sigue en `trama-workers.slice`). Estos dos slices no bajan la prioridad. Un `sh` le pide el scope a systemd con su propio pid y hace `exec`: mismo pid, grupo y stdio. Cualquier fallo lanza igual, en el cgroup del motor; por eso no es `systemd-run --scope`, que si falla no corre nada. Un motor nuevo que se lance desde `lider.ts` va por `nacer`, nunca con `spawn` directo.
- **`OOMPolicy=continue`** en el scope: si el kernel mata sólo a un hijo (un build), el chat sigue. **`Before=<unidad del motor>`:** al apagar la máquina para primero el motor, que cierra bien a sus chats.
- **«Lo cerró por falta de memoria»:** con un SIGKILL que no mandó Trama, `murioPorMemoria` busca en el journal del scope el aviso del kernel o de oomd (por `MESSAGE_ID`, no por texto). El motivo viaja como `main.chatSinMemoria`.
- `ManagedOOMPreference=avoid` en la unidad del motor vale sólo por presión de memoria: con la swap llena, oomd ignora esa preferencia en las unidades de usuario (man systemd.resource-control).
- `PA_SIN_SLICE=1` lo apaga (lo pone `scripts/test.mjs`). En Windows no hace nada: ahí no hay oomd ni cgroups. Test: `tests/scope.test.ts`; lo real, en un slice temporal, con `TRAMA_PRUEBA_SCOPE=1 node --test tests/scope.test.ts`.

## Consolas en Windows (medido en el CI de Windows, 2026-11-22)

- Un proceso de consola lanzado con `windowsHide` (SW_HIDE) queda oculto, también con Windows Terminal como terminal por defecto.
- La ventana visible sale cuando un proceso **sin consola** (lanzado `detached`, o una app GUI como Electron) lanza un programa de consola
  **sin** `windowsHide`: Windows le crea una consola nueva y la muestra. Así abrían un CMD los intentos de `-m a,b,c` y de `--objetivo`
  (`relanzar` en `cli/pa.ts`, dentro del runner suelto). Por eso todo `spawn`/`execFile` lleva `windowsHide` (`tests/rutas.test.ts`).
- `lanzarSuelto` y el lanzador de WMI siguen con `detached` en Windows: libuv mete a cada hijo no-detached en un job que lo mata al salir
  el padre, y ningún hijo no-detached sobrevivió a un padre que sale enseguida.
- WMI (`Win32_Process.Create`) rechaza `CREATE_NO_WINDOW` en `CreateFlags` (devuelve 21); con `ShowWindow=0` su `cmd.exe` queda oculto.
- Los servidores MCP que arranca Claude Code salen sin ventana en todos los casos medidos.

## `pa --limpiar` cierra los restos de corridas muertas (2026-11-25, sólo en el TS)

- **Además de worktrees, ramas y builds**, `pa --limpiar` (`cli/pa/limpiar.ts`; sin `--si` sólo muestra, `--json` suma `huerfanos` y `muertas`) cierra lo que `pa --estado` lista como HUÉRFANO y MURIÓ EN COLA, de más de 1 día (fijo, no depende de `--dias`): un `.running` sin proceso vivo (como `pa --parar` sobre un rastro muerto: `cerrarRunningMuerto` en `cli/pa/matar.ts`, `fin=` y fuera el `.running` y sus `.heartbeat*`; el pid sólo por `runningVivo`, a nadie se le manda señal) y una corrida `--async` muerta sin puesto (`corridasSinPuesto` en `cli/pa/async.ts`, la misma definición que usa `--estado`; se archiva con `fin=` y `archivado=` en su `.hilo`, que `--estado` ya no lista; los `.log` no se borran). Lo cubre `tests/limpiar-restos.test.ts`. Un hijo de `--async` que sale con error de uso (2) antes de tomar puesto borra su `.pid`/`.jefe`/`.leer` (`cerrarRastroRechazado` en `cli/pa/cli.ts`): no queda «MURIÓ EN COLA». El bash congelado no hace nada de esto.

## Lo que un worker deja corriendo se baja (2026-12-09, antes sólo se avisaba; sólo en el TS)

- **Todo worker sale con `PA_CORRIDA=<id>` en el entorno** (`entornoClaude` en `cli/pa/lanzar.ts`; `baseDe` en `cli/pa/motores/llamada.ts` para agy, codex y opencode). El Bash de Claude corre cada comando con setsid, así que lo que el worker lanza en segundo plano (un servidor de prueba, un script de espera) no cuelga de su árbol; el entorno sí se hereda. Medido: dos `vigilar.py` de un worker seguían vivos dos días después.
- **`pa` baja lo de la corrida** (`bajarDeCorrida`, `cli/pa/procesos-corrida.ts`): al terminar, TERM y a los 3 s KILL a los procesos que tienen `PA_CORRIDA=<id>` **y** están en el mismo cgroup que `pa` (nunca `pa` ni sus padres). Lo que está en otro cgroup (un servicio reiniciado con `systemctl`, `systemd-run`) no se toca y se avisa; sin cgroup legible, sólo se avisa. `PA_DEJAR_PROCESOS=1` vuelve a sólo avisar. `pa --estado` sigue listando «QUEDÓ VIVO».
- Sólo Linux (lee `/proc/<pid>/environ`, con `entornos` de `electron/huerfanos.ts`). FALTA EN Windows: no hay cómo leer el entorno de otro proceso sin un binario propio; ahí devuelve vacío. Lo cubre `tests/procesos-corrida.test.ts`.

## El worker que despierta después de su respuesta final (2026-11-25, sólo en el TS)

- **Una tarea de fondo que termina después del RESULTADO despierta al claude**, que contesta otra vez: `claude -p --output-format json` deja entonces un segundo `result` (`result_index` > 0, `origin.kind: "task-notification"`) con 1 turno, 2 s y un RESULTADO sin verificación, y ése era el que quedaba en el `.json`. Medido en `20261122-073132-695872`: 61 turnos y 38 min de trabajo figuraban como 1 turno y 2 s, y la corrida como no verificada.
- **`corregirDespertar`** (`cli/pa/despertar.ts`, lo llama `correr()` de `lanzar.ts` apenas sale el claude): con el transcript pone los turnos y la duración de la corrida entera (los originales quedan en `despertar`), y si el último RESULTADO no trae verificación y uno anterior sí, vuelve el anterior con una línea al final que cuenta lo que dijo al despertar. Sin transcript no toca nada. Lo cubre `tests/despertar.test.ts`.
- **DECISION «nada»:** una sola función (`cli/pa/decision-nada.ts`) para lanzar, hilos y tablero. Vale «nada», «nada que decidir» y eso seguido sólo de oraciones que niegan («No hay cambios…», «Ningún trabajo quedó…»). Con un supuesto, algo a confirmar o algo sin terminar sigue siendo pendiente.
- **Guardia de borrado en el contrato:** `FRASE_GUARDIA` (`cli/pa/contrato.ts`) le dice al worker qué borrado pasa y que no reintente (85 corridas frenadas en 30 días). La guardia no cambió. El bash congelado no la lleva: `tests/cli-pa.test.ts` y `tests/paridad/normalizar.ts` la sacan al comparar.

## Comandos de la AppImage

La AppImage deja `pa`, `tablero`, `trama-estado` (y `reparto`, `cuentas`, `workers`, `proyecto-ruta`) en `~/.local/bin` al primer
arranque y con cada versión (`app/electron/comandos-instalar.ts`): copia app, motor y un node propio a `~/.local/share/trama/comandos/` y
escribe lanzadores con la marca `# trama-comando-appimage`. Sólo reescribe los que tienen esa marca; no toca un comando ajeno ni el enlace
de `instalar-producto.sh`. Qué viaja en la AppImage: `extraResources` de `app/electron-builder.yml` y `scripts/preparar-comandos-linux.mjs`.
En Windows lo hace la carcasa (paso «sistema» de `windows/src/pasos-nativo.js`). Prueba: `motor/scripts/probar-appimage-limpia.sh`.

## Pruebas contra la sesión real (2026-12-09)

- **Guardia** `motor/scripts/guardia_pruebas.py` (el worker la tiene en `$PA_GUARDIA`): `python3 "$PA_GUARDIA" -- <comando>` corre con HOME/XDG_RUNTIME_DIR de prueba y sin Hyprland, Wayland, PipeWire ni DBus reales; `guardia_pruebas.exigir()` (o `python3 "$PA_GUARDIA" || exit`) corta con 97 si el entorno es el real.
- **`--integrar --tests`** corre los tests ya aislados (`aislarEnv`, `cli/pa/ramas.ts`; Linux). `PA_TESTS_AISLAR=0` lo apaga.
- **Qué corre `--integrar --tests`** (`planDeTests`, `cli/pa/ramas.ts`): si el `tests` del registry es `[cd <dir> &&] npm test` y ese `package.json` tiene `check:changed`, corre ése (tsc, tests y paridad de lo que tocó la rama) y no la suite entera. Antes va `check:rapido` si existe (en Trama: nombres propios en las líneas agregadas, esperas, colores, i18n) y frena ahí con 93. Con cualquier otro comando, o con `--tests-completos`, va el `tests` del registry entero. Los scripts reciben el commit de main en `PA_INTEGRAR_BASE`; con esa variable `check:changed` suma siempre `PRUEBAS_ARBOL`.
- **`--ramas` sólo lista** (2026-12-21): no borra ramas ni `.corrida`. La poda (integradas y vacías de corridas muertas, `branch -d`) es `pa <proyecto> --ramas-podar`.

## Integrar solo lo seguro y frenar una rama (2026-12-22, sólo en el TS)

- **La rama de un líder la integra ese líder** (`electron/seguro.ts`, `estadosDe` en `autointegrar.ts`). Sola entra sólo si ninguno de los líderes de sus corridas está vivo y todos están archivados o sin actividad desde hace más de 48 h. La actividad sale de lo que ya se guarda (`lideres.json` con `dormido`, las sesiones de Claude Code, el statusline y el transcript); si no se puede saber, no se integra. Al reiniciar la PC ningún líder está vivo todavía: mirar sólo el proceso integró una rama que su líder tenía entre manos.
- **Un `--actualizar` que lanza Trama no tiene líder propio:** cuenta el de cualquier corrida de la rama (`lideresPorRama`). Todo se vuelve a mirar justo antes de integrar, de lanzar el `--actualizar` y del reintento (`frenadaAhora`).
- **Con la prueba del encargo en rojo no entra sola** (`ramasEnRojo`, `electron/seguro.ts`). `pa --hilos --json` trae `verificacion` del `.hilo` (`ok`, `rojo`, `no-repetida`; sin la clave si no había qué repetir) y el motivo es «la prueba que pedía el encargo sigue fallando». Manda el último veredicto de la rama: sólo una corrida posterior en `ok` la habilita. Ausente o `no-repetida` no es un rojo, pero tampoco tapa uno anterior (un `--actualizar` no trae «Cómo verificar»). `pa --integrar` a mano no lo mira.
- **El reintento tras `--actualizar`** pasa por la misma regla (`motivoNoReintentar`): si esa corrida dejó la rama en rojo o pide una DECISION (cualquiera que no sea «nada», como la primera vez), Trama la suelta sin anotar una falla. Si salió con error y sin pedir nada, reintenta igual y otro conflicto queda como falla.
- **`pa <proyecto> --no-integrar <id> "<motivo>"`** (`cli/pa/freno.ts`) deja `<id>.no-integrar` al lado de la corrida y vale para la rama, aunque haya corridas más nuevas. `--integrar` sale 74 con el motivo (lo mira al empezar y otra vez después de los tests), la automática la saltea y `--ramas` la marca FRENADA. `--no-integrar <id> --sacar` lo deshace; `--descartar` lo borra con la rama.
- **Una integración por proyecto:** todo `--integrar` toma el candado del puesto `@integrar` hasta el final, rebasee donde rebasee (antes, sólo si la rama no estaba en un worktree, y dos a la vez chocaban en el ff-only). Espera `PA_INTEGRAR_ESPERA_S` (60) y sale 75; para la automática un 75 no es una falla: vuelve a barrer al minuto.
- Tests: `autointegrar-lider`, `seguro`, `cli-pa-no-integrar`, `cli-pa` (la clave en `--hilos`).

## Instalar al integrar (2026-12-09)

- `cli/pa/instalar.ts`: tras el ff-only, si `proyecto.toml` declara `[instalar] instalar`, el host coincide y lo integrado toca algo instalable, `--integrar` lo corre desde el tree principal (nunca un worktree, nunca con sudo, no en Windows), lista las copias que cambiaron, las que siguen distintas y las units a reiniciar. De las copias distintas del repo avisa sólo las que toca la rama (`--instalado` las dice todas), y `dist-electron` se recompila sólo si la rama toca `app/electron/`, su tsconfig o `package*.json`. Reinicia solas únicamente las de `[integrar] reiniciar = [...]`. `PA_INSTALAR=0` lo apaga. Log: `<id>.instalar.log`.
- `pa <proyecto> --instalado` sale 1 si hay copias instaladas distintas del repo. Pruebas: `tests/cli-pa-instalar.test.ts`.

## Ramas vacías de workers (2026-12-17, sólo en el TS)

- Al cerrar una corrida en worktree (bien, error, 130, 76, `--parar`/`--matar`, o `--esperar` con 82), si su rama no tiene commits respecto de `base` ni de `HEAD` y su árbol está limpio, `pa` deja el worktree en HEAD suelto y borra la rama con `branch -d`, nunca `-D` (`borrarRamaVacia`, `cli/pa/worktrees.ts`). Con cambios sin commitear, commits, checkouteada en otro worktree o worker vivo no se toca; `commitearHuerfano` sigue corriendo antes.
- El `.corrida` se conserva con `rama_vacia=1` (también en `pa --limpiar --si`): `lineaRama` (`resultado.ts`, `resultado-lanzar.ts`) dice «no cambió nada» sin pedir `--descartar`, y `pa --seguir --id` recrea la rama desde `base` o desde `main` (`puestoParaRetomar`, `prepararWorktree`).
- Red de seguridad para cortes sin cierre (`kill -9`): `--ramas-podar`, `--integrar` y `prepararWorktree` podan ramas vacías de corridas muertas de ese proyecto (`podarRamasVaciasDeProyecto`, un solo `for-each-ref` si no hay vacías). Sin cambios para `--leer`, `--aca` ni proyectos sin git. Pruebas: `tests/cli-pa-ramas-vacias.test.ts`.

## Entorno, prioridad y tope de turnos de un worker (2026-12-21, sólo en el TS)

- **Entorno sin claves:** todo motor recibe el entorno de `pa` menos lo que parece clave (`cli/pa/entorno-worker.ts`: por nombre, por la forma del valor, y `SSH_AUTH_SOCK` si el git del proyecto no habla SSH). También caen un nombre terminado en `_KEY` (menos los públicos, los de caché y los que guardan una ruta), una URL con contraseña que no sea de un proxy y `TRAMA_REPORTES_CLAVE`. Lo que queda afuera se avisa por stderr, sólo el nombre; las que el motor recibe igual no se nombran. Es una lista de prohibidas a propósito (el porqué, en el archivo). Para dejar pasar una: `env_worker` en la entrada del registry, o `PA_ENV_WORKER` en la corrida. `ANTHROPIC_API_KEY` no pasa nunca. Lo que `pa` suma a propósito (cuenta, NVIDIA, modelo local) va después del filtro.
- **Prioridad sin slice:** en Windows, sin systemd de usuario o con `PA_SIN_SLICE=1`, `bajarPrioridad` (`cli/pa/prioridad.ts`) baja al worker apenas nace; `PA_PRIORIDAD_NORMAL=1` lo apaga.
- **Aviso al 80 % de los turnos:** una vez por corrida, en `latido` (Claude) y `agy-pa` (agy), además del de los últimos 5. Con un tope de 29 o menos sólo sale el de los últimos 5 (el 80 % ya cae ahí). Codex, dsh y opencode no aceptan un aviso en el medio: el tope va en el pedido (`avisoTope`).

## Muertes en cola, tope por carga, tipo y pedidos de varias partes (2026-12-21, sólo en el TS)

- **Por qué murió (`cli/pa/muerte.ts`):** una corrida que no llega a arrancar deja `<id>.muerte` (se escribe una vez) y el mismo motivo en `.log` y `.err`: la pararon, le llegó una señal, un error o el código de salida. Si la mataron de golpe, `muerteDe` lo deduce (la PC se reinició o el proceso desapareció). `pa --estado` y `--esperar` lo muestran. Con más de 5 (`MUERTAS_POR_DIA`) en un día, `pa` avisa una sola vez al lanzar o en `--estado` (`$PA_STATE/aviso-muertas`).
- **`--matar --id` también baja la que está en cola**, por el mismo camino que `--parar <id>` (`bajarDeCola`, `cli/pa/matar.ts`).
- **Tope por carga (`cli/pa/carga.ts`, después del de RAM en `puestos.ts`):** no entra un worker nuevo si la carga de 1 minuto pasa 2 por núcleo o `/proc/pressure/cpu` (`some avg60`) pasa 60 %. Una vez frenado, vuelve a admitir recién al 75 % de esos límites. Sin ninguno corriendo se admite siempre; sin el dato (Windows, macOS) no frena. `PA_CARGA_MAX` y `PA_PRESION_MAX` lo cambian, 0 lo apaga. Los archivos se leen al lado de `PA_MEMINFO`: un test que fija la RAM no mira la carga real. `pa --estado` dice que espera por carga.
- **Sin `--tipo` (`exigirTipo`, `politica.ts`; `deducirTipo`, `tipo-tarea.ts`):** se deduce del pedido y se dice cuál se tomó; si no hay de dónde, sale 2 con la lista y cómo repetir la llamada. Heredan el suyo las que retoman otra corrida. No cortan, y van como `codigo-acotado`: un encargo de otra máquina, `--objetivo` y `--rubrica`; y lo que lanza Trama (`lanzar_worker`, los workers del orquestador) lo pone con `tipoSiFalta`. Un lanzamiento interno nuevo pasa `--tipo` o usa `tipoSiFalta`, y va a `tests/pa-tipo-lanzamientos.test.ts`. Ojo: con `--seguir`, un tipo dado hace elegir modelo de nuevo.
- **Varias partes (`variasPartes`):** más de un «Objetivo», 4 o más cosas en una lista u 8 archivos de 4 carpetas: `avisarTamano` avisa en cualquier tipo con los pedazos sugeridos. Nunca frena, y con `--indivisible` no dice nada.
- Tests: `pa-muerte-en-cola`, `pa-carga`, `pa-tipo-tarea`, `pa-tipo-lanzamientos`.

## Qué hace cada hook si algo está roto (2026-12-21)

- **`tests/hooks-frenan.test.ts`** tiene una fila por archivo de `motor/hooks/`: un caso que frena, uno vecino que pasa, qué hace con una entrada rota y qué hace si le falta un módulo («—»: no carga ninguno, o su fila es la de otro). Un archivo nuevo sin fila hace fallar la prueba, y uno de aviso que empiece a cargar otro archivo de la carpeta, también. `TRAMA_TABLA_HOOKS=1` imprime la tabla.
- **Sin sus reglas, una guardia frena.** Para Claude Code y Codex un hook que sale con código 1 es «seguí»: por eso `latido.mjs` y `guardias-worker.mjs` cargan los módulos con `await import` y no con un `import` común. Un módulo nuevo va igual, y en `GUARDIAS` de `cli/plugin-agy.ts` (en Windows el plugin de agy es una copia).
- **Entrada que no se entiende:** frenan `destructive-guard` (la terminal), `agy-pa`, `guardias-worker` de Codex y `latido` en `--leer`. `latido` de un escritor la deja pasar: la terminal ya la frenó `destructive-guard`. Los que sólo avisan (cupo, nota, línea de estado, filtro) nunca frenan.
- **Si la guardia se cuelga o se cae, el comando no corre (2026-12-22):** `settingsWorker` registra `latido pre` con `timeout: 20` y `onFailure: "block"` (Claude Code 2.1.295 o más nuevo; probado con 2.1.354: sin eso, un hook que vence deja correr el comando). `latido.sh` además corta a `guardias-worker.mjs` a los 10 s (`PA_TOPE_GUARDIA`) y dice por qué y que se puede volver a intentar (sale con cualquier herramienta, no sólo la terminal), y vale también para agy, que no tiene `onFailure`. Un error adentro de `guardiasWorker` devuelve un motivo, nunca null.

## Un lector sólo corre lo que la guardia lee igual que la terminal (2026-12-22)

- **La regla (`motor/hooks/lectura.mjs`):** si bash, zsh, PowerShell o cmd podrían leer otra cosa, el comando no pasa y el mensaje dice cómo escribirlo. Va por lista de lo permitido, no por caso:
  - después de `$VARIABLE` o de un `$` suelto sólo puede seguir lo que ninguna terminal interpreta (zsh aplica `$HOME:s,a,b,` y `$HOME[1]`; `${HOME}` no tiene ese problema);
  - un comodín sin comillas sólo vale donde van archivos que se leen, y no al principio: nunca en `uniq`, `date`, el programa de `sed` o `awk`, ni antes del subcomando de git;
  - no pasan los espacios raros, `12>`, `<1-5>`, un `\r` (para bash y zsh es una letra) ni una palabra cortada con `\` al final del renglón;
  - una redirección se come la palabra de antes si parece ser parte de ella, y lo que sigue ocupa su lugar: `{x}>` y `{x[0]}>` (en zsh también con un espacio: `{x} >`) y `5&>` (sólo zsh). Van entre comillas, o el número con un espacio;
  - las marcas de `marcar` (U+E000 a U+E006) escritas en el comando frenan antes de marcar, también al que escribe: taparían una llave de verdad (`~/.secr{etos,…}`);
  - una variable sin definir desaparece: sin comillas sólo valen `$HOME` y `$PWD`, y no en un programa con opciones peligrosas (con un espacio en la carpeta son varias palabras). Las demás van entre comillas dobles, y el pedazo se revisa dos veces: con la variable y sin ella (`"$TMPDIR-delete"`);
  - el valor de una opción no puede parecer otra opción: `git branch --format --list x` crea la rama `x`. `--sort` y `--format` de `branch` y `tag` van con el valor pegado.
- **Costo lineal:** cada letra se mira una vez. Las llaves las arma `expandirLlaves` (una pasada, con una pila; la usa también `guardias-worker.mjs`), con 200 palabras como tope para TODO el comando, y un lector no pasa de 6.000 letras (`LARGO_MAXIMO`; la lectura guardada más larga tenía 1.463). El que escribe no tiene tope de largo: manda heredocs. Nada de una regex sobre «el resto del comando» adentro del bucle.
- **Los patrones de git de `reglas-worker.json`** (`stash`, `add`, `commit-all`, `agy-push`, `agy-rama`) los leen JS y bash (`calza_regla`), así que no llevan lookahead: cada opción se puede leer de una sola manera (`-C x`, `-Cx` u otra; con dos maneras, 42 `-C` tardaban más que el tope) y se cuentan hasta 10. Con 11 o más opciones globales frena: nadie las escribe, y sin ese tope `git -C git -C …` es cuadrático.
- **PowerShell y cmd:** a un programa con opciones peligrosas no le llegan `--%`, comillas dobles adentro de un texto, un texto vacío, `'a'b` ni `-OutVariable`. `expand` y el `date` de cmd son otro programa en Windows. En modo estricto (agy en Windows) sólo valen las comillas dobles alrededor de un argumento, nada empieza con `/`, y el comando se revisa leído por bash, PowerShell y cmd. Lo que empieza con `\\\\` o `//` es otra máquina (SMB) y no pasa, y un comodín cuenta aunque vaya entre comillas (las herramientas de Git lo expanden ellas).
- **Secretos:** `guardias-worker.mjs` resuelve barras, comodines y llaves sin comillas antes de comparar (`~/.secr\etos/x`, `~/.secreto[s]/x`), en el lector y en el que escribe: cada trozo entero se prueba contra `.secretos` y `*.secreto` (`letras`). Con tres letras de «secreto» escritas (`.sec*`, `clave?secreto`) frena siempre; un comodín amplio (`.*`, `clave.*`, `carpeta/*`) frena sólo si en esa carpeta hay un secreto (`enDisco`, que sigue los `cd` y las asignaciones); si no se puede saber qué carpeta es, `$x/.*` frena y `$x/*` pasa. En un lector, uno que pueda ser `.secretos` frena siempre. También cuentan la carpeta de `git -C`, `--git-dir` y `--work-tree`, y el archivo de `--files0-from`.
- **Al tocarla, medí las dos puntas:** los frenos de verdad son los `tool_result` con «BLOQUEADO: estás en modo LECTURA» de `~/.claude/projects/*/*.jsonl`; el comando está en el `tool_use` del mismo id. De los 197 de 30 días (los de menos de 300 caracteres) pasan 184: los otros 13 son `git merge-tree`, `journalctl`, `ssh` y un `for`. Y compará `partir` con lo que ven zsh y bash de verdad: lo hace la última prueba de `lectura-permitida.test.ts`, con una función que sólo anota sus argumentos, sin PATH, palabra por palabra y con 40.000 comandos al azar. Un carácter o una forma nueva se suma a sus pedazos: así salieron `12>`, la palabra cortada y `{x} >`.

## Transcripts comprimidos de workers (`pa --comprimir`, 2026-12-22, sólo en el TS)

- **Qué hace:** `cli/pa/comprimir.ts` pasa `<sid>.jsonl` a `<sid>.jsonl.zst` si es de un worker terminado hace más de 7 días. Nunca los de un líder (`lideres.json`), ni una sesión abierta, en curso, con una rama sin integrar o que alguien siguió después de la última corrida. Si algo no se puede comprobar, no se toca.
- **Leer un transcript de `projects/`:** siempre con `electron/transcript-zst.ts` (`abrirTranscript`, `estadoTranscript`, `leerTranscriptSync`, `hayTranscript`, `nombresTranscript`), nunca `open`/`stat`/`readFile` directo: se pide la ruta del `.jsonl` y sale lo mismo esté comprimido o no. Lo que necesita el archivo de verdad (`claude --resume`) llama antes a `restaurarTranscript`.
- **No se pierde nada:** el original se borra recién después de releer el comprimido del disco y compararlo byte por byte. Con los dos en la carpeta gana el original. `tests/comprimir-transcripts.test.ts` mata el proceso en cada paso y compara todos los lectores antes y después.
- **Los resultados repetidos no se deduplican:** zstd ya los junta; medido el 2026-12-22 sobre 77 transcripts, deduplicar encima bajaba sólo un 2 % más y obligaba a reescribir archivos de Claude Code.
