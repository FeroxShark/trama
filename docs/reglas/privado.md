# Reglas: Privado

Sección de trabajo privado: una carpeta cifrada (bóveda) que sólo atiende un modelo local. La idea que manda es
**que no pueda filtrarse por construcción**; cada regla de abajo cierra una fuga concreta. Sólo existe en la ventana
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
  EOF de su pipe lo termina y el montaje desaparece. `RLIMIT_CORE=0`.
- `claude` corre sin UID 0, con `--clearenv` y un entorno mínimo (`entornoPrivado`), nunca `entornoLocal`. Lista blanca en
  sólo lectura; `--tmpfs` en `/tmp`, `/run` y `/home`; **nunca `--ro-bind / /`** (dejaría conectables `motor.sock`,
  D-Bus, Wayland y `ssh-agent`). La bóveda es lo único escribible.
- El entorno va por el `env` del spawn, nunca por argv.
- Red cortada por el namespace. Única salida: loopback del namespace → socket unix → `llama-server` en `127.0.0.1`.

## El modelo local

- `privado-modelo.ts` elige: el primer local declarado con todos sus archivos; si no, Qwen 4 (declarado en
  `modelos.json` o, en Linux, con la unit `qwen-llama-server-qwen4.service` instalada).
- Antes de usarlo sondea `/slots`: si contesta 200, expone los prompts de todos los clientes y Privado no lo usa.
- Antes de usarlo le baja el límite de volcado al proceso (`prlimit --pid … --core=1:1`) y lo comprueba en
  `/proc/<pid>/limits`; si no puede, código `volcado`. La unit del modelo debería llevar `LimitCORE=1`, porque un
  reinicio del servicio vuelve al límite de la unit. Por eso la revisión del modelo (`/slots` y volcado) corre antes
  de cada turno, también con el `claude` ya vivo: si falla, el mensaje no se manda.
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
- **Dictar**: `handy --transcribe-file` corre adentro de la bóveda con su `XDG_DATA_HOME` en una carpeta de trabajo que
  se borra entera al terminar. El dictado normal y el historial real de Handy no se tocan.

## Bloqueo

A los 15 min sin uso (ajustable de 1 a 120), con el botón, al ocultar o cerrar la ventana y al recargarse o caer la página. Un turno en curso lo
pospone 30 min como máximo; después se corta y se bloquea. Al bloquear se mata al guardián y la ventana vacía su memoria.

## Pantalla

- Hyprland: `no_screen_share` por dirección de ventana, confirmado con `hyprctl` antes de pintar el chat. Sin soporte,
  aviso con ícono y palabra y decide la persona.
- Bandera `$XDG_RUNTIME_DIR/trama/privado-visible`: los capturadores externos la consultan y no capturan.
- **Moonlight** (`moonlightConectado`, `viaje cliente`): con un cliente conectado quien mira es la persona y Sunshine
  recibiría negro, así que no se oscurece (estado `moonlight`, con aviso) y la bandera se pone igual. Se revisa al abrir,
  cada 15 s y al volver el foco; al desconectarse vuelve a oscurecer según el ajuste. Si no se puede saber, oscurece.

## Probar

- `node scripts/test.mjs tests/privado-*.test.ts` desde `app/`.
- Capturas con datos de ejemplo, sin bóveda: `app/scripts/captura.sh privado` (`HILOS_VARIANTE=bloqueado|crear`).
- En una prueba nunca se abre la bóveda real: se crea una en el temporal. El canario no se imprime ni se escribe.
