# Convenciones de la barra lateral

Cada señal de la barra con qué dice y por qué existe. Se fueron aprendiendo con el dueño, una por una, y no se las quiere repetir.
Regla: **antes de rediseñar la barra, leer esto y conservar cada señal, o justificar el cambio en el RESULTADO** (y corregir acá).
`tests/barra-convenciones.test.ts` controla las claves sobre el render.

Tres principios mandan sobre todos los demás:

1. **Cada ícono dice algo o no está.** Si hay que explicarlo, sobra. Lo que parece otra cosa (un triángulo que parece una flecha de desplegar) también sobra.
2. **Nada depende sólo del color.** Todo estado lleva ícono o palabra; lo que pide atención lleva las dos. El verde de la casa es turquesa (`--ok`), porque contra el rojo se confunde con deuteranomalía.
3. **Sólo llama lo que necesita algo de vos.** Lo que corre o terminó queda calmo; lo que falló o pregunta es lo único que resalta.

Estado de cada señal en la barra actual («Riel», desde `0c98b24`): **igual**, **recuperada** (el Riel la había perdido y volvió) o **cambió** (con el porqué).

## El líder

| Señal | Qué dice | Por qué existe | Estado |
| --- | --- | --- | --- |
| **Corona** | Esta fila es un líder: una conversación con la que hablás, arriba de sus workers. | Es lo primero que se busca con la vista. Se probó sacarla (`0c98b24`) y volvió (`a48526d`). | igual |
| Corona dorada con fulgor que respira | Está respondiendo o tiene subagentes corriendo. | Ver de lejos qué está vivo. | igual |
| Corona dorada sin fulgor | Él está quieto, pero corren workers suyos. | Distinguir «me está contestando» de «está dirigiendo». Sólo Riel. | igual |
| Corona gris | Quieto. | Calma. | igual |
| Corona más apagada y nombre apagado | Quieto y con el caché vencido: retomarlo sale caro. | Se ve qué conversaciones ya se enfriaron. Va con el anillo vacío del caché (`Uncached` en su tooltip). | recuperada (la regla del nombre no ganaba en la lista) |
| Corona roja + `Murió` | El proceso se cayó o lo mataron **con Trama andando** (OOM, `kill -9`, error del motor). Se retoma desde su vista. | No confundirlo con uno que cerró bien. | igual, con una regla: **cerrar, reiniciar o cortar la app (en Windows el cierre mata el árbol del motor) nunca lo deja `Murió`**: queda dormido (sin señal), vuelve solo con `--resume` (sólo si tuvo un turno en las últimas 24 h, o tiene workers vivos o algo en la cola; el resto queda sin proceso, con su caja, y su próximo mensaje hace el `--resume`) y, si no puede, escribirle lo retoma. La vejez tampoco: ningún corte por antigüedad marca muerto antes de `MUERTO_S` (7 días, `arbol.ts`). |
| Corona apagada + `Cerrado` | Sin proceso, cerrado bien. | Sigue a la vista con sus workers. | igual |
| Corona en círculo ámbar, halo + `te espera` | Terminó su turno o pide un permiso, y espera tu respuesta. | Lo que espera es lo único que llama desde lejos. | cambió: antes era un `?` en recuadro en lugar de la corona; la corona se queda porque sigue siendo un líder. `te espera` **recuperada** para los dos motivos (el Riel decía `decidir` si pedía permiso); el motivo, en el tooltip. |
| Rojo en el líder por un worker suyo | (Ya no.) Antes el `✕` reemplazaba la corona. | | cambió en `a48526d`: el worker que falló está a la vista justo debajo y resalta él; el líder no lo repite. |
| **Nunca ✓ en un líder** | | Un líder no «termina» nada: la conversación sigue. Una palomita al lado de la corona no le dice nada al dueño. | recuperada: el Riel puso un ✓ en «N terminados», pegado a la corona |
| `2 sub.` con punto que late | Corren N subagentes: la sesión trabaja, no se enfría. Con eso no se muestra el caché. | `sub.chipTip`. | recuperada la palabra (el Riel dejaba un número suelto) |
| Ícono de máquina | El líder corre en otra máquina (la cuenta del escritorio remoto). | Saber dónde está. | igual |
| **Marca de familia y `Opus high` en texto gris, sin caja** (angosta: `O high`), junto al ⚡ | Con qué familia, modelo y esfuerzo habla. Delante del texto lleva su marca de 8 px (Opus = rombo, Sonnet = círculo, Haiku = triángulo, Fable = estrella de cuatro puntas, otros = cuadrado) en color propio suave; la forma distingue sin depender del color y la versión (`Opus 5.5`) va en su tooltip. Un líder sin proceso no lo lleva: ya dice `Murió`/`Cerrado`. | Saber con qué gasta cupo sin abrirlo (#1919). | cambió: suma la marca geométrica por familia delante del texto. Sin chip con fondo (pedido del dueño, dirección B, tablero #2988): la única caja de una fila es la que pide algo. |
| Lo que hace ahora (`Corriendo Bash`) + cuánto lleva | Sólo líderes de la app, que cuentan lo que hacen. | B12. | recuperada: el tiempo del turno (`12 s`) en la columna del tiempo, lo que hace en su tooltip; la frase entera no entra en una línea. |
| `Archivar` / `Cerrar líder` al pasar el mouse | Quieto se archiva; respondiendo se cierra. Con ramas sin integrar o siendo de la app, pregunta en el mismo botón (otro clic confirma, Esc o irse cancela). | No perder nada de un clic. | igual |

## El rayito (el caché)

| Señal | Qué dice | Por qué existe | Estado |
| --- | --- | --- | --- |
| **`⚡ 21m`** | La conversación está caliente: el caché dura 21 min más; retomarla ahora sale barato. El tooltip lo dice en palabras. | Decide si conviene seguir ahora o dejarla. Es el dato que el dueño mira para no gastar. | **recuperada**: el Riel lo escondió hasta pasar el mouse, y sin mouse no había ninguna señal. Va siempre a la vista, como texto y antes del tiempo. Sin píldora (pedido del dueño, dirección B, tablero #2988). |
| ~~Tira «Calientes»~~ | **Ya no se ve** (2026-12-14, pulido): repetía arriba los mismos líderes y workers de la lista. Lo caliente se ubica por el `⚡ 21m` de cada fila y porque sube con su proyecto. | Una sola fila por hilo: nada duplicado. | cambió: se sacó |
| Texto blanco con un pulso | Quedan menos de 10 min (o 1/6 de un TTL corto): el pulso una sola vez. | Avisar sin molestar. | igual |
| Anillo vacío (el rayo sin carga) | `Uncached`: venció o no va a pegar; el próximo mensaje relee todo y gasta más cupo. La palabra vive en el tooltip y el lector de pantalla la sigue leyendo. | Va apagado: no pide nada, y la fila gana ancho para el título (#1919, pedido del dueño). | cambió: antes la palabra `Uncached` a la vista. Sigue sin depender del color: tiene forma (anillo vacío ≠ rayo), el nombre se apaga y el tooltip lo dice con palabras. |
| **`⚡ ?`** (líder Codex o Gemini activo) | Caché de ChatGPT o Gemini sin vencimiento informado (el stream no entrega TTL). El tooltip lo explica y nunca marca el hilo frío por TTL inexistente. | Saber que el motor maneja el caché solo sin inventar un reloj ni confundir con un motor sin caché. | nueva |
| Nada | Otro motor sin TTL (OpenCode, dsh) o sin dato. | `41ec09f`. | igual |
| Nada en un líder sin proceso y frío | `Murió`/`Cerrado` ya lo dice: el anillo al lado no suma. | Falta de lugar en una línea. | cambió |
| Con `te espera` | Se ve igual: es cuando más importa el caché. | | igual |
| En un worker | Sólo si terminó (no corriendo ni pidiendo atención). | Retomarlo también sale barato o caro. | recuperada |

La sección `⚡ Activas` ya no existe (cambió en `0c98b24`: un solo agrupado, por proyecto): lo caliente flota con su proyecto (`prioridad`, `sinActivas`) y no se pliega entre los quietos.

## El tiempo y la antigüedad

| Señal | Qué dice | Por qué existe | Estado |
| --- | --- | --- | --- |
| `<1 m`, `6 m`, `6 h`, `ayer`, `3 d` | Hace cuánto pasó lo último. `ayer` sólo de 24 a 48 h: menos de 24 h siempre dice `N h`, aunque haya cruzado la medianoche (el día calendario no cuenta). | La columna del tiempo es siempre «hace»: la palabra sobraba en cada fila. No se confunde con el caché, que lleva `⚡`. | cambió (2026-12-14, pulido): sin `hace`. |
| El tiempo de un líder de la app | Su último turno real (o su creación, si no tuvo ninguno): levantar el proceso (`--resume` al arrancar Trama, un statusline que recién nace) no lo mueve. Mientras responde o pide un permiso vale además lo que dice su proceso (`electron/actividad-lider.ts`). Los de terminal no cambian. | Tras un reinicio todos decían «hace 4 h» y Recientes mezclaba lo de hoy con lo de hace cuatro días. | cambió |
| `27 oct` (y el año si es de otro) | De más de una semana: la fecha. | `279e281`: «hace 23 d» ya no dice nada. | igual |
| `corre 38 s`, `corre 4 m`, `corre 1 h 05 m` | Lo que corre: el tiempo total que lleva corriendo. Segundos sólo el primer minuto. El tooltip dice desde cuándo (`Empezó 04:31`). | Una corrida larga no puede decir `ayer`; sin la palabra, `4 m` se leía como lo que terminó (#1919). | **recuperada**: el Riel usaba el mismo formato que lo terminado; la palabra `corre` es nueva. |
| Sin tiempo | Lo que pide una decisión y lo que está en cola. | Importa que espera; ahorra ancho al título. | recuperada |
| `te espera` sin tiempo al lado | La palabra y el rayito mandan; no entran los tres con un título que se lea. | | cambió |
| `12 hilos, 3 h` | Encabezado de un proyecto plegado. | Lo mismo: la misma unidad en toda la barra. | recuperada |
| `2 d 17 h` | Cuándo vuelve un cupo, desde un día, con horas. | `53c637e`: `2 d` solo no alcanzaba para planificar. | igual (detalle de cupos) |
| Lo escribe el reloj compartido (`Reloj`) | Un tic no re-renderiza filas. | Rendimiento (`renders.filas` lo controla el guion). | igual |

## El worker

Cuelga de su líder por el hilo del proyecto. Se abre tocando cualquier parte de la fila (`5af5b48`).

| Señal | Qué dice | Por qué existe | Estado |
| --- | --- | --- | --- |
| **Punto que late con doble onda**, en el color del proyecto | Está corriendo. Con movimiento reducido, quieto. | El movimiento es «vivo». Lo mueve `latido.ts`, nunca una animación CSS infinita (Chromium compondría en cada vblank). | **recuperada**: el Riel usó un `▸` que parecía una flecha de desplegar. |
| Tramo del hilo encendido y lanzadera | Corre (decora; dice lo mismo que el punto). | Idea del Riel: el telar. | igual (es del Riel) |
| Frase tierna (`se esponja`) antes del tiempo | Corre. Se apaga en Ajustes y rota sola. | B17, pedido del dueño; reemplaza a «Trabajando». | recuperada: va pegada al título y cede antes que él: entra entera o no se ve (con un título largo no se ve); sin asteriscos y sin el brillo (el movimiento ya lo hace el punto). |
| Anillo punteado que gira + `Trabado` | Sin avance hace rato: puede que haya que mirarlo. | No confundirlo con lo frenado a propósito. | recuperada (el Riel usaba las mismas dos barras que para frenado) |
| Dos barras + `Frenado` | Lo paró `pa --parar` a propósito. Nunca en rojo: no es un fallo. | | igual |
| `✕` coral + `No terminó` | Entregó pero falló (`fallo` de `pa --hilos`: rc ≠ 0 o `is_error`): ya no dice `Terminó`. Sólo chip y «N falló» si terminó hace menos de 24 h; los viejos llevan palabra e ícono. No se pliega en «N terminados» mientras cuenta. | B149 / NOCHE-6: un fallo con resultado parcial se veía como éxito. | nueva |
| Reloj + `En cola` | Espera puesto o lugar: no trabaja todavía. El motivo, en el tooltip. | | igual |
| ✕ en círculo coral, halo + `falló` y fila tintada | Murió sin que nadie lo frenara. El tooltip dice `Murió` o `No arrancó`. | Se ve desde lejos. | recuperado el tooltip |
| ? en círculo ámbar, halo + `decidir` y fila tintada | Pide que elijas algo. | `decidir` en vez de `pide decisión`: lo pide la línea única. | cambió la palabra (la frase, en el tooltip) |
| **Chip ámbar suave con `i` + `le falta info`** (`needs info`), y el mismo en la cabecera del worker | Frenó porque le faltó información (`FALTA:` en su resultado, estado `falta-info`): no terminó ni falló, espera un dato. Ámbar de aviso (`--decision-*`), nunca el coral del fallo; ícono y palabra siempre. No tiñe la fila ni suma a los chips de arriba (no espera al dueño, sino a su líder), y **no se pliega en «N terminados»**: el chip es lo que dice que quedó a medias. El tooltip dice qué pasó. | Un worker que se frena a medias no puede verse como un `✓`. | nueva |
| Se calma al resolverse | Lo relanzado, integrado o visto deja de resaltar y de contar (`atencion-vigente.ts`). | `539ce20`: un fallo viejo ya atendido no puede seguir gritando. | igual |
| ✓ turquesa | Sólo en la fila de un worker que **terminó**. El tooltip y el lector de pantalla dicen `Terminó`. | Ahí sí es verdad. | igual, y sin palabra visible porque el pliegue ya dice «terminados» |
| Título en negrita (`data-nuevo`) | Trajo algo que todavía no abriste. | | igual |
| Apagado (`data-apagada`) | Es de un líder y ya terminó: no compite con lo que trabaja. | | igual (ver «Fila fría») |
| **Fila fría** (worker apagado; líder sin proceso o con el caché vencido) | Título, modelo y tiempo en un gris más bajo que el de una fila viva, peso normal y la marca de familia en gris. Nunca sólo el color: siguen `Murió`/`Cerrado`, el anillo vacío o el ✓. La que se mira, pide algo o trae algo sin abrir no se enfría. | Se distingue de un vistazo lo vivo de lo que ya se enfrió. | cambió (pedido del dueño, dirección B, tablero #2988): antes sólo el nombre, y en el worker no llegaba a verse. |
| Hojas + `compactando` + duración | Está compactando su contexto. | B19. | igual |
| **Marca de familia y `Sonnet high` en texto gris, sin caja** (angosta, hasta 340 px: `S high`; sin esfuerzo, el nombre entero) | Con qué familia, modelo y esfuerzo corre (misma marca de 8 px por forma y color delante del texto). Va a la derecha, antes del rayito y del tiempo, y **no cede: se corta el título primero**. | Pedido del dueño (#1919). | **recuperada** y con marca por familia. Sin chip con fondo (pedido del dueño, dirección B, tablero #2988). |
| Título real: `pa --titulo`; sin él, el objetivo del brief | Cómo se llama el worker. Sin `--titulo` ni «Objetivo:», la primera línea con la tarea: se saltean las de reglas (`Seguí AGENTS.md…`, `Usá <skill>…`, `Reglas:`). | Casi todos los briefs empiezan con las reglas: los títulos eran iguales (#1919). | cambió |
| Rama, máquina y commits | En el tooltip de la derecha, con el título entero y el estado. | | cambió: de segunda línea al tooltip, por la línea única. El laptop se fue: siempre decía lo mismo. |
| `Integrar`, `Archivar`, `Retomar`, `Quitar` al pasar el mouse | Lo que le toca (`comoSettle`). `Quitar` con commits pide un segundo clic. | Lo que borra una rama confirma. | igual |

## Agrupado, orden y plegado

| Señal | Qué dice | Por qué existe | Estado |
| --- | --- | --- | --- |
| **Encabezado por proyecto, fijo al scrollear** | Todo va agrupado por proyecto. | Se piensa por proyecto. | igual (del Riel) |
| **Un color por proyecto** | El mismo en su monograma o ícono y en el hilo; la cabecera no lleva tinte y su nombre va en gris claro y peso medio (pedido del dueño, dirección B, tablero #2988). En tema claro, más oscuro para que se lea. | Reconocer sin leer. | cambió: sin banda de color en la cabecera. |
| **Lista de proyectos del riel** | Los proyectos en tres grupos (`Te necesita`, `Corriendo`, `Quietos`), cada uno con su estado en palabras y, abajo de 1 h o días, su tiempo. Tocar uno filtra la lista. Tooltip y `aria-label` con la frase. | Saber qué pasa sin abrir nada. | cambió: antes monogramas sueltos (#2964). |
| **Riel angosto** (botón o `Ctrl B`, se recuerda) | Los mismos proyectos como fichas con anillo y marca (`×` falló, `?` te necesita, cuántos corren). El resumen queda en ícono y número; el pie, en dos columnas. | Ganar ancho sin perder las señales: la marca lleva signo, no sólo color. | nueva |
| Pestaña en el borde del riel | Qué proyecto se está filtrando o mirando. | | igual |
| Encabezado marcado (`data-viendo`): nombre en negrita y marca corta a la izquierda | Lo que tenés abierto a la derecha es de acá. | Forma y peso, no color. | cambió (pedido del dueño, dirección B, tablero #2988): antes banda teñida. |
| **`+` en el encabezado de cada carpeta** (`Chat nuevo en <proyecto>`, `aria-label` y tooltip) | Abre un chat nuevo ya con esa carpeta (lo mismo que «Nueva tarea aquí» del menú). Va a la derecha del todo; no está en `Otras carpetas`. | Empezar algo en un proyecto sin pasar por el selector de carpeta. | nueva |
| Ícono de rueda + `4` en el encabezado | Cuántos trabajan ahora en el proyecto. `4 en marcha` en su tooltip y para el lector de pantalla. | Se ve aunque esté plegado. El mismo ícono que `Corriendo` del riel. | cambió (2026-12-14, pulido): antes punto que latía y la frase. |
| Glifo `✕`/`?` en el encabezado plegado | Adentro hay algo que mirar. | Plegar no esconde lo urgente. | igual |
| ~~`N terminados` / `N terminadas`~~ | **Ya no se ve** (2026-11-19, pedido del dueño: «no quiero verlo, es al pedo»). Lo que terminó no se lista bajo su líder ni en la carpeta; sólo se ve lo que corre o pide algo (`terminadosVisibles`). Los terminados se encuentran buscando en la barra y en el chat del líder, que los nombra. | La barra muestra lo vivo y nada más. | cambió: se sacó |
| Lo que falló no se pliega | Queda a la vista aunque terminó (`aRiel`). | | igual |
| `Ver N más` | Los líderes quietos: en espera (30 min sin nada) y dormidos (sin proceso, más de una semana). Se ven de a dos. El tooltip dice cuántos de cada uno y que un dormido no se borra. | | cambió: reemplaza los pliegues «N en espera» y «N dormidos»; recuperadas las palabras en el tooltip. |
| `Recientes` / `A-Z` / `Manual` | Cómo se acomoda; se recuerda. Lo movido a mano no cambia solo. En `Recientes`, lo que se ve de cada proyecto va por fecha, trabaje o esté quieto (`filasCarpeta`); qué queda detrás de `Ver N más` no cambia. | `279e281`. Antes los quietos iban siempre debajo y Recientes no parecía por fecha. | cambió |
| `Recientes`: carpeta por worker | Un worker con líder (`jefe_id`) sube sólo a su líder, y con él a la carpeta del líder; no sube la carpeta de su worktree. Un worker lanzado a mano sí sube su carpeta. | Un worker de Shark corrido en dotfiles hacía saltar dotfiles arriba y la barra se desordenaba sola. | nuevo |
| `Limpiar chats…` (en ese menú y en el de cada carpeta) | Un diálogo (`Limpiar.tsx`) con los líderes sin actividad hace más de 1, 3 (de fábrica), 7 o 30 días, sin workers vivos, sin responder ni permiso pendiente, sin subagentes y sin cola; entran los `Murió` y `Cerrado`. Todos marcados; `Archivar N` usa el mismo archivar que el botón de cada fila, sin segundo clic por fila. La conversación queda en disco. Lo que entra lo decide `limpiar-logica.ts`. | Los chats viejos se acumulaban y limpiarlos era uno por uno. | nueva |
| Un líder arrastrado sobre otra carpeta | La carpeta que lo recibe se marca con un borde y la frase `Mover a esta carpeta`; soltar lo mueve ahí (también `Mover a proyecto…` del menú, con el teclado, que aclara al pie que sólo cambia la carpeta de la barra). Es una asignación a mano que gana sobre el cwd y el primer worker, persiste en `nombres.json` y se borra al moverlo a la carpeta que le tocaba sola. Su carpeta de trabajo no cambia; sus workers cuelgan de él en la carpeta nueva. | Organizar chats sin esperar a que `pa` los acomode. | nueva |
| La lista no se mueve mientras la mirás | Mouse, foco, arrastre o menú abierto congelan la foto. | Que no salte lo que estás por tocar. | igual |
| Lo caliente flota | Sube su proyecto y no se pliega entre los quietos. | Reemplaza a `Activas`. | cambió |

## Arriba y abajo de la lista

| Señal | Qué dice | Por qué existe | Estado |
| --- | --- | --- | --- |
| **Resumen del riel** `Te necesita` · `Corriendo` · `Para integrar`, con ícono, palabra y número; `Todos los proyectos` | Cuánto pide algo, cuánto corre y cuánto falta integrar. Tocar uno filtra y muestra un chip arriba de la lista para quitarlo; en cero no filtra. | Lo primero que se ve. | cambió: reemplaza a las píldoras `N falló` y `N espera` de la lista (#2964). |
| Buscador `Ctrl K`, con `N de M` y lo buscado resaltado | Busca también en lo cerrado; el riel apaga los proyectos sin resultados. | | igual |
| Nuevo líder (`+`, `Ctrl N`) | Uno solo, arriba; la carpeta la elige el pedido. | | cambió: antes por carpeta |
| **Uso del riel** | Riel ancho a cualquier altura: una fila por motor conectado, con ícono y nombre, y dos columnas rotuladas una vez, `5 h` y semana. Cada dato tiene barra fina, porcentaje usado y la rayita del ritmo parejo cuando se conoce. La raya `–` indica una ventana sin dato; `sin tope` acompaña el nombre si corresponde. Un triángulo señala el motor con poco cupo o agotado y el color marca la ventana afectada. Riel angosto: por motor, su ícono y el % de la ventana más apretada (con ícono de aviso si es ámbar o rojo); arriba, el peor con su ícono cuando ya avisa. Tocar el bloque abre el detalle. El tooltip de cada motor lo dice en palabras (`5 horas: 5 % usado` · `va bien` · `vuelve en…`). La cuenta de Claude es la del contexto (`elegirContextoCupo`). | Ver todos los cupos sin clic y comparar cada ventana en su columna. Ámbar desde 80 % o si al ritmo no llega; rojo sólo sin cupo, con ícono de aviso. | cambió: la tabla de la jerarquía B evita los huecos de la grilla y asocia cada cifra con su rótulo. |
| Detalle de cupos agrupado por suscripción | Un bloque por suscripción (Claude con sus cuentas; Google con Gemini, Argon y `Claude y GPT por Google`; OpenCode…), hilos como en Plan y cupos, `N % usado` y cuándo vuelve en cada renglón (oculto con 0 %). Lo agotado, en rojo **sólo en su renglón**, con la palabra `sin cupo, vuelve vie 01:01`. | Antes todo lo que no era Claude caía en «Otros motores» y un grupo agotado de Google parecía que lo agotaba todo (#1924). | cambió. `Free · 0 requests` pasa a `Gratis · sin límite conocido` (OpenCode no publica tope para los gratis; con tope, un porcentaje). |
| `Actualizado hace 2 m` junto a releer; `No se pudo actualizar · datos de hace 8 m` | Cuándo se leyó el uso; si la lectura falla se dice y lo que se ve queda apagado. | Nunca un número viejo como si fuera de ahora (#1924). | cambió |
| `Trama no cambia de cuenta sola` sólo con varias cuentas; pie `Ver Plan y cupos` | La nota sólo dice algo si hay una cuenta para cambiar. El enlace abre Ajustes > Plan y cupos. | Sin cuentas la frase era ruido (#1924). | cambió |
| `En uso` con tilde / `Usar primero` | Qué cuenta usa cada motor. Es la única palomita de cupos: va con su palabra. Trama no rota de cuenta sola. | `959f3b4`. | igual |
| Número en el Tablero | Cuántos ítems te esperan ahí. | | igual |
| **Pastilla `Actualizar` junto a «Trama»** (riel ancho) | Hay una Trama nueva o un build listo para reiniciar. Si el reinicio cortaría algo dice `En espera` (con reloj) y su globito a quién espera; instalando, `Instalando`. Con un reinicio listo, el aviso del release no se muestra (serían dos `Actualizar`). | Los avisos al pie de la lista de chats eran incómodos (pedido del dueño, 2026-12-14): **al pie de la lista no va ningún aviso**. | cambió: antes al pie de la lista. |
| **Pastilla `Novedades`** junto a «Trama» | Hay una versión recién instalada. Cerrar su globito de cualquier forma la da por vista. Al lado de `Actualizar` queda en su ícono. | | cambió: antes al pie, y sólo `Listo` la cerraba. |
| **Línea `Dell · otra versión`** (o `sin conexión`) bajo la cabecera del riel, con el ícono de la máquina | Qué máquina no está del todo bien; el detalle, en el tooltip. Debajo van las demás líneas (PC apagada, Claude Code y CLIs nuevos, workers, programados, volvió a la anterior, PATH, falta configurar). | | cambió: antes al pie. |
| **Punto sobre el logo** (riel angosto y celular) | Hay avisos: tocar el logo abre un menú con todos y `Ocultar la barra`. Lo que se abre solo abre también el menú. | No hay lugar para palabras. | nueva |
| Avisos de workers (en esas líneas) | Uno por worker: turquesa terminó, ámbar decisión o `le falta info`, coral falló; botón de relanzar. | | igual |

## Secciones especiales

| Señal | Qué dice | Por qué existe | Estado |
| --- | --- | --- | --- |
| `De Claude Code (N)` | Conversaciones de Claude Code que no se abrieron desde Trama, plegadas al final de cada proyecto. Tocar una la retoma; sus archivos no se tocan. `Sin carpeta` y `Otra cuenta` lo dicen. Buscador si son muchas. | `4ed1e11`. | igual |
| `Otras carpetas` | Lo de Claude Code de carpetas que no son proyectos. | | igual |
| Inicio | La carpeta personal; una línea de ayuda explica por qué hay conversaciones ahí. | | igual |
| ~~`sin líder` / `líder muerto`~~ | **Ya no se ve** la cabecera (2026-11-19, pedido del dueño). Los workers vivos cuyo líder cerró o murió cuelgan directo de la carpeta, como lo lanzado sin líder. | | cambió: se sacó |
| Lanzado sin líder | Cuelga directo del proyecto y mide como un líder. Lo que pide, lo decidís vos. | | igual |
| `Cerrados · N` | Lo que `pa` ya cerró, al fondo, plegado. Dice cómo: `Integrado`, `Cerrado`, `Descartado`, `Revertido`. | | igual |
| Raya en el color del proyecto, en Cerrados | De qué proyecto es: están todos mezclados. El nombre, en el tooltip. | | cambió: antes era texto (`Integrado · atlas · hace 3 d`), que no entra en una línea. |
| Subagentes bajo el líder | Descripción, modelo y esfuerzo («del líder» si los heredó), estado, tiempo, tokens y lo último que hizo; se pliegan y archivan. Punto que late si corre. | `a0da0f3`, `d32e88e`. Uno callado 15 min figura parado, no corriendo (`f559d18`). | igual |

## Paneles acoplables

En escritorio (`Acople.tsx`), el riel queda fijo a la izquierda y Chats, Contexto y Cupo son paneles acoplables; cuando la ventana es angosta (pero mayor que celular), la regla conserva el centro de al menos `26rem` pasando costados a tira. Sólo en celular (`<= 35rem`) sigue la estructura anterior.

| Señal | Qué dice | Por qué existe | Estado |
| --- | --- | --- | --- |
| Encabezado del panel: agarradera, ícono, nombre, plegar, `⋯`, cerrar | Se arrastra desde el encabezado a la izquierda, a la derecha o abajo; al arrastrar aparecen las tres zonas con su palabra (`Soltar a la izquierda`…) y una raya marca dónde cae. `⋯` hace lo mismo con el teclado (`Mover a…`, `Cerrar panel`). | Cada uno acomoda la ventana a su pantalla, como en un editor. | nueva |
| Divisores entre zonas y entre paneles | Se tiran con el puntero o con las flechas; doble clic vuelve al tamaño de fábrica. | | nueva |
| Panel plegado | Queda sólo su encabezado; doble clic en el encabezado o la flecha lo abre. Una zona de costado con todo plegado se achica a una tira con el ícono y la flecha de cada panel; la de abajo, a una tira baja. | Un panel plegado no puede dejar una columna vacía. | nueva |
| Columna derecha plegada | «Misión» primera, aunque esté cerrada (tocarla la abre desplegada), con `?` y cuántas preguntas esperan y la rueda con cuánto corre (ícono, número y palabras al pasar; sin nada, sólo su ícono). Los demás, sólo si están abiertos. Con «Misión» en otra zona no se repite. | Lo que más importa no puede perderse al plegar. | nueva |
| Lo que se recuerda | Zona, orden, tamaños, plegados y cerrados (`localStorage`, `hilos:acople`); la primera vez se toma el ancho y el estado de la barra anterior. `Restablecer paneles` vuelve a fábrica: Chats a la izquierda, Contexto y Cupo a la derecha, Cupo plegado. | | nueva |
| Panel Cupo | Lo mismo que el uso del riel, con detalle: uso de `5 h` y de la semana, ritmo semanal en palabras y el detalle por suscripción. El uso del riel sigue siempre a la vista; el panel no lo reemplaza. | Los cupos se ven sin clic; el panel es para el detalle. | nueva |
| `Ritmo de los workers`: `Ahorrar`, `Normal`, `Gastar` | El plan del día del reparto (`plan-dia.ts`, lo mismo que `pa --plan ahorrar-hoy` y `gastar-hoy`). `Normal` borra el plan de hoy sin tocar los días marcados como ausente. Sólo desde la computadora, no por la tailnet. | Cambiar el ritmo sin abrir una terminal. | nueva |
| Ventana angosta (tira forzada y cajón) | Si no entra el centro mínimo (`26rem`) con los costados abiertos, primero se achican hasta su mínimo (`15rem`), luego pasa la derecha a una tira (`data-forzado-tira`) y después la izquierda. Un clic en la tira abre el panel como cajón superpuesto sobre `.acople-medio`; `Esc` o clic afuera lo cierran sin cambiar lo guardado en `hilos:acople`. | En ventanas chicas (~950 px) el chat queda usable y al agrandar la ventana todo vuelve como estaba. | nueva |

## Forma

- Una línea por hilo (28 px), elegida por el dueño contra dos líneas (`maquetas/rediseno-0.4/barra-densa-b.html`): entran 26 hilos en vez de 6. A cambio, lo que no entra va al tooltip.
- A la derecha, siempre en este orden: frase tierna, modelo y esfuerzo, rayito, palabra o píldora, tiempo. Si falta lugar cede primero la frase, después el título; el modelo no cede.
- CSS sólo con tokens; textos en `es.ts` y `en.ts`; movimiento por `latido.ts` y con `prefers-reduced-motion` respetado.
