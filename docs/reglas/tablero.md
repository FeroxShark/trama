# Reglas: tablero

Salieron de `AGENTS.md` (sección «Cómo se trabaja» y «Mapa rápido»): van enteras, sin resumir.

## «Limpiar» del Tablero

- **«Limpiar» del Tablero (`app/src/paneles/LimpiarTablero.tsx`, lógica pura en `src/datos/tablero-limpiar.ts`, tanda en `src/datos/tablero-tanda.ts`):** cierra en masa a `tirado`, NUNCA borra.
Se sugiere y viene marcado lo desactualizado: proyecto `retirado` en el registry, clave `pa:<id>` con la corrida `integrado` (`pa --hilos`) y prueba que nombra una versión
anterior de Trama; lo demás entra sólo si el usuario lo marca o elige un plazo. El CLI sólo trae `tirar` en lote (`tablero tirar 1 2 3`) y `mover` de a uno, así que se llama por item, de a
4 (`correrEnLote`, con el candado del CLI más no acelera) y con progreso; usa los canales de siempre (`tablero:tirar` / `tablero:mover`), sin canal nuevo ni cambio en `windows/`.
Deshacer reabre la última tanda con `mover --columna=<la de antes>` (se guarda en `localStorage`, caduca al día). Mientras corre, la lista del diálogo queda fija: cada cierre
relee el tablero. Lo cubre `scripts/prueba-tablero.mjs` (tablero temporal) y `tests/tablero-limpiar.test.ts`.

## «Repasar»: las ideas viejas, de a toques

- **Qué entra y qué hace cada botón (`app/src/datos/tablero-repaso.ts`, puro):** las de la columna `ideas` con más de 30 días sin tocar (`tocado`, no `creado`) y no pospuestas, la más vieja primero. Las parecidas
del mismo proyecto (`sonParecidas` de `electron/tablero-parecido.ts`, siempre contra la primera del grupo, nunca en cadena) se contestan de una vez, o por separado si la persona lo pide. «Sí» = `mover` a `sigue`,
«No» = `tirar`, «Después» = `posponer +30d`: los canales de siempre, sin canal nuevo ni cambio en `windows/`. Nada se borra.
- **Deshacer:** la fila sale en el toque y el CLI escribe atrás, de a una y en orden (`crearRepaso`); lo que falla vuelve a la lista con el motivo. El CLI marca `tocado` en cada escritura, así que una idea devuelta
parecería recién tocada: `vueltas` (en `localStorage`, `trama:tablero:repaso`) recuerda desde cuándo estaba quieta y vale mientras nadie la vuelva a tocar. Lo tirado del último mes llega en `tirado`
(`leerTablero` pide `hecho,tirado` en una sola corrida; a lo sumo 100) y se recupera desde «Tiradas»; no se listan pruebas, preguntas con botones ni claves `pa:`.
- **La vista (`app/src/paneles/Repasar.tsx`, pestaña de `TableroNuevo`):** sin animaciones; un segundo toque a menos de 250 ms no contesta la fila que subió. Con el foco en el panel, ↑ ↓ (o J K) mueven la fila marcada y
S N D Z contestan y deshacen; se escuchan en captura porque la barra usa las mismas flechas en `window`. Botones de 2.75 rem en el celular. Captura `tablero-nuevo-repasar` (`HILOS_VARIANTE=tiradas|vacio|deshacer`).
- **El aviso (`app/src/aviso-repaso.ts`, `barra/useAvisoRepaso.ts`):** una notificación de escritorio por semana como mucho y sólo con más de 10; la manda la ventana (no el celular) por `espera:notificar` con el id
`tablero:repasar`, que al tocarla abre la pestaña. Se apaga en Ajustes > General; el interruptor y la fecha del último viven en `localStorage`.
- **El alta rápida:** `tablero:agregar` devuelve `{ id, ya }` (`leerAlta`, `electron/tablero.ts`, lee el aviso que da el CLI por stderr: si cambia ese texto, cambia también ahí). Con `ya`, el tablero dice que ya estaba y lo abre de un toque.
- Lo cubren `tests/tablero-repaso.test.ts`, `tests/aviso-repaso.test.ts`, `tests/tablero-repetidas.test.ts` y, en pantalla, `scripts/prueba-repasar.mjs` (con `ITEMS=<copia de items.jsonl>` corre sobre una copia de un tablero de verdad).

## «Te dejé esto en el tablero»

- **«Te dejé esto en el tablero» (`app/src/hilo/tablero-dejado.ts`, `DejadoTablero.tsx`):** el chat de un líder muestra una tarjeta discreta (sin toast ni sonido, sin mover el scroll) cuando
él o un worker suyo dejó algo para la persona. Líder: una llamada a Bash con `tablero agregar` (`--tipo pregunta|prueba`, `--prueba` o `--columna espera-dueno`) que DEVOLVIÓ el id
(el CLI imprime sólo el id: sin id, con error o sólo nombrando el comando no cuenta; se arma en `turnos()` → `dejados`). Worker: el aviso de Trama al líder (enrutado por `jefe_id`)
trae el id del worker, y sus items son los de clave `pa:<id>`, `pa:<id>:<n>`, `pa:<id>:p1`. El estado (te espera / ya respondiste / ya se cerró) sale del tablero leído, una lectura
compartida (`tablero-dejado-fuente.ts`). Abrir = `pedirItem` (`paneles/tablero-abrir.ts`): la barra abre el panel y `TableroNuevo` muestra el item. Captura `lider-tablero-dejado`
(`HILOS_VARIANTE=respondida|cerrada|muchas`); lo controla `tests/tablero-dejado.test.ts`. Límite: un `pa --seguir` anota con el id de la corrida original, que puede no ser el del aviso.

## «Probar» por versión

- **Los PROBAR de los workers (`tablero probar`, `app/electron/cli/tablero.ts` y `motor/bin/tablero`):** `pa` (`anotarTablero`, `cli/pa/ganchos.ts`) ya no crea un item por
PROBAR: llama `tablero probar <proyecto> <texto> --plataforma linux|windows --clave pa:<id>:p1`, que suma un renglón al item abierto «Probar <proyecto> (Linux|Windows)»
(clave `probar:<proyecto>:<plataforma>`, campos `renglones: [{texto, hecho, clave, creado}]` y `version_base`) o lo crea. La misma `--clave` actualiza su renglón. `prueba`
lleva los renglones numerados con `[ ]`/`[x]`, así la interfaz que no sabe de renglones los muestra igual. La versión se mira al llegar el PROBAR siguiente: si el asunto
`vX.Y.Z…` más nuevo de main (o del HEAD) no es el `version_base` del item, ese item pasa a «Probar vX.Y.Z (…)» con clave `…@vX.Y.Z` (queda abierto, no recibe más) y el
renglón abre otro. `tablero tildar <id> <n…> [--no]` tilda renglones; todos tildados = `hecho`, destildar reabre. Los items viejos (`pa:<id>:p1`) no se tocan. El `pa`
bash congelado sigue con `agregar`. «Te dejé esto en el tablero» y el panel viejo leen los renglones (`Item.renglones`, con su `clave`): ver abajo. Lo controla `tests/tablero-probar.test.ts`.

- **La prueba con renglones en la interfaz (`app/src/datos/tablero-renglones.ts`, `PruebaRenglones` en `app/src/paneles/TableroNuevo.tsx`):** `renglonesDe(prueba)` lee los
`N. [ ] texto` / `N. [x] texto` (puro; texto suelto o numeración rara = `null`, y el item se ve como antes, con Anda / No anda). Con renglones la tarjeta es una lista de casillas
(una `<input type="checkbox">` real por renglón, fila de 2.25 rem, 2.75 rem en táctil) y «N de M probados»; tildar llama al canal `tablero:tildar` (`id`, `[n]`, `hecho`) = `tablero tildar`
(también en `windows/src/canales.json` y `maquinas-contrato.ts`) y el CLI cierra el item al tildar todos. `tildarRenglon` recibe la fuente por parámetro (lo prueba
`tests/tablero-renglones.test.ts`). Un item con renglones no cuenta como contestado en el «N de M pruebas» del pie (sí en M) ni se manda con «Mandar»: su respuesta es tildar. Captura: `HILOS_VARIANTE=abajo scripts/captura.sh tablero-nuevo-proyecto`.

- **El PROBAR de un worker como renglón, en la tarjeta «Te dejé esto» y en `Tablero.tsx`:** `cartas()` (`src/hilo/tablero-dejado.ts`) busca también en los `renglones` de los items agrupados los de clave `pa:<id>:…`
(`renglonesDelWorker`): la carta es el renglón (su texto, número = posición) y trae `renglon: {n, hecho}`; tildado dice «Ya lo probaste» (`estado: "probado"`), y `DejadoTablero.tsx` le pone una casilla que tilda con
el mismo canal `tablero:tildar`. Un item viejo (clave en el item) sigue igual. En `Tablero.tsx` la tarjeta de columna (alto fijo) cuenta el avance («1 de 3 probados») y el detalle muestra la lista de casillas
(`app/src/paneles/RenglonesLista.tsx`, compartida con `PruebaRenglones` de `TableroNuevo.tsx`); un item sin renglones, como antes (el texto con «copiar»).

## La ficha entra en el arranque de una sesión

- **`tablero ficha <proyecto>` (texto normal) tiene que quedar corta:** un hook la inyecta al empezar cada sesión dentro de un proyecto y el arnés corta lo que pasa de ~2 KB. Cada item de `espera-dueno` y
`en-curso` ocupa UNA línea de a lo sumo 160 caracteres (id, título, edad y, si entra, el principio de `probar:` sin saltos de línea); por columna salen 6, los más nuevos primero (`creado`, luego `id`), y el resto
se cuenta («… y N más (tablero listar --proyecto <p> --columna <c>)»). Los items cuyo título empieza con «Probar » no cuentan para el tope: van juntos en una línea («Probar (N): ids de los 12 más nuevos … +M · el
más nuevo: «título»»). La de `trama` con 30 items pesa ~1,9 KB. `--json` y `--corta` no cambian. Está en `motor/bin/tablero` (`_lineas_columna_ficha`) y en `app/electron/cli/tablero.ts` (`lineasColumnaFicha`),
con el mismo resultado: el `tablero` del PATH es el lanzador de Python, que por defecto corre el TS compilado (`TRAMA_TABLERO=py` fuerza el Python), y la paridad los compara. Lo cubren `tests/tablero-ficha.test.ts`
y el caso «ficha: tope por columna…» de `tests/paridad/casos-tablero.ts`.

## Qué entra al tablero, duplicados y vencimiento

- **Filtro de `anotarTablero` (`cli/pa/decision-bloque.ts`, `cli/pa/ganchos.ts`, `avisos-worker.ts`, `avisos-pendientes.ts`):** una `DECISION` que empieza con «nada» seguida de punto, coma, dos puntos, paréntesis, guion o fin nunca crea un item («Nada de esto se publica sin…» sí). Con líder vivo (`jefe_id` es una sesión en `lideres.json`, remota o viva en `~/.claude/sessions`), sólo entran al tablero los bloques `PREGUNTA` con `MOTIVO:` válido (`publicar | borrar | plata | alcance | se-ve`); la prosa o una `PREGUNTA` sin `MOTIVO` válido van al líder en su aviso («te toca a vos: resolvela o, si es de la persona, preguntásela»). Si la sesión del líder ya no existe (al terminar `pa` o al entregar el aviso), cae al tablero para no perder ninguna. Sin líder, como siempre (los bloques viejos sin `MOTIVO` siguen entrando).
- **Deduplicación y vencimiento (`cli/tablero.ts`, `motor/bin/tablero`, `electron/tablero.ts`, `electron/nucleo.ts`):** `tablero agregar` a `espera-dueno` con un título casi igual (`titulosCasiIguales`, sin versiones ni stopwords, Jaccard ≥ 0,75) a uno abierto del mismo proyecto suma el detalle al existente, imprime su id y avisa por stderr. Si la nueva trae opciones o la otra ya está contestada, sólo se junta con el mismo título (versiones incluidas) y las mismas opciones. `tablero vencer [--seco]` pasa pruebas sin tocar ≥21 d a `tirado` y preguntas ≥45 d a `ideas`, con nota reversible; nunca toca items con `hasta` futuro, con respuesta ni de la persona (`trama`, `shark`, `usuario`…). El motor lo corre una vez por día (`programarVencerDiario`) en Linux y Windows. Lo cubre `tests/tablero-filtro.test.ts`.
- **`tablero agregar` no junta repetidas (`app/electron/tablero-parecido.ts`, `cmdAgregar`; la misma regla en `motor/bin/tablero`):** compara el título con lo abierto y lo hecho hace menos de 30 días del mismo proyecto, en local y sin modelo.
Igual (mismo texto salvo mayúsculas, tildes y signos; las versiones cuentan) = no crea otro: suma el detalle nuevo una sola vez, imprime el id que ya estaba y avisa por stderr (si está hecho, sigue hecho). Parecido (3 palabras en común o más, y la mitad de las de los dos o el 75 % del más corto) = lo crea y dice a cuáles se parece.
`--igual-va` lo anota sin mirar. Un item con `--clave` nueva, uno con `--opcion` y una pregunta a `espera-dueno` nunca se funden con una idea igual: entran y avisan. Lo cubre `tests/tablero-repetidas.test.ts`.
- **Lo que corre solo no crea ideas (`esIdeaAutomatica`):** los orígenes `nightloop-ausente`, `modelo-local`, `hook`, `doctor`, `reparto` y `repos-empujar`, y las claves `nlausente:`, `hook:`, `doctor:` y `pa:`, no pueden crear en `ideas`; las `nlausente:idea-…` tampoco en la bandeja. Sale con código 0, sin id y con el motivo por stderr, para que el que llama no lo tome como falla. Un líder o un worker con `tablero agregar` sigue igual.

## Fotos en una pregunta

- **Quién las pone:** `tablero agregar|editar --imagen <ruta>` (una para toda la pregunta) y `--opcion-imagen <letra>=<ruta>` (una por opción, repetible); un worker, con `IMAGEN: <ruta>` debajo de su `PREGUNTA` o de
una `OPCION` (`cli/pa/decision-bloque.ts`, `argsFotos` de `cli/pa/ganchos.ts`, y el par de bash en `motor/bin/pa`). En el bloque de un worker una foto que no sirve se saltea y queda en el log: la pregunta sale igual.
- **Qué se guarda:** una copia en `$TABLERO_DIR/imagenes/` (fuera del git del tablero) y en el item `imagen: {ruta: <sólo el nombre>, ancho, alto}`; `--json` y `vista.json` dan la ruta entera. Se rechaza con el motivo lo que
no existe, tiene `..`, es un enlace, no es una imagen o pesa más de 20 MB. Un PNG se achica a 1600 px de lado; JPG, WebP, GIF y BMP se copian tal cual y no pueden pasar de 3 MB. Cerrar no la borra: la borran `tablero archivar`
y `editar` cuando la reemplaza. La lógica está dos veces, con el mismo resultado: `app/electron/cli/tablero-fotos.ts` y `motor/bin/tablero`.
- **Cómo se ve (`app/src/hilo/FotosPregunta.tsx`, `fotos-forma.ts`, `fotos-pregunta.css`):** lo usan la tarjeta del chat (`Preguntas.tsx`) y el panel (`TableroNuevo.tsx`). La foto y la respuesta son dos botones: tocar la foto
abre `VerArchivo` y no elige. El marco reserva el lugar con la medida del item (el mismo para todo el grupo), así nada salta al cargar. Lado a lado sólo si entran todas (container query); si no, apiladas. Los bytes van por
`imagen:leer`, sin canal nuevo. Sin fotos no se agrega ningún elemento: la tarjeta queda igual.
- **Capturas:** `lider-tablero-dejado` y `tablero-nuevo-proyecto` con `HILOS_VARIANTE=fotos|fotos-paradas|foto-unica|foto-falta|foto-sin`. Lo cubre `tests/tablero-fotos.test.ts`.

## Un solo candado para los dos programas

- **Quién manda:** toda escritura (`escritura` en `app/electron/cli/tablero.ts` y en `motor/bin/tablero`) toma el candado de `cli/base/lock.ts`: el socket abstracto `trama-<sha1(<dir>/.lock)>`. El Python lo toma
  con `candado_trama`, después de su `flock` sobre `.lock`, que queda para excluirse con un Python viejo. El TS no toma el `flock`. Si el dueño muere, el kernel suelta los dos. Si cambia el nombre del socket o la
  clave, va en los dos programas. El archivo siempre se escribe en un temporal y se renombra: nadie lee uno cortado.
- **Lo que no cubre:** un Python de antes de este cambio contra el TS (sólo conoce el `flock`): no rompe el archivo, pero puede pisar un cambio. Lo cubre `tests/tablero-candado.test.ts`.

## Preguntas en el celular

- **La que no salió:** si `tablero` avisa «quedó guardada pero NO se mandó al celular», `pa` lo repite en su cierre, una línea por pregunta (`avisoSinCelular`, `cli/pa/ramas.ts`). Con `--async` queda en el `.log` y lo
  muestra `--esperar`, que si el resultado trae una PREGUNTA espera hasta 8 s a que la corrida termine de anotarla. Lo demás del stderr de `tablero` se sigue descartando. Lo cubre `tests/tablero-filtro.test.ts`.
- **Panel del Dell** (`motor/bin/tablero` y `app/electron/cli/tablero.ts`): sólo se mandan preguntas en `espera-dueno` con opciones y sin respuesta ni marca `panel: enviado`.
  `editar` intenta mandarlas únicamente si cambia el título, título simple, tipo explícito u opciones. El título del aviso incluye el proyecto si existe y se recorta a 120 caracteres.
  `cerrar`, `tirar`, `responder` con respuesta y `mover` fuera de `espera-dueno` quitan la marca y piden al panel retirar la decisión, fuera del lock.
  Si el panel cae, el cambio local queda guardado igual. Al reabrir una pregunta sin respuesta, Trama puede volver a intentar mandarla. El servidor actual deduplica por origen e id incluso después de retirar.
  El panel devuelve el **texto** de la opción tocada: se busca por texto en las opciones del item. Si ya no está, o la pregunta se cambió por su clave después de mandada
  (`panel_viejo`), lo contestado queda anotado en el detalle y la pregunta sigue sin respuesta. Lo cubre `tests/tablero-respuestas.test.ts`.
- **La respuesta es de la pregunta que se contestó:** si `agregar --clave` reabre un item o cambia título, opciones (o `prueba`, en una prueba), la `respuesta` anterior pasa al detalle.
  Lo contestado en el panel lo trae el motor solo (`programarRespuestasDelPanel`, `electron/tablero.ts`): cada 30 s corre `tablero respuestas`, únicamente si hay un panel configurado y una pregunta con `panel: enviado` sin respuesta.
  Lo cubre `tests/tablero-decisiones.test.ts` con un panel y tablero locales temporales.

## Qué llega al celular (panel del Dell)

- **Trama no trae ninguna dirección de panel puesta** (`panelDelTablero`, `electron/panel-tablero.ts`; `panel_url` en `motor/bin/tablero`, la misma regla). En orden:
`TABLERO_PANEL=0` apaga siempre; `TABLERO_PANEL_URL`, si está; si no, y sólo con el `~/tablero` de siempre, la dirección de Ajustes > General (`sinContestar.panel` de
`preferencias.json`; `activo` no cuenta). Sin ninguna, el panel está apagado: ni una conexión, ni avisos, ni la marca `panel-caido`.
- **Sólo el `~/tablero` de siempre usa la de Ajustes:** con otro `TABLERO_DIR` (o un `$HOME` de mentira: el home se le pide al sistema) no se manda, ni se trae, ni se
retira nada, salvo que `TABLERO_PANEL_URL` diga con qué panel. Una prueba que quiere un panel de juguete pone esa variable.
- **Nada de direcciones ni nombres de red propios en lo que se distribuye:** lo controla `tests/sin-datos.test.ts` (IP privadas o de Tailscale, `*.ts.net`, rastreadores
y hosts nuevos en los archivos que hacen pedidos). Un host nuevo va en su lista `PERMITIDOS`, con una línea de para qué sirve.
- **Lo que el panel no acepta se avisa** por stderr (cuál opción y por qué) y el item queda guardado sin `panel: enviado`. Topes, en un solo lugar por programa
(`PANEL_OPCION_MAX`, `PANEL_OPCION_MAL`, `PANEL_OPCIONES_MAX`), tomados de `panel-casa/servidor/panel_servidor.py`: 40 letras, sin saltos de línea ni caracteres de
control, hasta 10 opciones; comas, punto y coma y comillas van bien. Si el panel contesta 400 igual, se repite su motivo.
- **PROBAR:** un item contestado «anda» no recibe más renglones; su clave pasa a `probar:<proyecto>:<plataforma>@anda-<id>` y el siguiente abre otro.
Lo cubre `tests/tablero-guardas.test.ts`.
