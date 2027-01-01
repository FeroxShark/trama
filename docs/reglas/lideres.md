# Reglas: lideres

Salieron de `AGENTS.md` (sección «Cómo se trabaja» y «Mapa rápido»): van enteras, sin resumir.

## Líderes: carpeta, cola, cuenta, actividad y título

- **Carpeta del líder nuevo y retirados:** el selector arranca siempre en «Auto» (`lider:nuevo` con `auto: true`; el main infiere con el registry de
SU máquina, `app/electron/carpeta-auto.ts`, sin modelo); lo elegido a mano manda. Un proyecto `estado: retirado` no se infiere ni se ofrece, y lo
que corrió ahí se ve en la carpeta de su `reemplazado_por` (`app/electron/reemplazos.ts`; el `proyecto` del hilo no se toca: es el de `pa`).
El riel ubica a un líder por worker, primer mensaje o lo movido a mano, nunca por su cwd. Detalle en `docs/estado/carpeta-auto-y-retirados.md`.

## Cola de mensajes del líder

- **Cola de mensajes del líder (`app/electron/cola.ts`, se ve en `app/src/hilo/Bandeja.tsx`):** lo encolado con el líder trabajando sale TODO JUNTO en un solo
mensaje (`juntar`), nunca uno por turno. Por defecto se entrega a mitad del turno, sin interrumpir, en el próximo límite de
herramienta (`lider.mandarDirecto`, tras `AGRUPAR_MS`, 8 s, que deja editar antes de que salga y se reinicia con cada cambio); los motores sin ese canal (locales) lo entregan al
terminar el turno. Ya no hay "Mandar ya" aparte: Ctrl+Enter es un Enter más. El mensaje no está en el chat hasta que entra: vive en la solapa de arriba de la caja, con Editar, Borrar y «Enviar ahora» (corta el paso, siempre preguntando).
Nunca se pierde: en disco está todo lo que no entró, con su error e imágenes (`camino`, cada imagen en su archivo). Lo ya pasado al stdin no se puede retirar: queda en la solapa como «Enviado». Detalle en `motor/docs/traspaso.md`.

## Cuenta de cada chat

- **Cuenta de cada chat (Claude):** la principal («Usar esta» en el riel y en Plan y cupos, `cuentas preferir`) vale para los chats nuevos, los workers
y los que ya existen, desde su próximo mensaje y con la misma conversación (`cuentaQueToca` en `uso-cuentas.ts`, `seguirPrincipal` en `lider.ts`). La
elegida a mano en un chat (`CuentaLider`, `lider:cuenta`; `Guardado.cuentaFija`) queda; elegir la principal es volver a seguirla. Un turno en curso no
se corta. Si la principal no puede seguir la conversación (sin sesión o vencida, o su carpeta no la ve), el chat queda con la que tenía y lo dice. La principal
sólo la cambia la persona: nunca por el cupo. Un worker de la cuenta de siempre no hereda el `CLAUDE_CONFIG_DIR` del líder (`heredaCuentaClaude`).
Una sesión vencida se muestra como «Sesión vencida» (`sesionClaudeVencida`: sólo la fecha `refreshTokenExpiresAt`; `claude auth status` sigue
diciendo `loggedIn: true`). Los campos de cuenta de `lideres.json` se leen en `leerGuardados`; `tests/guardados-cuenta.test.ts` exige que todo campo de `Guardado` vuelva. Con la cuenta del chat en el tope (≥ 80 %), `OfertaCuenta` (`ofertaDeCambio` en `barra/cupos-riel-logica.ts`) ofrece pasar a otra con lugar: sólo
ofrece, nunca cambia sola. Toda cuenta muestra 5 h y semana juntas, y «sin dato» si falta una (`carrilesCompletos`, `Mini` del riel): nunca el renglón vacío. Lo controla `tests/oferta-cuenta.test.ts`.

## Reinicio y actividad de los líderes

- **Reinicio y actividad de los líderes (`app/electron/actividad-lider.ts`):** la `actividad` de un líder de la app es su último turno real, nunca
que se haya levantado su proceso. `reanudarDormidos` sólo levanta a los dormidos con un turno en las últimas 24 h, o workers vivos, o cola; el resto
queda sin proceso y su próximo mensaje hace `--resume`. «Limpiar chats» (`src/barra/Limpiar.tsx`, lógica en `limpiar-logica.ts`) archiva los quietos.
(En este repo no hay `docs/estado/`: lo que ve el usuario de esto está en `src/barra/CONVENCIONES.md`.)

## Títulos de los chats (líderes) estables

- **Títulos de los chats (líderes) estables (`app/electron/titulo-estable.ts`, instancia en `titulo-fijo.ts`, `titulos-fijos.json`):** un título ya mostrado no se
recalcula en un arranque, reinicio del motor ni relectura del transcript. Lo puesto a mano en Claude Code (`/rename`, `name` de la sesión) manda y no se
pierde si deja de verse; el recorte del primer mensaje (provisorio) sólo lo reemplaza el primer título bueno (`ai-title` o generado), y ése queda. El rename desde
Trama vive en `nombres.json` (`titulos`) y gana en la barra. Cualquier reparación de títulos (`corregirBasura`) sólo toca lo automático (`tienePropio`).
Un título nuevo del líder pasa por `titulosFijos.titulo`, no por `tituloLider` a secas. Lo controla `tests/titulo-estable.test.ts`.

## Nombres sueltos de archivos en el chat

- **Un archivo nombrado sólo por su nombre (`a.wav`, en código en línea o en una lista) se vuelve tocable** si el main confirma (`archivo:existen`, `app/electron/archivo-existe.ts`: sólo dice archivo o carpeta, nunca lee) que existe en una carpeta absoluta que el mismo mensaje nombra o, después, en la del chat (`app/src/hilo/nombres-sueltos.ts`, dibujado por `NombreSuelto` en `Texto.tsx`). No se busca en el resto del disco; un nombre con `..` o separadores no se resuelve. Se abre como cualquier ruta absoluta (`ArchivoEnLinea`). Lo controla `tests/nombres-sueltos.test.ts`.

## Esfuerzo, Ultracode y Fast del chat

- **Esfuerzo (`app/src/hilo/Esfuerzo.tsx`, lo puro en `app/electron/esfuerzo-extras.ts`):** el menú del modelo es sólo de modelos (nada de esfuerzo adentro). El esfuerzo es el chip de al lado: abre un popover con un deslizador (un punto por nivel de `effortsOpciones(modelo)`; color de frío a caliente con tokens, siempre con el nombre en texto), y la rueda sobre el chip sube o baja el nivel sin abrirlo. Con la barra apretada (`data-nivel` 2 y 3) el chip queda en las barritas. Un modelo sin niveles no lleva chip.
- **Ultracode y Fast** (sólo modelos de Anthropic; Fast, sólo Opus y Fable) van abajo del deslizador y se guardan por líder (`Guardado.ultracode` / `fast`, `lideres.json`; `Lider.ultracode` / `fast` en la lista). Se cambian por `lider:extras` (`lider.cambiarExtras`): con proceso vivo, `apply_flag_settings` con `ultracode` / `fastMode` y, para Ultracode, `get_settings` (`applied.ultracode`) para ver si quedó en vigor (claude 2.1.329 contesta `success` siempre); si no queda, no se guarda y el popover dice por qué. Fast además va en el arranque (`--fast-mode on`); Ultracode se pide tras cada arranque. Un `effortLevel` en vivo apaga Ultracode en Claude Code: `cambiarEnVivo` lo vuelve a pedir. Lo cubren `tests/esfuerzo-extras.test.ts` y `tests/lider-extras.test.ts`.

## Bitácora de la sesión del líder (`pa --sesion`)

- **Un `.md` por sesión de líder** en `<estado de la app>/sesiones/<session-id>.md` (`~/.local/state/hilos/sesiones/`; `HILOS_STATE` manda; modo 0600). Lo arma `app/electron/cli/pa/sesion.ts`. La sesión sale de `PA_JEFE_ID` o de la sesión de Claude de arriba (`jefeId`); `--id <session-id>` la fuerza.
- **Automático** (el líder no lo escribe): *En curso*, *Espera integración* e *Integrado* se arman desde las corridas de ese `jefe_id` (últimos 3 días) cada vez que una corrida suya arranca o termina (`lanzar.ts`), se integra o se revierte (`anotarIntegrada` en `ramas.ts`) y en cualquier `pa --sesion`. Un `--parar`, `--archivar` o `--descartar` no refresca: se ve en el próximo evento o con `pa --sesion`.
- **Manual**, una línea por comando y sin leer el archivo: `pa --sesion anotar [--objetivo] [--pedido] [--hecho] [--pendiente "…" [--tablero N]] [--no-perder]` (se combinan y repiten) y `pa --sesion cerrar pN`. Los pendientes llevan número estable `pN` (los cerrados quedan `[x]`); lo abierto sin `(#tablero)` se lista al final como «sin número del tablero» para pasarlo a `tablero agregar`. Topes: pedidos 15, hecho 25, no perder 25, 5 pendientes cerrados; los abiertos nunca se recortan. Escritura bajo lock y atómica.
- **Compactar** (`motor/hooks/nota-compactar.mjs`): `SessionStart(compact)` devuelve primero la bitácora (tope 8 000 caracteres) y después la nota si la hay; con bitácora, el pedido de la nota (fuerte y suave) pide sólo lo que está a medias, el próximo paso, rutas o ids y qué no hacer; un worker (`PA_WORKER=1`) recibe ese mismo pedido corto. Los recortes (`nota-compactar-textos.mjs`) van por secciones: la nota nunca pierde «Qué sigue» ni «Qué NO hacer», y la bitácora nunca pierde los pedidos (salen antes Hecho, Integrado y los pendientes cerrados). Si el candado de la nota no se libera vuelve la bitácora y la ruta de la nota. `PreCompact` comprueba que la nota esté en disco y, si no, deja una línea «Aviso de Trama» en Pendiente (con el lock de `pa --sesion`; se va sola cuando vuelve a haber nota). Lo que el hook no pudo hacer queda en `<estado>/notas/avisos.log`. Un candado `<sesión>.devuelta.lock.d` de más de un minuto es huérfano y se descarta (de a un proceso, con el lock de su ruta). Un `resume` o `startup` no la devuelve (el hook sólo se registra con matcher `compact`). En lo que lanza Trama (líder o worker) el hook está dos veces, el registrado por la persona y la copia de `--settings` (`--de-trama`, con el umbral del modelo): `TRAMA_NOTA_SESION` lleva el id de esa sesión y ahí corre sólo la copia.
- **El resumen y la vuelta:** el stdout de `PreCompact` (texto plano, salida 0) son las instrucciones del resumen de Claude Code: `textoInstruccionesResumen` le pasa los ids de los workers vivos y por cobrar, las ramas sin integrar, «No perder» y el «Qué NO hacer» de la nota (tope 6 000; los ids no se recortan). Lo que vuelve pide empezar con «Retomo X, falta Y», salvo en un worker, sin una persona en la conversación o si el turno compactado a la mitad lo abrió un aviso automático (`pideRetomo`). La bitácora vuelve sin la línea «_Actualizada…_» ni los Integrado que Hecho ya cuenta. **No se frena la compactación** durante un `pa --integrar`: en 195 compactaciones reales ninguna cayó en medio de uno, y frenar el `/compact` que encola Trama (una vez por ciclo) lo perdería.
- **La nota en el chat** va plegada en `TarjetaNota` (`CuerpoTexto` de `Turno.tsx`, también en el recorrido de un worker) y copiar una respuesta no se la lleva (`sinNotaCompactar`).
- **Lo controlan** `tests/pa-sesion.test.ts` y `tests/nota-compactar-hook.test.ts`. Pendiente: ruta clickeable o pestaña «Sesión» en el panel del líder.

## MCP de Trama: líderes desde afuera

- **Herramientas** (`app/electron/cli/mcp-trama.ts`): `listar_lideres`, `leer_lider`, `mandar_mensaje` y `abrir_lider`, para que una sesión suelta haga de puente. Canales del motor `lider:listarAgente`, `lider:leerAgente`, `lider:encolarAgente` y `lider:abrirAgente` (`local` en `maquinas-contrato.ts`, no de la ventana). La lógica es `app/electron/lideres-mcp.ts` (tests `lideres-mcp`, `mcp-trama`, `nucleo`).
- **Sólo líderes de la app** (`lideres.json`), sin el analista, con el nombre y el proyecto que muestra la barra. Lo de Privado no existe para estos canales: sus chats no están ahí y además se descarta todo líder con carpeta dentro de la bóveda.
- **Estado:** `esperando_al_dueño` es un pedido sin contestar, o un turno terminado con la última palabra del líder (vivo o hace menos de 48 h). **Autor:** los avisos de Trama, las revisiones y lo que llega por el MCP son `aviso`, no `dueño`.
- **Por nombre:** igual sin mayúsculas ni tildes; si no, el único que lo contiene. Con cero o varios no se manda nada y el error lista nombre, proyecto y sid.
- **Abrir:** proyecto del registry, modelo que no saque `excluir`, mismo camino que `lider:nuevo`. Nace en `auto` (Claude; con un modelo local, Ollama o Codex, `default`; Gemini, OpenCode y DSH no tienen modos), nunca en bypass. `auto` no es un modo de la app: se guarda `default` con `permisoAuto` (la ventana dice «default»), que se borra al cambiarle el modo a mano. Tope de 5 por hora en todo el motor (`aperturas-mcp.json`).
- **Un worker no abre líderes:** el MCP mira `PA_WORKER` en su entorno y, en Linux, en los tres procesos de arriba; en Codex lo pasa `env_vars`. Es un freno contra accidentes, no una barrera contra quien habla directo con el socket.
- Todo lo que un agente le escribe a un líder lleva el rótulo «Mensaje de … (por el MCP de Trama)».
- **Reintentar no crea dos cosas (2026-12-21, #3071):** toda herramienta que crea algo (`lanzar_worker`, `encargar_orquestador`, `abrir_lider`, `mandar_mensaje`) manda una clave única (`unaVez` de `cli/mcp-trama.ts`, `cli/llamada-unica.ts`). Si no hubo respuesta (`SinRespuesta`, `pa` cortado o `notifications/cancelled`), la clave queda una hora en `<estado>/mcp-llamadas/` y la misma llamada la repite; con respuesta se olvida. Del otro lado: `pa` reclama `PA_ID_RESERVADO` una sola vez (con jefe local no pide `TRAMA_WORKERS_REMOTOS`), `orquestador.encargar` busca por `clave` (es el id del encargo nuevo), `workers:entreMaquinas` por `pedido.id` y los dos canales `lider:*Agente` por `porClaveUnica`. Una herramienta nueva que cree algo sigue el mismo camino (`crearEnMotor`).
- **El resultado de un worker en el aviso** lo arma sólo `resultadoEnAviso` (`avisos-worker.ts`), corra acá o en otra máquina. Si no entra entero dice de dónde leerlo: `pa --hilo <id> -n 2 --tope 0` o, de otra máquina, el archivo de `<estado>/workers-resultados/` (se borra a los 14 días).

## Una pregunta contestada escribiendo en el chat

- **Decide el líder que preguntó**, nunca la interfaz: con preguntas abiertas, cada mensaje de la persona le llega con una nota adelante (`[trama] Nota interna…` hasta la primera línea en blanco; `notaDePreguntas` en `app/electron/preguntas-chat.ts`) con id, texto y opciones. `sinAviso`, `limpiarTextoUsuario` y `tema.ts` la sacan de todo lo que se ve.
- **Cierra con `contestar_pregunta`** (MCP de Trama, canal `lider:contestarAgente`): id abierto en ese chat y una cita con palabras enteras de un mensaje posterior a la pregunta; si no, se rechaza. Un worker no puede usarla. Nada se cierra por tiempo, por parecido ni con otro modelo.
- **`AskUserQuestion` frena al CLI:** un mensaje escrito con la pregunta abierta sólo entra con el próximo resultado de herramienta. Por eso se escribe el mensaje y después un `deny` con el texto `SUELTA`. La pregunta queda «suelta»: abierta para la persona, sin nadie esperándola; tocarla después le manda la respuesta al líder como un mensaje por la cola.
- **Qué está abierto lo dice sólo el motor:** la vista (ventana, celular) reemplaza su lista con `lider:pendientes` (`ponerPedidosAlDia`, `src/hilo/vivo.ts`) al abrir el chat, al volver la conexión y cuando una respuesta no salió; si el stream trajo un cambio mientras la lista viajaba, la pide de nuevo. Contestar algo que ya no está abierto se rechaza (`main.pedidoYaCerrado`; en el tablero, con `siAbierta`): nunca se pinta «contestaste» de una respuesta que no llegó.
- **Se va sin respuesta** («No se contestó») cuando el líder la retira (`contestar_pregunta` con `retirar: true`), al cerrar el chat y, en el chat de antes, cuando sigue en otro líder. `/compact` no la toca.
- **Entera siempre:** la entrada y las respuestas de `AskUserQuestion` no pasan por los recortes de herramientas (`detDe`, `colaDe`); título, opciones y aclaraciones van completos y el contexto largo se pliega con «ver más». Lo cubre `tests/preguntas-reportes.test.ts`; captura `HILOS_VARIANTE=larga scripts/captura.sh lider-preguntas`.
- **Estado en `preguntas-chat.json`:** sobrevive a reinicios y a la compactación. Lo cubren `tests/preguntas-chat.test.ts`, `tests/preguntas-chat-nucleo.test.ts` y, de punta a punta, `app/scripts/prueba-preguntas.mjs` (requiere build).

## Desde qué aparato escribe la persona

- El aparato se toma al mandar (`app/electron/desde-donde.ts`), viaja con el mensaje (también por la cola y desde otra máquina) y va en la misma nota interna que las preguntas, sólo la primera vez, al cambiar de aparato y tras compactar (`desde-donde.json`). Sólo lo que escribió la persona; nunca en Privado ni delante de un comando.
- Informa, no autoriza. Sin IP, usuario ni id de Tailscale; lo que no se sabe es «desconocido». Lo cubre `tests/desde-donde.test.ts`.

## Aviso al celular de un líder sin contestar

- **`app/electron/sin-contestar.ts`** (cableado en `nucleo.ts`, corre en el motor): un reloj y texto que ya existe, sin ningún modelo. Arranca al terminar un turno (`fin`) o al quedar una pregunta o un permiso abierto (`permiso`). Lo cancela cualquier mensaje a ese líder (mandar, rebobinar, la cola, contestar el pedido), otro turno o cerrarlo / archivarlo; «visto» no. No avisa con workers vivos (también los encargados a otra máquina), tareas de fondo, subagentes o mensajes en cola (con una pregunta abierta sólo cuenta la cola: el turno está frenado por el dueño).
- **Turno terminado:** al vencer el plazo, `pideRespuesta` busca preguntas y pedidos explícitos en español o inglés en el final (700 letras) del último mensaje del líder, sin las preguntas que se contestan solas ni las ofertas («si querés, puedo…»). Ignora el código (salvo comandos `! …` para el dueño), las direcciones de enlaces, las citas entre comillas y los pedidos negados. Ante la duda, avisa; sin pedido, quita la espera. Los permisos y las preguntas abiertos siguen avisando aunque su texto no tenga esas señales.
- **Por qué está quieto (`espera.ts`):** `pide`, `pregunta`, `corto` o `listo`, y aparte `sigueSolo` (tarea de fondo u hora programada). Se lee una vez por turno terminado, nunca por sondeo. Abrir el chat apaga sólo `listo`; lo demás, contestar, escribir o que vuelva a trabajar. Tras reiniciar se recuperan `pide`, `pregunta` y `corto` de los chats vivos de las últimas 48 h. `listo` no cuenta como «te necesita» (avisa igual).
- **Un aviso por turno**, guardado en `sin-contestar.json` del estado (sin texto del chat, salvo la pregunta): un reinicio no lo repite ni lo pierde; sin archivo no se avisa de nada viejo; pasadas 2 h del plazo (PC apagada) se descarta.
- **Privado y el analista:** `mirarLider` sólo lee a quien está en `lideres.json`; de lo demás no se toca ni el nombre.
- **Envío:** `POST <panel>/api/trama/sin-contestar` con `X-Panel: 1` y `{origen, sid, turno, lider, proyecto, texto, cache_vence, minutos}`; `texto` en plano, hasta 300 letras (`preguntaDe`, la misma pregunta que muestra el panel del chat, desde el principio; lo que sobra se corta al final); 10 s de tope, 3 reintentos (30 s, 2 min, 5 min) y una línea en el log sin el texto.
- **Ajustes > General:** `sinContestar` en `preferencias.json` (`activo`, `minutos` de 5 a 240, `panel`); sin dirección no manda nada. La dirección nunca va al repo (es público).
- **`fondoAbierto`** repite las formas de `tareasDeFondo` (`src/hilo/fondo-logica.ts`): si cambia uno, cambia el otro. Lo cubre `tests/sin-contestar.test.ts`.

## Skills que casi no se usan: sólo por nombre (2026-12-21)

- **Qué hace (`app/electron/skills-lider.ts`):** un líder de Claude lleva en `skillOverrides: "name-only"` (dentro de su único `--settings`, `settingsLider`) las skills que los líderes usaron menos de 3 veces en 30 días y se listaron en 10 sesiones o más. Claude ve el nombre y la puede cargar igual con la herramienta Skill; no viaja la descripción, ni al arrancar ni al retomar después de compactar.
- **De dónde sale:** del registro histórico (`historial.ultimos(30, "lider")`, sólo nombres y cantidades), resumido una vez por día en `$HILOS_STATE/skills-uso.json`. Sin ese dato no se recorta nada. Nunca una lista escrita a mano: Trama la usan otras personas.
- **La persona manda:** `~/.config/trama/skills-lider.json` (Windows: `%LOCALAPPDATA%\trama\config\skills-lider.json`), todas las claves opcionales: `{ "activo": true, "minimo_usos": 3, "completas": ["una"], "solo_nombre": ["otra"] }`. `activo: false` vuelve a mandar todas enteras. Lo que ya está en `skillOverrides` de sus settings de Claude Code no se pisa y lo apagado en Trama sigue apagado.
- **Misma lista en todas las vueltas de un chat:** la elección se guarda en el líder (`Guardado.skillsNombre`) la primera vez que se lanza. Cambiar la lista al retomar no rompe la caché (medido con 2.1.353), pero así tampoco cambia lo que ve.
- **Lo que no alcanza:** las skills de plugins (Claude Code no les aplica `skillOverrides`) y las ya usadas en el chat, que Claude Code vuelve a adjuntar al compactar (hasta 5000 tokens cada una y 25 000 en total, sin opción para bajarlo).
- Lo cubren `tests/skills-lider.test.ts` y `tests/lider-extras.test.ts`.

## Cambiar de modelo a mitad del chat y releer todo (2026-12-22)

- **Lo que se midió** (transcripts reales, Claude Code 2.1.301 a 2.1.353): cambiar el esfuerzo conservó la caché 36 de 36 veces (Opus 5.5 y 5.6, Fable 5.2, Sonnet 5.5, Haiku 5.5); cambiar de modelo la perdió 37 de 39; pasado el plazo, 185 de 185.
- **El aviso** sale antes de mandar y sólo en un chat largo (`CHAT_LARGO`), al cambiar de modelo o de esfuerzo en un modelo de `ESFUERZO_PIERDE_CACHE` (`electron/cache-perdida.ts`, el único lugar, con la medición al lado). Un modelo desconocido o de otra empresa no avisa por el esfuerzo: mejor callar que decir algo falso. Mandar con el aviso a la vista es aceptarlo, y en ese chat no vuelve a salir (`src/hilo/aviso-cambio.ts`).
- Se compara con el modelo del último pedido contestado (`cacheDe`), no con `l.modelo`: con el proceso vivo ése cambia en el acto y el aviso se iría solo.
- **El motivo que muestra el chat** (`Mensaje.cachePerdida`) sale de los tokens leídos contra los escritos en ese turno, no del último cambio. Si no se sabe, dice que no se sabe; si ya había vencido, el motivo es el tiempo aunque también cambiara el modelo.
- Lo cubren `tests/cache-perdida.test.ts` y `tests/aviso-cambio.test.ts`.

## «Me voy a dormir» (2026-12-22)

- **Qué es (`src/hilo/Dormir.tsx`):** la luna de la cabecera (en el celular, en el «⋯») abre, en el lugar de «Cómo va», la hora de vuelta y qué puede decidir solo el líder. Seguir con lo pendiente e integrar vienen marcados; publicar, borrar y gastar plata, nunca (`PERMISOS_DE_SIEMPRE`). Son instrucciones al líder en un mensaje común del chat, no un candado.
- **El mensaje sale por la cola**, no por `enviar`: no toca el borrador ni los adjuntos de la caja. Si no entra, la ausencia no queda guardada.
- **Dónde vive:** `Guardado.ausencia` (`electron/ausencia.ts`, canal `lider:ausencia`): se ve igual en la PC y en el celular. Sólo los días enteros van al plan de `pa --plan ausente`; al volver antes se sacan los que agregó y no pasaron.
- **La vuelta:** el primer toque después de 30 minutos, «Ya volví» o abrir el chat pasada la hora muestran «Mientras no estabas»: 5 líneas a lo sumo (`resumirNoche`), con al menos una de lo hecho, lo que falló y lo que te toca, y «Ver todo» abre «Cómo va». Mandar un mensaje también es haber vuelto.
- Lo cubren `tests/ausencia.test.ts` y `tests/estado-chat.test.ts`; se mira con `scripts/captura.sh lider-estado HILOS_VARIANTE=<dormir|dormido|noche|noche-doce>`.

## Que retomar un chat largo no gaste de más (2026-12-22)

- **Compactar quieto (`electron/compacta-quieto.ts`, cableado en `nucleo.ts`):** 5 minutos antes de que venza la caché de una hora, un líder de Claude quieto se compacta una vez; si nadie le escribe, otra vez recién cuando volvió a crecer a 1,5 veces lo que dejó la anterior (avisos de workers). Sólo si el ahorro esperado pasa el costo (`cuentaCompactar`, con los números medidos y sus fuentes al lado: desde unos 109.000 tokens, 90.000 con «Me voy a dormir», donde alcanza con 5 minutos quieto). No lo hace con workers, tareas de fondo, algo en la cola, texto sin mandar, una pregunta abierta (también en el texto del último mensaje) ni con la caché ya vencida.
- **Nunca dos veces sin que la persona escriba:** `Guardado.compactado` se pone con cualquier compactación y lo borra `personaEscribio`. Su turno no pone al chat en «te espera» (`quietas` de `espera.ts`).
- **Si la anterior dejó el contexto alto (#2598):** `limiteAuto` (`nota-compactar-main.ts`) pasa del umbral de fin de tarea al fuerte y, si tampoco alcanza, deja que compacte Claude Code en su tope. Lo que dejó es `Guardado.dejo`.
- **«Seguir con otro modelo» (`src/hilo/SeguirCon.tsx`; la lógica, `seguir-con.ts`):** una grilla de cajas iguales, dos por fila en el celular. Cada caja dice el modelo y la empresa, del catálogo (`empresa` de `opciones.tsx`): nada de para qué sirve, porcentajes ni recomendados, y nada marcado al abrir. La misma ventana la usan la revisión de un plan y el debate.
  - **Disponible** (`motivoDe`): con sesión, con plan y con cupo medido por encima de `POCO_LIBRE`. Sin dato no cuenta: Grok, los locales y OpenCode gratis van sólo en «Todos». El resto lleva una palabra con su ícono y, al tocarlo, por qué y cuándo vuelve.
  - **ChatGPT gratis** es «Sin plan»: el `planType` de Codex (`electron/cli/cupo-codex.ts`) viaja como `plan` de la suscripción en `reparto --cupos`. El de un rollout viejo no vale.
  - **Capturas:** `lider-avisos` con `HILOS_VARIANTE=seguir-con|seguir-con-todos|seguir-con-nadie`.
  - **Un chat que se maneja desde la app de Claude (`remota`):** Trama sólo lo lee; «Seguir acá en un chat nuevo» abre la misma ventana (`de="remota"`, sin «Estás acá»: vale el mismo modelo). El original sigue vivo, así que conserva nombre, fijado y preguntas; el nuevo se llama igual con «↳ » y su resumen le dice que no toque nada hasta el próximo mensaje (`sigueAbierto`, `nombrarDesde` en `lider.ts`). Lo cubre `tests/celular-lideres.test.ts`; captura `lider-celular`.
- **Mientras el chat puede seguir, nada de carteles de cupo (`TarjetaCierre.tsx`, `soloDePoco` en `avisos.ts`):** ni la tarjeta encima de la caja ni el renglón «usaste N %». La tarjeta sale sin cupo, cerrando y guardando, o con un turno que el límite rechazó y sigue sin contestar; el cupo se ve en la barra, en Uso y en Misión.
- **«Seguir en un chat limpio» (`electron/chat-limpio.ts`, canal `lider:limpio`):** nunca automático. Los workers del chat viejo pasan al nuevo por `<estado>/sigue-en.json` (`jefe-vigente.ts`): todo el que lea un `jefe_id` lo pasa por ahí (`jefeDePa` en `pa`). Lo que el viejo lance después es suyo. También se mudan los avisos sin entregar, la cola, lo programado, los encargos y la bitácora.
- **Lo que se escribe en otro lado:** cada vista dice por `lider:escribiendo` en qué chats hay algo sin mandar (`src/hilo/escribiendo.ts`, nunca el texto); el motor lo cuenta por vista (`crearEscribiendo`) y no compacta.
- **Workers en otra máquina:** el encargo guarda `jefe_ahora` (`nucleo.ts`) y a la otra máquina se le sigue diciendo el líder que lo encargó, que es lo que ella comprueba.
- **Nombres (`nombresLimpio`):** el nuevo se queda con el nombre y el de antes pasa a «… (anterior)». `mandar_mensaje` por nombre o por el sid viejo llega al nuevo (`resolverLider`, `ultimoDe`); el de un worker, al líder que hoy lo tiene.
- **Lo que se ve (`src/hilo/ChatLimpio.tsx`):** una línea debajo de la caja; «Ahora no» guarda `limpioNo` (cuántas compactaciones llevaba) y no vuelve hasta la próxima. El borrador pasa a la caja del nuevo. Capturas: `lider-limpio` con `HILOS_VARIANTE=nuevo|viejo`.
- Compactar quieto viene prendido y la oferta del chat limpio, **apagada** (Ferox, 2026-12-23: interrumpía; no volver a prenderla de fábrica). Se cambian en Ajustes > Modelos (`compactar_quieto` y `chat_limpio` en `modelos.json`). Lo cubren `tests/compacta-quieto.test.ts` y `tests/chat-limpio.test.ts`.

## «Cómo va»: lo hecho, lo que corre y lo que te toca (2026-12-21)

- **Qué es (`src/hilo/EstadoChat.tsx`):** arriba de la caja de un líder, la tira «Esperando 3 workers» (hasta 3 con nombre y estado; con el líder respondiendo o en el celular, sólo el renglón de arriba) y la tarjeta con Hecho, Corre ahora y Te toca a vos. Se abre tocando la tira o con «Cómo va» de la cabecera (en el celular, en el «⋯»). **Nunca se abre sola**, ni en la PC ni en el celular (Ferox, 2026-12-29: «siempre me ocupa vista y sólo lo oculto»). Al volver después de 30 minutos, si hay algo nuevo, el botón lleva un punto (en el celular, el «⋯»; `estado-chat-vuelta.ts`) que se va al abrirla. Lo único que aparece solo es «Mientras no estabas» de «Me voy a dormir», y se cierra al mandar un mensaje.
- **De dónde sale:** de `sesion:leer`, los hilos y el tablero, armado en `estado-chat-logica.ts` (puro). Ningún modelo ni canal nuevo. «Te toca a vos» cuenta sólo lo de ese chat y queda fuera de lo que se desplaza: se ve siempre.
- **Textos llanos:** `textoLlano` saca números de corrida, commits, ramas y archivos. El número se ve con «Ver números» y se copia con un toque.
- **Sin relojes propios:** la vuelta se mira en el primer toque o foco (`useVuelta`); los «hace 12 m» usan `Reloj` y lo único que gira es `Girando` (`latido.ts`). Nada de animaciones infinitas de CSS.
- Lo cubre `tests/estado-chat.test.ts`; se mira con `scripts/captura.sh lider-estado HILOS_VARIANTE=<uno|doce|largo|abierta|abierta-doce|abierta-vacio|vuelta>`.

## «Mientras dormías» (2026-12-30)

- **Qué es (`src/hilo/dormias/`, lo puro en `logica.ts`):** al volver con 4 horas o más sin usar Trama en ningún aparato (`electron/presencia.ts`, canal `presencia:tocar`, una vez por ausencia), una pila de tarjetas: qué chats trabajaron y, de a una, las preguntas abiertas (las del modelo y las del tablero, con la cuenta de «Misión») en la tarjeta de siempre, marcando y con «Enviar» aparte.
- **No se pone encima:** escribiendo, dictando, adjuntando, con un diálogo delante o si entró tocando un aviso, queda sólo la pastilla «Faltan N» (dura ese día). Cerrar nunca contesta ni esconde una pregunta.
- Lo cubren `tests/dormias.test.ts` y `scripts/prueba-dormias.mjs`; se mira con `scripts/captura.sh dormias HILOS_VARIANTE=<0|1|3>[-tarde][-pastilla]`.

## Respuestas largas con «Ver todo»

- **De fábrica, apagado (Ferox, 2026-12-23):** un mensaje se ve entero, mida lo que mida. No volver a prenderlo de fábrica. Lo que sigue vale con «Recortadas».
- **Qué es (`src/hilo/respuesta-larga.ts` y `VerTodo.tsx`):** la respuesta final de un líder que pasa de `TOPE` + `SOBRA` se ve hasta un final de párrafo (o de ítem de lista), con «Ver todo». Si lo que quedaría escondido trae una pregunta, un pedido, un comando para copiar, una advertencia o un error (`esDeAviso`), o una tabla cae en el tope, se ve entera. Ante la duda, entera.
- **La que está llegando** no se recorta ni al terminar: recién al volver a abrir el chat (`acabaDeLlegar`, por el texto, porque al terminar el chat la arma con otra clave).
- **Escondido no es borrado:** lo plegado sigue en la página con `hidden="until-found"`: la búsqueda del navegador lo encuentra y lo abre (`beforematch`). No usar `display: none` ni dejar de pintarlo.
- **La lectura no salta:** todo cambio de alto pasa por `SostenerLectura` (lo da `ChatLider`, dueño del scroll). Lo abierto se recuerda en `localStorage` por huella del texto. Se prende en Ajustes > General, por dispositivo.
- Lo cubren `tests/respuesta-larga.test.ts` y, en la app, `scripts/prueba-respuesta-larga.mjs` (requiere build). Se mira con `scripts/captura.sh lider-larga`.

## La hoja del celular (2026-12-22)
- **Qué es (`src/hilo/HojaCelular.tsx`, lo puro en `hoja-celular-logica.ts`, estilos en `hoja-celular.css`):** sólo con `useAngosto`, la pregunta, el permiso y «Cómo va» son una hoja que sube desde abajo sobre la conversación atenuada; bajada, queda una píldora arriba de la caja. En el escritorio siguen las tarjetas de siempre: nada de la hoja sale de `@media (max-width: 35rem)`.
- **Nunca sube sola (2026-12-23):** una pregunta o un permiso nuevo (al entrar al chat, escribiendo, dictando o sin hacer nada) deja sólo la píldora, con un aro que se apaga solo (`.hoja-senal`) y el anuncio para el lector (`.hoja-voz`): sin mover el foco, sin tapar y sin correr la conversación. La hoja sube cuando la persona toca la píldora. La píldora dice la pregunta (hasta 3 renglones, sin markdown: `enPlano`) o qué pide el permiso. Las capturas `lider-preguntas`, `lider-permiso` y `lider-tablero-dejado` sí la abren solas (`CON_HOJA`: ahí no hay dedo), salvo con `HILOS_VARIANTE` que diga `pildora`.
- **Dictando:** si se abre con el micrófono abierto (`hayGrabacion`), la hoja va `conCaja`: la caja queda a la vista para terminar o cancelar (en angosto, `Dictar` muestra ✕ mientras graba). Lo dictado va siempre al borrador de la caja, nunca al campo de la pregunta.
- **Lo dictado no se pierde (`src/hilo/dictado-chat.ts`, 2026-12-24):** la grabación vive por chat (la `clave` del borrador), fuera de `Dictar.tsx`. Irse con el micrófono abierto para y transcribe a la caja de origen; lo que quedó sin texto espera con Reintentar o Descartar y además en IndexedDB (`dictado-almacen.ts`; lo que se está grabando, cada 10 s), así vuelve tras cerrar la app. Cerrar el chat lo tira con su borrador.
- **Sin tope:** se graba en partes que se cortan en un silencio desde los 45 s y sí o sí a los 120 (ahí con 1,5 s grabados dos veces, y se saca lo repetido). La parte nueva ya graba cuando la vieja para. Se transcriben de a una y entran en orden; una que falla frena la entrega de las de atrás, no su transcripción. El tope de 5 min del motor es por parte. Privado sigue con un solo audio de 5 min.
- **Fotos en la hoja:** como en la bandeja, un renglón por opción.
- **La bandeja «Te necesita» (`necesita.css`, 2026-12-29):** con la escena, la pregunta va arriba de la caja, en el celular y en la PC. Lo que se lee y se elige va en `.tp-rollo`, que se desliza adentro: título, campo propio, lo que corre y la caja no ceden ni quedan tapados, y todo lo que lo contiene tiene que poder achicarse (`min-height: 0`). Con lugar de sobra, las fotos de las opciones van enteras, con la proporción de cada una (`fotos-forma.ts`). En la PC, con todas las opciones con foto, van en columnas iguales a todo el ancho y el nombre va entero (la foto se achica antes que el texto): paradas, foto al costado y nombre al lado (cuatro, de a dos); acostadas y mezcladas, foto arriba y nombre abajo. Los topes miran el alto de la pantalla (`--fp-banda`); en el resto siguen `--fp-alto` y `--fp-tope`. Sin medida en los datos se miden antes de mostrarlas. Con el teclado abierto no se esconde nada. Lo mide `scripts/prueba-pregunta-fotos.mjs`.
- **Título largo (`Preguntas.tsx`):** con `useAngosto` o en una ventana de 34rem de alto o menos, un título de más de 120 letras (60 en una tanda, donde la navegación le saca ancho) va adentro de `.tp-rollo` y se desliza con las opciones en un solo rollo, sin tope ni deslizado propio; la navegación de la tanda queda sola arriba.
- **La pregunta plegada siempre se abre de un toque (`quedaPlegada`, `necesita-logica.ts`):** el teclado (también una pantalla o ventana baja que cuenta como teclado) y la caja con texto deciden si nace plegada o se cierra al escribir en la caja, nunca impiden abrirla; lo único que lo impide es `recogida`. Lo cubren `tests/necesita.test.ts` y `SOLO=larga` de `scripts/prueba-pregunta-fotos.mjs` (muestra `tanda-larga`, celular y PC).
- **El orden es el de la letra, no la sugerida primero (`electron/letra-opcion.ts`):** quedan como las puso quien preguntó y la sugerida se marca donde esté. Si dos o más traen letra propia («B, Manta: …») y ninguna se repite, van por letra. Lo que se manda sale del `id`, nunca del lugar.
- **Tocar una foto la agranda, siempre; nunca elige (2026-12-29: se elegía sin querer).** En grande dice de qué opción es («B, Manta · 1 de 3») y «Elegir ésta» la deja marcada, sin mandar (`FotosElegibles`).
- **Marcar y mandar son dos toques (`seMarca`):** con fotos en las opciones, o con el dedo, el botón de la opción (letra y nombre) sólo la marca (tilde y «Elegida»; la misma la saca) y la manda «Enviar: B, Manta», al lado del campo. Con mouse y opciones sólo de texto, un clic contesta. Vale también en el panel Tablero.
- **Que las opciones se vean sin deslizar:** la foto de la pregunta va chica al lado del contexto; con el grupo angosto (celular, panel del costado) cada opción es un renglón con su miniatura al costado; una foto más alta que 1:2 se muestra desde arriba con un desvanecido.
- **El campo propio (`CampoPregunta.tsx`):** crece hasta el 40 % del alto; con el dedo Enter hace renglón, en la PC manda (Mayús+Enter, renglón); cruz con «Deshacer»; su micrófono usa una clave propia y entra en el campo (el de la caja sigue yendo a la caja). Escribiendo, las fotos se achican.
- **Lo mandado tiene «Cambiar» (20 s):** en un pedido del tablero le borra la respuesta y vuelve con lo que tenía (si ya lo cerraron, deja el texto en la caja); en una pregunta del modelo deja en la caja un texto para corregir.
- **Contestar en la caja con UNA pregunta abierta pliega la bandeja** (`plegar-al-contestar.ts`); con dos o más queda como estaba. Quién la da por contestada sigue siendo el líder. Si la persona toca el renglón, se abre y no se vuelve a plegar.
- **Atrás:** la hoja pone `tramaCapa: "hoja"` encima de la entrada del chat; el Atrás del teléfono la cierra a ella y recién el siguiente cierra el chat.
- **Toque accidental:** lo recién aparecido ignora toques `ESPERA_TOQUE_MS`, y si llega otro pedido el que se mira no cambia (`pedidoVigente`).
- **Permiso:** la descripción la escribe el modelo: se muestra como «para qué», y el comando entero está siempre a un toque («Ver qué corre»). Con un motivo de un hook, o sin descripción, el comando va a la vista. No se dice si se puede deshacer: la app no lo sabe.
- **Cabecera:** flecha (con cuántos otros chats esperan una pregunta o un permiso, `otrosEsperan`), título, contexto, botón de Misión y «⋯». Debajo del título van siempre dos renglones: estado, proyecto y máquina; modelo y esfuerzo. En uno solo se cortaba el nombre del modelo. El proyecto es el único que se achica. El número va dentro del botón de la flecha, y los botones miden `min(2.75rem, 12.5vw)` para que la letra agrandada no se coma el título. «Cómo va», Dormir, Flujo, Archivar y Cerrar están en el «⋯».
- **No falta nada:** `tests/inventario-celular.test.ts` lista cada función del celular (lista, chat y Misión) y dónde queda; si una se mueve, se actualiza su fila.
- Lo cubren `tests/hoja-celular.test.ts` y, en la app (los cuatro casos), `node scripts/prueba-preguntas.mjs`. Se mira con `CELU=412x915 scripts/captura.sh lider-preguntas|lider-permiso|lider-estado`.

## Adjuntar desde el celular (2026-12-22; el menú, 2026-12-23)

- **Qué es (`src/hilo/Adjuntar.tsx`, lo puro en `adjuntar-logica.ts`, estilos en `adjuntar-celular.css`):** con `useAngosto` y `esTactil`, el clip de la caja y del editor de un mensaje abre la caja hacia arriba (`MenuClip.tsx`, dibujos en `iconos-clip.tsx`: Fotos y videos, Cámara, Archivos y, si hay una imagen en el portapapeles, Pegar imagen); en el escritorio es el `<input>` de siempre. Privado no la usa: sólo existe en la ventana de la PC y no importa de `hilo/`.
- **Selectores:** `SELECTORES` dice qué `accept`/`capture` lleva cada opción y por qué (con la fuente en Chromium). No agregarle a «Fotos» un tipo que no sea imagen o video: vuelve el menú de cámara y archivos. El selector se abre en el mismo toque.
- **La tira:** lo elegido se ve al instante; lo que falla queda con su motivo y Reintentar (`colaDeSubidas`). Enviar no espera: con algo sin terminar el mensaje va a la bandeja de salida del chat (`src/hilo/salida.ts`, la conecta `salida-app.ts` y la dibuja `SalidaGlobos.tsx`; `tests/salida.test.ts`): sale solo, entero y una sola vez, y lo que se escribe después espera detrás.
- **El menú no es una hoja:** va adentro de la caja (`.caja`, o el globo `.yo` al editar) y no mueve el chat. Sale de atrás de la caja sólo con `transform`/`opacity` en transiciones de CSS (se corta a la mitad y sigue); la caja pinta su fondo en `::before` y el velo es apenas, el chat se sigue leyendo. No darle `content-visibility`, `overflow` ni `contain` a la caja mientras está: lo recorta. Sin lugar arriba (mensaje editado pegado al borde) se abre hacia abajo. Se cierra con la cruz, tocando fuera, Atrás, arrastrando y Esc; con el dedo no saca el foco del texto.
- **Una cosa a la vez:** con el menú puesto, «Cómo va» no sube solo (`hayAdjuntando`; un pedido nuevo nunca sube); tocar el clip baja «Cómo va».
- **Subir a otra máquina (2026-12-27):** la caja usa la misma cola en la computadora y en el celular (`subidas`): la ficha aparece apenas se suelta, el mismo archivo (nombre, tamaño y contenido) entra una sola vez. A otra máquina o desde el celular el archivo va en partes (`src/datos/subir-por-partes.ts`, las junta `electron/archivos.ts`): el avance es lo que el otro lado ya recibió y la cruz corta la subida. Contra un motor viejo va entero. Lo cubre `tests/adjuntar-subida.test.ts`.
- **Video de más de 25 MB (`src/hilo/achicar-en-turno.ts`, `tests/adjuntar-video.test.ts`):** `prepararAdjunto` lo achica antes de subir con la pieza que trae `src/datos/achicar-cargar.ts` (el único `import()`: no suma al arranque), de a uno. El avance dice «Achicando…» y después «Subiendo…»; la barra y el aro juntan las dos etapas y no vuelven a cero. Quitar y «Mandar sin eso» cortan con `Control.senal`; «Cancelar» el mensaje lo deja en la caja «En pausa» (no es una falla) y arranca con «Seguir» o al enviar. En las copias nada pesa más de 64 MB (`COPIA_MAX`): de un video más grande queda sólo el nombre, para pedirlo de nuevo tras recargar, y lo achicado reemplaza a la copia. Lo compartido desde otra app acepta videos de hasta 100 MB.
- **HEIC/HEIF:** ningún modelo la lee. `prepararAdjunto` la pasa a JPEG donde el navegador la abre (Safari); si no, la rechaza en el momento con su motivo: nunca viaja como archivo.
- Lo cubren `tests/adjuntar.test.ts` y `node scripts/prueba-adjuntar.mjs` (con el dedo; `FOTOS=<carpeta>` deja las capturas).

## Los filos del chat en el celular (2026-12-22)

- **Qué es (`src/hilo/Filos.tsx`, `filos-celular.css`):** con `useAngosto` la lista, el chat y Misión son tres lugares pegados (`data-oculta`, `data-mision`) que `useDeslizar` (`src/deslizar.ts`) mueve con el dedo. En el chat asoma el canto de la lista y el de Misión, con una pestaña que entra en el margen. No usar una tira cortada a la altura de la conversación: parece una barra de desplazamiento.
- **El dedo:** el arrastre empieza en cualquier parte de la conversación, porque en Android el borde es del Atrás. Los filos no se quedan con el dedo (`pointer-events: none`): el toque lo decide `filoTocado`, y lo que se puede tocar debajo tiene prioridad. Código y tablas se quedan con el gesto mientras les quede lugar. Con una hoja del chat arriba no se arrastra nada.
- **El gesto (`deslizar.ts`, 2026-12-28):** el panel acompaña desde los 4 px de costado (`ASOMA`, costado 1,2 a 1) **sin tomar** el gesto: el navegador sigue pudiendo scrollear y, si era scroll, el panel vuelve. Se toma a los 12 px con el costado 1,5 a 1 (ahí va `preventDefault`): con 8 o 10, «10 px de costado y después vertical» se queda sin scroll (medido). No descontar el umbral: lo que el dedo ya llevaba se alcanza en 90 ms (`atraso`) y después va exacto bajo el dedo, también en la vuelta. `alAsomar` prepara el costado; `alTomar` es lo que no puede pasar por un temblor (cancelar el toque largo).
- **Al soltar:** velocidad de los últimos 80 ms (y si el dedo dio la vuelta adentro, sólo la vuelta). Envión desde 0,2 px/ms con 40 px corridos (menos, y «mueve un poco y aparece la otra»); volviendo alcanzan 0,08: gana la vuelta; si no, la mitad, mirando 120 ms adelante. El final arranca a la velocidad del dedo y se puede volver a agarrar; lo poco que ya está volviendo a su lugar no se agarra (ese dedo puede ser de scroll).
- **Topes:** ceden con goma (hasta 56 px) y vuelven, también del lado donde no hay Misión. La caja que se corre de costado se queda con todo su dedo (pasarlo a mitad de gesto pedía manejar su scroll a mano: sin inercia). Nada heredado en la raíz (`user-select`) al arrastrar: en un chat largo son 350 ms por gesto. Se mide con `scripts/medir-filos.mjs`.
- **Los filos:** canto de 2,5 px y pestaña de 7 px (2026-12-28), teñidos con el color del texto para que se noten en claro, oscuro y con fondo. El blanco de toque sigue de 44 px.
- **Misión:** sin líder (chat nuevo, worker suelto) no asoma ni se arrastra. Se monta en un rato libre y queda dormida (`dormida`): lee una vez y no se vuelve a dibujar hasta que se la trae.
- **Atrás:** hoja, Misión, chat, lista. Toda capa nueva usa `useAtrasHoja(abierta, cerrar, capa)` de `src/angosto.ts`, que no deja pasos de más.
- Lo cubren `tests/deslizar.test.ts`, `tests/filos.test.ts` y, con el dedo simulado, `scripts/prueba-filos.mjs` (requiere build; con `SOLO=dedo` sólo el panel pegado al dedo; con `FOTOS=<carpeta>` deja las fotos).

## Páginas anteriores

- **Un chat tapado no pide páginas solo (`noLlena` y `aLaVista`, `seguir.ts`):** con un panel encima la zona mide 0 × 0 y parecería que lo cargado no llena la pantalla; pidiendo igual, con cada mensaje que entraba se cargaba otra página hasta traer el chat entero. Lo que quedó sin pedir se pide al volver a la vista. Lo cubre `tests/seguir.test.ts`; se mide con `scripts/medir-sensacion.mjs --solo scroll` («elementos de chat cargados»).
- **Al anteponer una página (`medirArriba`, `scrollGuardado.ts`):** los mensajes nuevos cercanos se miden antes de compensar (con `content-visibility` cuentan un alto estimado y al corregirlo corren lo que se lee) y el scroll se toca **una sola vez**. No sostener el ancla en cuadros siguientes: tira hacia atrás de quien sigue desplazándose (lo cubre `scripts/prueba-rueda-chat.mjs`, `SOLO=pagina`).

## La rueda y la barra del chat (computadora)

- **Rueda (`src/hilo/rueda-chat.ts`, lo puro en `rueda-logica.ts`):** el oyente no pasivo vive **sólo en `.caja-zona`** (sus `::before`/`::after` en `barra-chat.css` cubren los márgenes a los costados), nunca en `.hilo`: así girar la rueda sobre `.conv-zona` va por el compositor sin esperar al hilo principal cuando el chat trabaja (con el chat ocupado, la espera p95 bajó de ~123 a ~30 ms). El oyente sigue a la zona si el chat se vuelve a crear (uno de terminal que pasa a la app). Sobre lo que flota bajo el chat (`.caja-zona` y sus márgenes) mueve la conversación, salvo que algo bajo el cursor todavía pueda desplazarse para ese lado. Ctrl+rueda y lo que ya la usó (`preventDefault`, el esfuerzo) no se tocan; los diálogos y menús tampoco.
- **Barra (`barra-chat.css`):** la nativa, 16 px fijos con lugar reservado de los dos lados; no va con `pointer: coarse`. El clic en la pista salta ahí.
- **Agarrada (`seg.agarrado`):** no se sigue el fondo y **no se pide lo anterior**: el navegador devuelve el agarre bajo el mouse tras cada página y el lugar saltaría. Se pide al soltarla.
- Lo cubren `tests/rueda-chat.test.ts` y, en la app, `scripts/prueba-rueda-chat.mjs` (requiere build).

## Mensajes de otro líder: nunca pasan por la persona

- **El dato viaja** (`Remitente`, `electron/mensaje-lider.ts`): al modelo va en un sobre (`[[mensaje-de-lider …]]`) que tiene que quedar **al principio** del mensaje. Los puentes (agy, dsh/opencode) no le ponen la nota de «a mitad del turno» ni «Mensaje de <persona>», anotan una entrada por mensaje, y en «lo hablado» no lleva el nombre de la persona.
- **Lo que se guarda para reenviar** (`turnoDe`) va marcado con `paraRelevo`.
- **En un relevo, el resumen y «lo hablado»** el cuerpo va con `> ` en cada renglón (no entre marcas: aguanta el recorte) y sin el nombre de la persona. Lo que recorta por la cola usa `colaDeHablado`.
- **Lo que escribe la persona no cambia de autor:** un sobre pegado sale con una marca invisible (`dePersona`); el rótulo viejo sólo se lee en mensajes anteriores a `desde` (`mensajes-lider.json`).
- Lo cubren `tests/mensaje-lider.test.ts`, las pruebas de los puentes y `tests/cierre-nucleo.test.ts`.

## Audio y video en un mensaje

- `![descripción](ruta)` con extensión de audio o video se reproduce ahí (`app/src/hilo/Medio.tsx`); una ruta suelta entre comillas invertidas de un agente, también (`medio-menciones.ts`). Los bytes van por partes: `/medio` (`remoto.ts`) o el protocolo `trama-medio:` en la ventana (`main.ts`), nunca en base64.
- Permisos: los de las imágenes (`medio-servir.ts`, `zona-remota.ts`, `imagen-autorizada.ts`). Lo cubren `tests/medio.test.ts` y `scripts/prueba-medio.mjs`.

## Las fotos de un chat se pasan de una a otra (un solo visor)

- El visor es uno solo: el marco (`app/src/hilo/Visor.tsx`: barra, título, botones, «más», Esc) con dos contenidos, las fotos (`VisorImagen.tsx`, gestos en `visor-gestos.ts`, cuentas en `visor-zoom.ts`) y lo demás (`VisorArchivo.tsx`: PDF, texto, markdown, audio y video). Se abre con `VerArchivo` (un archivo) o `VerFotos` (bytes). No se hace otro.
- Todo botón que abre una foto lleva `data-imagen-ruta` (archivo) o `data-foto` (bytes, con su `<img>` adentro) y pasa `desde` (el botón): de ahí salen la galería y la vuelta del foco.
- Se recorre junto lo del mismo `.conv`; `data-galeria` arma un grupo propio (las de una pregunta) y `data-galeria="aparte"` además queda fuera de la del chat (las sin mandar).
- En la primera cargada, con mensajes sin cargar arriba, el visor los pide con el evento `trama:anteriores` (lo escucha `Lider.tsx`). Sólo se piden la foto que se mira y sus vecinas.
- Mientras algo se mueve se escribe `transform` directo; React no redibuja por cuadro. La anterior, la actual y la siguiente están montadas, y al pasar no se desmonta la que entra.
- Abre entera; las muy altas (más de 2,5 a 1) llenan el ancho desde arriba y las panorámicas (más de 3 a 1) el alto desde la izquierda (`encuadre`).
- Dedo: un toque esconde o muestra la barra (nunca cierra ni agranda), dos agrandan en ese punto, tirar hacia abajo cierra, y agrandada contra el borde pasa a la otra.
- Mouse: la rueda recorre la que no entra y en la que entra no hace nada; Ctrl + rueda agranda hacia el puntero; arrastrar la mueve; doble clic alterna; un clic al costado cierra.
- Se prueba con `app/scripts/prueba-gestos.mjs`, `prueba-galeria.mjs`, `prueba-visor.mjs` y `medir-visor.mjs` (cuadro por cuadro).

## Lo escrito no se pierde (2026-12-25)

- **Celular (`src/hilo/cajas-locales.ts`):** cada caja va a `localStorage` con cada cambio (texto, `extra` y rutas; las imágenes, a IndexedDB). Cada caja es un papel aparte y cada pestaña recuerda qué decía el suyo: si otra lo cambió o lo mandó y acá no se escribió, la sigue; si se escribió en las dos, quedan los dos. Vence a los 30 días.
- **Nada falla callado:** lo que no sale se dice y no se pierde. Editar que falla vuelve a la caja (`src/hilo/edicion.ts`); borrar de la cola rechaza si no se pudo; sacar una subida la da por terminada y en el celular se corta sola si deja de avanzar (nunca por tardar); lo que espera para salir vive fuera de la vista y sobrevive a cambiar de chat o recargar (`src/hilo/salida.ts`).
- **Adjuntos sin mandar (`src/datos/sin-mandar.ts`):** las fotos de cada caja, también las que viajan, y la copia de lo que se sube van a IndexedDB (7 días, 100 MB). Lo que no entra o sin IndexedDB se dice en la caja; la copia compartida se borra recién cuando hay otra o terminó de subir. Las pruebas recargan de verdad con `tests/navegador-recargable.ts`.
- **Lo que viaja (`src/hilo/envios-borrador.ts`):** al mandar, el texto sale de la caja con `partio` y termina en `llego` o `volvio` (que lo une a lo escrito después). Nada de `setTexto(crudo)` en un `catch`. Uno que falló y se ve en el chat o en la cola sale solo de la caja (`conciliar`).
- **Aparte del texto, en `Borrador.extra`:** la respuesta a medio escribir de cada pregunta (`pregunta-borrador.ts`) y lo editado de un mensaje en cola (`cola-edicion.ts`, que pasa a la caja si el mensaje ya salió).

## La escena mientras trabaja: los datos (2026-12-27)

- **Motor (`app/electron/trabajo-stream.ts`):** de cada línea del stdout saca `EventoTrabajo` («escribe» y «salida», contrato en `app/src/hilo/trabajando-tipos.ts`, espejo en `electron/trabajo-tipos.ts`). Con Claude lee los `input_json_delta` a medio llegar (una pasada, sólo la cola, 8 eventos por segundo); un puente manda el archivo entero. Lo de un archivo de claves (`esSecreto`) no sale, el resto va tapado (`electron/ocultar-secretos.ts`), y nada se guarda ni se registra: `privado/` no lo importa.
- **Archivos de claves:** la regla está en `electron/claves-herramienta.ts` (ruta real aunque el enlace todavía no resuelva, comandos que los nombran; con duda, no se muestra). `lider-arma.ts` no puede importarla (frontera de `privado/`): la recibe con `reglaDeClaves` y con ella la entrada y el resultado de esas herramientas tampoco viajan en `mensaje`/`resultado`. Los enlaces relativos valen desde la carpeta del chat. Una ruta de red de Windows no se mira nunca (mirarla manda las credenciales al servidor) y un chat privado pasa `sinDisco`: en los dos casos se decide sólo por el texto de la ruta. Grep y Glob cuentan también por su patrón de archivos. Si un nombre pinta de clave, se tapan todos los textos entre comillas de lo que queda del renglón. En la cola para una máquina que vuelve (`remoto.ts`) queda sólo el último «escribe» sin terminar de cada chat.
- **Ventana (`app/src/hilo/trabajando.ts`):** `aplicarTrabajo` junta los eventos (vuelve a `sinTrabajo` en cada turno) y `armarTrabajando` devuelve la escena o `null`. Una búsqueda en internet manda sus páginas como «salida», un renglón `título\tsitio` por página. Lo cubre `tests/trabajando.test.ts`.
- **Quien llega tarde pide la foto del turno (`electron/foto-turno.ts`, canal `lider:foto`, `ponerFoto` en `src/hilo/vivo.ts`):** al entrar al chat, al recargar, al volver la conexión o el segundo plano y cuando la lista y el stream no coinciden. Trae desde cuándo, qué hace y lo último escrito o sacado (ya tapado); lo que el stream movió mientras viajaba le gana. `releer` hace releer el transcript cuando el turno se mandó desde otro lado. «Necesita tu respuesta» sale sólo de un pedido real: esperar (`sleep`, `pa --esperar`, `TaskOutput`) es seguir trabajando.

- **Nunca una pantalla vacía en Flow (2026-12-31):** `sed -i` con sustituciones claras da renglones «menos» y «mas» (`cambios`, `comando-logica.ts`); con un guion que no se entiende no se inventa nada. Mientras una escena de consola no tiene contenido ni salida, la tarjeta muestra el comando entero (`Trabajando.comando`: un renglón por orden, sin el `cd` del principio, tapado); sólo lo lee Flow. Si toca un archivo de claves (`claveQueToca`), queda programa y archivo. A un worker le llegan los primeros 600 caracteres del comando (`DETALLE_MAX`, `electron/worker-vivo.ts`).

## Reglas propias y de fábrica de la línea del líder (2026-12-28)

- `~/.config/trama/reglas-lider.json` (`electron/reglas-lider.ts`; canales `orquestacion:estado` y `orquestacion:reglas`, escribir sólo desde la PC) guarda sólo
  lo cambiado: el texto o apagado de `cache`, el texto de `avances` (su prendido es `avances_vivo` de `modelos.json`) y las reglas propias. Con todo de fábrica la
  línea sale byte por byte igual (si no, se rompe la caché). Se lee al abrir el líder, no en cada turno. Con `orquestacion.modo` «propia» o «ninguna», líderes y
  workers sin preset pedido no cargan la skill `trama-orquestar` (el archivo queda instalado: `lineaCache` lo nombra). Lo cubre `tests/reglas-lider.test.ts`.

## Imágenes desde el celular (2026-12-29)

- **Un solo lugar decide:** `electron/imagen-autorizada.ts`. Fuera de la zona remota se ve sólo lo que nombró el tablero, el texto del modelo (respuesta, plan, pregunta) o una herramienta de archivos: en el chat, el worker o el subagente que la muestra. Nunca lo que escribió la persona ni lo que devolvió una herramienta.
- **Un lugar nuevo que muestre una imagen** pide por `imagen:leer` con el `sid` de `SidDelChat` y suma su fila en `tests/imagen-celu.test.ts`.
- **Si no se puede ver,** el cartel dice por qué (`imagen.falta`, `grande`, `protegida`, `noEsImagen`), nunca «se abre en la PC».
- **Cómo se piden (con red de por medio):** por `pedirImagen` (`src/hilo/imagenes-pedir.ts`), nunca `fuente.imagenLocal` desde un componente. Sólo lo que está en pantalla o por entrar (`useCerca`), del tamaño que se muestra, en una cola de dos a la vez (`cola-imagenes.ts`: lo visible primero, las animaciones al final; lo que salió de pantalla sin empezar se saca). El visor no espera en la cola.
- **Un GIF** pide primero `cuadro` y después el entero. **Al ampliar** se ve la miniatura con la medida de la original; copiar y bajar aparecen recién con la original.
- **Guardado en el teléfono** (`src/datos/imagenes-telefono.ts`, IndexedDB con tope): nada guardado se muestra sin que la PC conteste `sinCambio` a su `siMtime`; si la niega o falta, se borra. Nunca lo de Privado ni lo `soloChat`. Lo cubren `tests/imagen-telefono.test.ts` e `imagen-cola.test.ts`.
- **Falta:** en un chat de otra máquina, el motor que reenvía (`electron/maquinas.ts`) no pasa `cuadro` ni el `mtime`: ahí el GIF viaja entero y no queda guardado.

## Modelos que se pagan aparte (2026-12-29)

- **Desde el celular se pregunta siempre** (dueño: «sí pero no automático, te tiene que preguntar»). Manda el motor (`electron/pago-celular.ts`): todo canal que pone un modelo lo rechaza sin `pagoConfirmado` (`main.pagoSinConfirmar`) y la ventana pregunta (`src/datos/pago.ts`, `hilo/PreguntaPago.tsx`). Un canal nuevo con modelo va en `CANALES_CON_MODELO` y en la lista del preload.
- **Nunca automático:** `pa` no lanza uno que la persona no eligió (Ajustes para esa tarea, la ventana o `--ok-dueno`) y `abrir_lider` lo rechaza. `reparto` tampoco lo elige solo. Por tarea, desde el celular se ve apagado.


## Cómo llegan los avisos al chat (2026-12-29)

- **Sin desfile (`src/hilo/avisos-llegada.ts`, lo puro en `avisos-llegada-logica.ts`):** la animación es sólo para lo que llega con el chat a la vista (ventana visible, con foco y un gesto en los últimos 5 min), de a un vuelo por vez; tres o más juntos son uno solo que dice cuántos. Lo que llegó sin mirar (otro aparato, de fondo, el chat cerrado) queda quieto en su lugar, sin ningún cartel encima de la conversación; el lector de pantalla dice cuántos son. «Hasta dónde vio» es la última vez que tocó ese chat en ese aparato (`vistoDe`). Prueba de ventana: `scripts/prueba-avisos-llegan.mjs`.
