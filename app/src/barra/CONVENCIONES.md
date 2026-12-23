# Convenciones de la barra lateral

Cada señal de la barra con qué dice y por qué existe. Se fueron aprendiendo con el dueño, una por una, y no se las quiere repetir.
Regla: **antes de rediseñar la barra, leer esto y conservar cada señal, o justificar el cambio en el RESULTADO** (y corregir acá).
`tests/barra-convenciones.test.ts` controla las claves sobre el render.

Tres principios mandan sobre todos los demás:

1. **Cada ícono dice algo o no está.** Si hay que explicarlo, sobra. Lo que parece otra cosa (un triángulo que parece una flecha de desplegar) también sobra.
2. **Nada depende sólo del color.** Todo estado lleva ícono o palabra; lo que pide atención lleva las dos. El verde de la casa es turquesa (`--ok`), porque contra el rojo se confunde con deuteranomalía.
3. **Sólo llama lo que necesita algo de vos.** Lo que corre o terminó queda calmo; lo que falló o pregunta es lo único que resalta.

En escritorio, con Chats solo y desplegado a la izquierda, el riel lo enmarca en una columna de **416 px de fábrica**. La cabecera y el resumen van arriba, los proyectos en la lista de Chats y, al pie, Uso y los accesos a paneles.

## Un renglón por worker

En la computadora, adentro de su chat (Calientes, Anteriores y un proyecto elegido), un worker es un renglón: estado, nombre, ícono del modelo y tiempo (boceto A, elegido por el dueño). Misión y el celular no cambian.

- La palabra va en el mismo renglón sólo si no corre ni terminó bien (`en cola`, `Murió`, `No terminó`, `Le falta info`, `Te necesita`, `Trabado`…). El que falló o necesita algo lleva además su fondo de color.
- El nombre del modelo, el esfuerzo, el motivo de la cola y el nombre entero no se escriben: están en el globo (mouse y foco de teclado), arriba del menú del clic derecho y para el lector de pantalla.
- Alto fijo (24 px como mínimo): cambiar de estado no mueve nada. Sin tiempo queda su lugar, así el ícono no se corre.
- En angosto se cortan con «…» primero el nombre y después la palabra. De una máquina remota queda el ícono (sin conexión, también la palabra).
- La línea de plegado dice cuántos son, cuántos corren y cuántos esperan en cola.

Lo controla `scripts/prueba-renglones.mjs`.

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
| **Nunca ✓ en un líder** | | El ✓ marca un worker que terminó. La conversación del líder sigue. | igual |
| `2 sub.` con punto que late | Corren N subagentes: la sesión trabaja, no se enfría. Con eso no se muestra el caché. | `sub.chipTip`. | recuperada la palabra (el Riel dejaba un número suelto) |
| Ícono y nombre de la máquina (`EtiquetaMaquina`) | Dónde corre el chat: notebook, monitor, servidor o un equipo genérico, y su nombre. Con el enchufe suelto y «sin conexión», esa máquina no contesta. | Con sólo un ícono gris no se sabía si un chat estaba en la PC o en la laptop. | Va en el segundo renglón (nunca al lado del título), en todas las filas de chat y sólo con más de una máquina. En una columna muy angosta queda el ícono. |
| **Marca única del modelo, en texto gris y sin caja**, junto al ⚡ (ver «Marca única del modelo») | Con qué modelo y esfuerzo habla. En la barra angosta la palabra del esfuerzo pasa al tooltip y al `aria-label`. Un líder sin proceso no la lleva: ya dice `Murió`/`Cerrado`. | Saber con qué gasta cupo sin abrirlo (#1919). | cambió: la marca única reemplaza a las figuras de color por familia (rombo, círculo, triángulo, cuadrado). Sin chip con fondo (pedido del dueño, dirección B, tablero #2988): la única caja de una fila es la que pide algo. |
| Lo que hace ahora (`Corriendo Bash`) + cuánto lleva | Sólo líderes de la app, que cuentan lo que hacen. | B12. | recuperada: el tiempo del turno (`12 s`) en la columna del tiempo, lo que hace en su tooltip; la frase entera no entra en una línea. |
| `Archivar` / `Cerrar líder` al pasar el mouse | Quieto se archiva; respondiendo se cierra. Con ramas sin integrar o siendo de la app, pregunta en el mismo botón (otro clic confirma, Esc o irse cancela). | No perder nada de un clic. | igual |

## El rayito (el caché)

| Señal | Qué dice | Por qué existe | Estado |
| --- | --- | --- | --- |
| **`⚡ 21m`** | La conversación está caliente: el caché dura 21 min más; retomarla ahora sale barato. El tooltip lo dice en palabras. | Decide si conviene seguir ahora o dejarla. Es el dato que el dueño mira para no gastar. | **recuperada**: el Riel lo escondió hasta pasar el mouse, y sin mouse no había ninguna señal. Va siempre a la vista, como texto y antes del tiempo. Sin píldora (pedido del dueño, dirección B, tablero #2988). |
| **Bloque «Calientes»** (debajo de la bandeja de proyectos) | Primero los chats que esperan (`Te necesita`, con la mano), después los que corren y después los tibios o recientes, por vencimiento. El tibio lleva una llama y la palabra «Tibio». Un motor que no informa vencimiento lleva un reloj y `hace 4 min` durante una hora desde la última actividad. Los chats sin proceso quedan afuera. Junto al aro del proyecto van dos renglones. Arriba, el título con puntos suspensivos (entero en el globo) y el estado. Abajo, proyecto, modelo, esfuerzo y caché a la derecha. Sus workers van adentro de la misma tarjeta (una superficie y un borde para el chat y sus workers, tras una línea), plegables, con cantidad total y en marcha, alineados al texto del chat. **En la computadora cada worker es un renglón** (ver «Un renglón por worker»). En el celular y en los workers sin líder, dos líneas: título, ícono, modelo, esfuerzo y tiempo, con el motivo de la cola. El anillo identifica al worker que corre y el lector de pantalla lee `Trabajando`. Los avisos llevan ícono y palabra. La selección se reconoce por el fondo de acento, el contorno y el título en negrita, sin pastilla «Abierto». Abarca toda la tarjeta del líder o sólo la fila del worker elegido. El rayito con el tiempo de caché aparece si el motor informa el vencimiento. Los workers remotos también cuelgan de su líder por `jefe_id`. Los que esperan o corren sin líder van en filas chicas con su proyecto al final, bajo «Workers sin líder», los que esperan primero. Cada chat aparece una sola vez. Se respetan el filtro de proyecto y los contadores. Buscando, o sin chats calientes, el bloque se oculta. | Ubicar lo que estás usando y saber cuándo conviene retomar por el caché. Los escalones de tono y el espacio entre botones señalan dónde tocar. | vigente |
| **Isla «Anteriores N»** (debajo de «Calientes», con «Todos» elegido en la bandeja y sin buscar) | Una sola isla con los chats que no están en Calientes, planos, de todos los proyectos, sin cabeceras de proyecto: lo más reciente primero (o por nombre con `A-Z`). Con `Por proyecto` van agrupados dentro de la misma isla: encabezado con logo o monograma, nombre completo, cantidad y flecha para plegar (`aria-expanded`; el pliegue se recuerda), los proyectos por su chat más reciente y adentro por recencia; el renglón no repite el logo y un grupo plegado no entra en el recorrido del teclado. Cada chat muestra el logo del proyecto, el título completo y el estado (sólo si no está quieto: `Trabado`, `Murió`, `Cerrado`, `Para integrar`…, siempre con palabra), hace cuánto y el nombre del proyecto en el globo (`18 m`, `ayer`). En la fila del líder el modelo y el esfuerzo no se dibujan acá: quedan en el globo del renglón (`data-tip`). Entre un renglón y el siguiente, una línea fina (`--contorno-isla`); el elegido (chat o worker) lleva el mismo fondo y contorno de acento que en Calientes y su título en negrita, sin pastilla «Abierto». Un líder con workers lleva debajo la misma línea `N workers` de las islas de Calientes, plegada de fábrica; abierta, la misma fila de worker que en Calientes y Misión. Cada chat suelto (sin líder) es su propio renglón. Al final sigue `Cerrados · N`. Con un proyecto elegido se dibuja sólo ese proyecto, con su cabecera, el `+`, el orden a mano, `De Claude Code (N)` y `Archivados (N)`. Buscando, el árbol por proyecto de siempre. Los chats sueltos (sin líder) que esperan una decisión o corren suben a «Calientes» y no se repiten acá. | Con muchos proyectos el árbol por cabeceras dejaba todo pegado y repetía lo de la bandeja; ahora la bandeja es el selector y la lista es una sola. | nueva |
| **Bandeja de proyectos: arrastrar** (`arrastre-bandeja.ts`) | Dos gestos con el mouse (con el dedo, arrastrar es scrollear: ahí no aplica y quedan los menús). **Reordenar:** arrastrá la ficha de un proyecto y soltala entre otras dos; una línea vertical marca dónde cae. El orden es el mismo de siempre (`Orden.carpetas` en `nombres.json`, `reordenar`) y lo respeta la bandeja; «Orden por defecto» del menú lo borra. «Todos» y el home no se arrastran; un clic sin mover sigue eligiendo el proyecto; Escape o soltar afuera cancelan. **Mover un chat:** arrastrá una isla de «Calientes», un renglón de «Anteriores» o una fila con un proyecto elegido y soltala sobre la ficha de otro proyecto: la ficha se marca con un anillo y su globo dice `Mover a <proyecto>`; al soltar corre lo mismo que `Mover a proyecto…` del menú. Sobre su propio proyecto o afuera no hace nada. | Con la lista plana ya no hay cabeceras donde soltar: reordenar proyectos y mover chats de proyecto no pueden perderse con el rediseño. | nueva |
| **Bandeja de proyectos en el celular** | En el celular (`useAngosto`, una cosa a la vez) la bandeja de logos de la lista NO se dibuja: el riel angosto de la izquierda ya trae un logo por proyecto y «Todo», y se elige desde ahí (tocar la ficha filtra; «Todo» lo quita). Con el dedo, mantener apretada la ficha del riel muestra su globo; el menú del proyecto (`Ver sólo este proyecto` / volver a todos) sale al mantener apretada la cabecera del proyecto ya filtrado. En el escritorio la bandeja queda como siempre. En táctil (`pointer: coarse`) el chat de Calientes, `N workers`, cada worker de una isla, el renglón de «Anteriores» y el uso del riel angosto miden 44 px; el uso muestra el motor más apretado una sola vez (pastilla de alerta) y los demás en la lista. | Los logos no salían dos veces (riel y bandeja) ni el medidor de uso dos veces. | nueva |
| **Motivo de un worker en cola, en el celular** (`MotivoCola`) | Donde los demás tienen el tiempo, una frase corta (`Espera memoria`, `Espera lugar`, `Espera cupo`…); al tocarla, el porqué debajo, la memoria en GB. | La razón que escribe `pa` es larga, en español y en megas, y no entraba. | nueva |
| Texto blanco con un pulso | Quedan menos de 10 min (o 1/6 de un TTL corto): el pulso una sola vez. | Avisar sin molestar. | igual |
| Anillo vacío (el rayo sin carga) | `Uncached`: venció o no va a pegar; el próximo mensaje relee todo y gasta más cupo. La palabra vive en el tooltip y el lector de pantalla la sigue leyendo. | Va apagado: no pide nada, y la fila gana ancho para el título (#1919, pedido del dueño). | cambió: antes la palabra `Uncached` a la vista. Sigue sin depender del color: tiene forma (anillo vacío ≠ rayo), el nombre se apaga y el tooltip lo dice con palabras. |
| **`⚡ ?`** (líder Codex o Gemini activo) | Caché de ChatGPT o Gemini sin vencimiento informado (el stream no entrega TTL). El tooltip lo explica y nunca marca el hilo frío por TTL inexistente. | Saber que el motor maneja el caché solo sin inventar un reloj ni confundir con un motor sin caché. | nueva |
| Nada | Otro motor sin TTL (OpenCode, dsh) o sin dato. | `41ec09f`. | igual |
| Nada en un líder sin proceso y frío | `Murió`/`Cerrado` ya lo dice: el anillo al lado no suma. | Falta de lugar en una línea. | cambió |
| Con `te espera` | Se ve igual: es cuando más importa el caché. | | igual |
| En un worker | Sólo si terminó (no corriendo ni pidiendo atención). | Retomarlo también sale barato o caro. | recuperada |

Lo caliente se ubica por el rayito de su fila. Con el orden por prioridad sube su proyecto.

## El tiempo y la antigüedad

| Señal | Qué dice | Por qué existe | Estado |
| --- | --- | --- | --- |
| `<1 m`, `6 m`, `6 h`, `ayer`, `3 d` | Hace cuánto pasó lo último. `ayer` sólo de 24 a 48 h: menos de 24 h siempre dice `N h`, aunque haya cruzado la medianoche (el día calendario no cuenta). | La columna del tiempo es siempre «hace»: la palabra sobraba en cada fila. No se confunde con el caché, que lleva `⚡`. | cambió (2026-12-14, pulido): sin `hace`. |
| El tiempo de un líder de la app | Su último turno real (o su creación, si no tuvo ninguno): levantar el proceso (`--resume` al arrancar Trama, un statusline que recién nace) no lo mueve. Mientras responde o pide un permiso vale además lo que dice su proceso (`electron/actividad-lider.ts`). Los de terminal no cambian. | Tras un reinicio todos decían «hace 4 h» y Recientes mezclaba lo de hoy con lo de hace cuatro días. | cambió |
| `27 oct` (y el año si es de otro) | De más de una semana: la fecha. | `279e281`: «hace 23 d» ya no dice nada. | igual |
| `corre 38 s`, `corre 4 m`, `corre 1 h 05 m` | Lo que corre: el tiempo total que lleva corriendo. Segundos sólo el primer minuto. El tooltip dice desde cuándo (`Empezó 04:31`). | Una corrida larga no puede decir `ayer`; sin la palabra, `4 m` se leía como lo que terminó (#1919). | **recuperada**: el Riel usaba el mismo formato que lo terminado; la palabra `corre` es nueva. |
| Sin tiempo | Lo que pide una decisión y lo que está en cola. | Importa que espera; ahorra ancho al título. | recuperada |
| `te espera` sin tiempo al lado | La palabra y el rayito mandan; no entran los tres con un título que se lea. | | cambió |
| `12 hilos` · `3 h` | Cuenta de hilos de un proyecto plegado sin trabajo en marcha y tiempo desde su última actividad, cuando hay dato y espacio. | Lo mismo: la misma unidad en toda la barra. | vigente |
| `2 d 17 h` | Cuándo vuelve un cupo, desde un día, con horas. | `53c637e`: `2 d` solo no alcanzaba para planificar. | igual (detalle de cupos) |
| Lo escribe el reloj compartido (`Reloj`) | Un tic no re-renderiza filas. | Rendimiento (`renders.filas` lo controla el guion). | igual |

## El worker

Cuelga de su líder por el hilo del proyecto. Se abre tocando cualquier parte de la fila (`5af5b48`).

| Señal | Qué dice | Por qué existe | Estado |
| --- | --- | --- | --- |
| **Punto que late con doble onda**, en el color del proyecto | Está corriendo. Con movimiento reducido, quieto. | El movimiento es «vivo». En Calientes, Anteriores y Misión lo reemplaza un anillo. `latido.ts` mueve ambas señales sin animación CSS infinita. | El Riel conserva el punto. |
| Tramo del hilo encendido y lanzadera | Corre (decora; dice lo mismo que el punto). | Idea del Riel: el telar. | igual (es del Riel) |
| Frase tierna (`se esponja`) antes del tiempo | Corre. Se apaga en Ajustes y rota sola. | B17, pedido del dueño; reemplaza a «Trabajando» en el árbol por proyecto. | recuperada: va pegada al título y cede antes que él: entra entera o no se ve (con un título largo no se ve); sin asteriscos y sin el brillo (el movimiento ya lo hace el punto). |
| Anillo punteado que gira + `Trabado` | Sin avance hace rato: puede que haya que mirarlo. | No confundirlo con lo frenado a propósito. | recuperada (el Riel usaba las mismas dos barras que para frenado) |
| Dos barras + `Frenado` | Lo paró `pa --parar` a propósito. Nunca en rojo: no es un fallo. | | igual |
| `✕` coral + `No terminó` | Entregó pero falló (`fallo` de `pa --hilos`: rc ≠ 0 o `is_error`). Durante las primeras 24 h se destaca y cuenta en `Te necesita`. Cuando deja de contar, su fila conserva palabra e ícono. | B149 / NOCHE-6: un fallo con resultado parcial se veía como éxito. | vigente |
| Reloj + `En cola` | Espera puesto o lugar: no trabaja todavía. El motivo, en el tooltip. | | igual |
| ✕ en círculo coral, halo + `falló` y fila tintada | Murió sin que nadie lo frenara. El tooltip dice `Murió` o `No arrancó`. | Se ve desde lejos. | recuperado el tooltip |
| ? en círculo ámbar, halo + `decidir` y fila tintada | Pide que elijas algo. | `decidir` en vez de `pide decisión`: lo pide la línea única. | cambió la palabra (la frase, en el tooltip) |
| **Chip ámbar suave con `i` + `le falta info`** (`needs info`), y el mismo en la cabecera del worker | Frenó porque le faltó información (`FALTA:` en su resultado, estado `falta-info`). Su fila lleva el chip y conserva el fondo de la lista. Espera un dato de su líder y queda fuera de `Te necesita`. El tooltip explica qué pasó. | Marcar lo que quedó a medias. | vigente |
| Se calma al resolverse | Lo relanzado, integrado o visto deja de resaltar y de contar (`atencion-vigente.ts`). | `539ce20`: un fallo viejo ya atendido no puede seguir gritando. | igual |
| ✓ turquesa | Sólo en la fila de un worker que **terminó**. El tooltip y el lector de pantalla dicen `Terminó`. | Ahí sí es verdad. | igual |
| Título en negrita (`data-nuevo`) | Trajo algo que todavía no abriste. | | igual |
| Apagado (`data-apagada`) | Es de un líder y ya terminó: no compite con lo que trabaja. | | igual (ver «Fila fría») |
| **Fila fría** (worker apagado; líder sin proceso o con el caché vencido) | Título, modelo y tiempo en un gris más bajo que el de una fila viva, peso normal y la marca del modelo en gris. Nunca sólo el color: siguen `Murió`/`Cerrado`, el anillo vacío o el ✓. La que se mira, pide algo o trae algo sin abrir no se enfría. | Se distingue de un vistazo lo vivo de lo que ya se enfrió. | cambió (pedido del dueño, dirección B, tablero #2988): antes sólo el nombre, y en el worker no llegaba a verse. |
| Hojas + `compactando` + duración | Está compactando su contexto. | B19. | igual |
| **Marca única del modelo, en texto gris y sin caja** | Con qué modelo y esfuerzo corre (ver «Marca única del modelo»). En el árbol va a la derecha antes del rayito y del tiempo. En Calientes, Anteriores y Misión va bajo el título. **Se corta primero el título**. | Pedido del dueño (#1919). | **recuperada**; la marca única reemplaza a las figuras de color. Sin chip con fondo (pedido del dueño, dirección B, tablero #2988). |
| Título real: `pa --titulo`; sin él, «Título:» u objetivo breve del encargo | Cómo se llama el worker. Sin `--titulo` ni «Objetivo:», la primera línea con la tarea: se saltean las de reglas (`Seguí AGENTS.md…`, `Usá <skill>…`, `Reglas:`). | Casi todos los briefs empiezan con las reglas: los títulos eran iguales (#1919). | cambió |
| Rama, máquina y commits | En la vista del worker. El árbol por proyecto también los muestra en el tooltip de la derecha. | | El globo de Calientes, Anteriores y Misión usa ese espacio para el extracto del encargo. |
| `Integrar`, `Archivar`, `Retomar`, `Quitar` al pasar el mouse | Lo que le toca (`comoSettle`). `Quitar` con commits pide un segundo clic. | Lo que borra una rama confirma. | igual |

## Agrupado, orden y plegado

| Señal | Qué dice | Por qué existe | Estado |
| --- | --- | --- | --- |
| **Cabecera por proyecto, fija al desplazar la lista** | Nombre, logo o monograma y estado con ícono y palabra (`Falló`, `Te necesita`, `Corriendo` o `Quieto`). Si hay detalle y tiempo, se muestran donde entran. | Saber qué pasa en el proyecto aunque esté plegado. | vigente |
| **Un color por proyecto** | El mismo tono en el monograma o ícono y en el hilo. La cabecera usa el fondo de la lista y el nombre en peso medio. | Reconocer sin leer. | vigente |
| **Plegado por proyecto** | Primero manda la búsqueda, que abre sólo los proyectos con coincidencias. Después se abren el proyecto aislado y los que cumplen el filtro del resumen. Luego manda la elección manual que se guarda al tocar el nombre. En automático se abre si necesita atención, hay actividad, contiene el chat seleccionado o un líder tibio o reciente. | Dejar lo que importa a la vista y lo quieto en una línea. | vigente |
| **Embudo en la cabecera** | Se sacó (2026-12-15): elegir un proyecto se hace en la bandeja de logos, con «Todos» para volver. El menú del proyecto (clic derecho en su ficha de la bandeja o en su cabecera) conserva `Ver sólo este proyecto`. Plegar el proyecto mientras lo mirás filtrado conserva el plegado guardado de la lista completa. | Mirar un solo proyecto y volver a la lista completa. | cambió |
| **Columna achicada** (botón de la esquina o `Ctrl+B`, se recuerda) | Toda la columna pasa a monogramas o logos de proyecto, con marca de estado (`×`, `?` o cuántos corren). El resumen queda en ícono y número, y Uso y los accesos del pie se compactan. Volvé a tocar el botón o el atajo para recuperar Chats. | Darle ancho a la conversación y conservar las señales de los proyectos. | vigente |
| Encabezado marcado (`data-viendo`): nombre en negrita y marca corta a la izquierda | Lo que tenés abierto a la derecha es de acá. | Forma y peso, no color. | cambió (pedido del dueño, dirección B, tablero #2988): antes banda teñida. |
| **`+` en el encabezado de cada carpeta** (`Chat nuevo en <proyecto>`, `aria-label` y tooltip) | Abre un chat nuevo ya con esa carpeta (lo mismo que «Nueva tarea aquí» del menú). Va a la derecha del todo; no está en `Otras carpetas`. | Empezar algo en un proyecto sin pasar por el selector de carpeta. | nueva |
| Rueda y cantidad en la cabecera | `4 corriendo` indica cuántos trabajan ahora. Si el estado principal es `Falló` o `Te necesita`, la rueda y el número acompañan ese aviso. `4 en marcha` en el tooltip. | Se ve con el proyecto plegado. | vigente |
| Workers activos o que piden atención | Van en el cuerpo del proyecto. Al buscar aparecen también los terminados (`terminadosVisibles`). | Dejar espacio para lo que está pasando ahora y recuperar lo terminado cuando hace falta. | vigente |
| `Ver N más` | Los líderes quietos: en espera (30 min sin nada) y dormidos (sin proceso, más de una semana). Se ven de a dos. El tooltip dice cuántos de cada uno y que un dormido no se borra. | | cambió: reemplaza los pliegues «N en espera» y «N dormidos»; recuperadas las palabras en el tooltip. |
| `Recientes` / `A-Z` / `Por proyecto` / `Manual` | Cómo se acomoda; se recuerda. `Por proyecto` sólo agrupa «Anteriores» (ahí no rige lo movido a mano); el resto de la barra se ordena como `Recientes`. Lo movido a mano no cambia solo. En `Recientes`, lo que se ve de cada proyecto va por fecha, trabaje o esté quieto (`filasCarpeta`); qué queda detrás de `Ver N más` no cambia. | `279e281`. Antes los quietos iban siempre debajo y Recientes no parecía por fecha. | cambió |
| `Recientes`: carpeta por worker | Un worker con líder (`jefe_id`) sube sólo a su líder, y con él a la carpeta del líder; no sube la carpeta de su worktree. Un worker lanzado a mano sí sube su carpeta. | Un worker de Shark corrido en dotfiles hacía saltar dotfiles arriba y la barra se desordenaba sola. | nuevo |
| `Limpiar chats…` (en ese menú y en el de cada carpeta) | Un diálogo (`Limpiar.tsx`) con los líderes sin actividad hace más de 1, 3 (de fábrica), 7 o 30 días, sin workers vivos, sin responder ni permiso pendiente, sin subagentes y sin cola; entran los `Murió` y `Cerrado`. Todos marcados; `Archivar N` usa el mismo archivar que el botón de cada fila, sin segundo clic por fila. La conversación queda en disco. Lo que entra lo decide `limpiar-logica.ts`. | Los chats viejos se acumulaban y limpiarlos era uno por uno. | nueva |
| Un líder arrastrado sobre otra carpeta | Sobre una cabecera de otra carpeta (con un proyecto elegido sólo está la propia: ahí se suelta sobre su ficha de la bandeja, ver «Bandeja de proyectos: arrastrar») la carpeta que lo recibe se marca con un borde y la frase `Mover a esta carpeta`; soltar lo mueve ahí (también `Mover a proyecto…` del menú, con el teclado, que aclara al pie que sólo cambia la carpeta de la barra). Es una asignación a mano que gana sobre el cwd y el primer worker, persiste en `nombres.json` y se borra al moverlo a la carpeta que le tocaba sola. Su carpeta de trabajo no cambia; sus workers cuelgan de él en la carpeta nueva. | Organizar chats sin esperar a que `pa` los acomode. | nueva |
| La lista no se mueve mientras la mirás | Mouse, foco, arrastre o menú abierto congelan la foto. | Que no salte lo que estás por tocar. | igual |

## Arriba y abajo de la lista

| Señal | Qué dice | Por qué existe | Estado |
| --- | --- | --- | --- |
| **Resumen de tres segmentos** | `Te necesita`, `Corriendo` y `Para integrar` van en un renglón, con ícono, palabra y número. Con poco ancho, las palabras quedan en el nombre accesible y el tooltip. Tocá un segmento con cuenta para filtrar y usá `Ver todos` para volver. | Ver cuánto pide atención, trabaja o espera integración. | vigente |
| Buscador `Ctrl+F`, con `N de M` y lo buscado resaltado | Busca también en lo cerrado. Chats apaga los proyectos sin resultados. | | vigente |
| Nuevo líder (`+`, `Ctrl+N`) | Abre un chat nuevo. La carpeta la elige el pedido o la fijás con el `+` del proyecto. | | vigente |
| **Uso al pie de la columna** | Con la columna abierta hay una tabla con una fila por motor conectado y dos columnas de datos, `5 h` y `semana`. Cada ventana muestra barra fina, porcentaje usado y la marca del ritmo parejo si se conoce. `–` indica que falta un dato y, cuando corresponde, el motor dice `sin tope`. Un triángulo marca el aviso o el agotamiento. Con la columna achicada, cada motor muestra el porcentaje de su ventana más apretada y arriba se destaca la peor cuando ya avisa. Tocá Uso para abrir el detalle. El tooltip de cada motor lo dice en palabras (`5 horas: 5 % usado` · `va bien` · `vuelve en…`). La cuenta de Claude es la del contexto (`elegirContextoCupo`). | Comparar los cupos sin abrir el detalle. Ámbar desde 80 % o si al ritmo no llega. Rojo al agotarse, con ícono de aviso. | vigente |
| **Pie con palabras** (`BotonPie`, `.pie-etq`) | Con la columna de 380 px o más (consulta de contenedor del pie), cada botón lleva su palabra chica debajo del ícono (`Ramas`, `Estadísticas`, `Tablero`, `Privado`, `Reportar`, `Ajustes`), todos del mismo ancho para que cambiar de idioma no los mueva. Más angosta (y achicada, y celular) sólo íconos como siempre; el nombre accesible y el globo son los de siempre. | El ícono solo obliga a adivinar; con lugar, la palabra lo dice. | nueva |
| Detalle de cupos agrupado por suscripción | Un bloque por suscripción (Claude con sus cuentas; Google con Gemini, Argon y `Claude y GPT por Google`; OpenCode…), hilos como en Plan y cupos, `N % usado` y cuándo vuelve en cada renglón (oculto con 0 %). Lo agotado, en rojo **sólo en su renglón**, con la palabra `sin cupo, vuelve vie 01:01`. | Antes todo lo que no era Claude caía en «Otros motores» y un grupo agotado de Google parecía que lo agotaba todo (#1924). | cambió. `Free · 0 requests` pasa a `Gratis · sin límite conocido` (OpenCode no publica tope para los gratis; con tope, un porcentaje). |
| `Actualizado hace 2 m` junto a releer; `No se pudo actualizar · datos de hace 8 m` | Cuándo se leyó el uso; si la lectura falla se dice y lo que se ve queda apagado. | Nunca un número viejo como si fuera de ahora (#1924). | cambió |
| `Trama no cambia de cuenta sola` sólo con varias cuentas; pie `Ver Plan y cupos` | La nota sólo dice algo si hay una cuenta para cambiar. El enlace abre Ajustes > Plan y cupos. | Sin cuentas la frase era ruido (#1924). | cambió |
| `En uso` con tilde / `Usar primero` | Qué cuenta usa cada motor. Es la única palomita de cupos: va con su palabra. Trama no rota de cuenta sola. | `959f3b4`. | igual |
| Número en el Tablero | Cuántos ítems te esperan ahí. | | igual |
| **Pastilla `Actualizar` junto a «Trama»** (riel ancho) | Hay una Trama nueva o un build listo para reiniciar. Si el reinicio cortaría algo dice `En espera` (con reloj) y su globito a quién espera; instalando, `Instalando`. Con un reinicio listo, el aviso del release no se muestra (serían dos `Actualizar`). | Los avisos al pie de la lista de chats eran incómodos (pedido del dueño, 2026-12-14): **al pie de la lista no va ningún aviso**. | cambió: antes al pie de la lista. |
| **Pastilla `Novedades`** junto a «Trama» | Hay una versión recién instalada. Cerrar su globito de cualquier forma la da por vista. Al lado de `Actualizar` queda en su ícono. | | cambió: antes al pie, y sólo `Listo` la cerraba. |
| **Línea `Dell · otra versión`** (o `sin conexión`) bajo la cabecera del riel, con el ícono de la máquina | Qué máquina no está del todo bien; el detalle, en el tooltip. Debajo van las demás líneas (PC apagada, Claude Code y CLIs nuevos, workers, programados, volvió a la anterior, PATH, falta configurar). | | cambió: antes al pie. |
| **«Trama va a comprimir…»** con `Dale` y `No, gracias` (`AvisoLimpieza.tsx`) | La limpieza semanal pide permiso antes de la primera vez. Queda hasta que se contesta (ahí o en Ajustes > Proyectos) y no vuelve. Sólo en la PC. | Nada se comprime ni se borra solo sin que la persona lo haya dicho. | nueva |
| **Punto sobre el logo** (riel angosto y celular) | Hay avisos: tocar el logo abre un menú con todos y `Ocultar la barra`. Lo que se abre solo abre también el menú. | No hay lugar para palabras. | nueva |
| Avisos de workers (en esas líneas) | Uno por worker: turquesa terminó, ámbar decisión o `le falta info`, coral falló; botón de relanzar. | | igual |

## Secciones especiales

| Señal | Qué dice | Por qué existe | Estado |
| --- | --- | --- | --- |
| `De Claude Code (N)` | Conversaciones de Claude Code que no se abrieron desde Trama, plegadas al final de cada proyecto. Tocar una la retoma; sus archivos no se tocan. `Sin carpeta` y `Otra cuenta` lo dicen. Buscador si son muchas. | `4ed1e11`. | igual |
| `Otras carpetas` | Lo de Claude Code de carpetas que no son proyectos. | | igual |
| Inicio | La carpeta personal; una línea de ayuda explica por qué hay conversaciones ahí. | | igual |
| `sin líder` | Rotula los workers lanzados sin líder cuando el proyecto está abierto y al menos una de sus filas se ve. Los workers vivos cuyo líder cerró o murió cuelgan directo de la carpeta. | | vigente |
| `Cerrados · N` | Lo que `pa` ya cerró, al fondo, plegado. Dice cómo: `Integrado`, `Cerrado`, `Descartado`, `Revertido`. | | igual |
| Raya en el color del proyecto, en Cerrados | De qué proyecto es: están todos mezclados. El nombre, en el tooltip. | | cambió: antes era texto (`Integrado · atlas · hace 3 d`), que no entra en una línea. |
| Subagentes bajo el líder | Descripción, modelo y esfuerzo («del líder» si los heredó), estado, tiempo, tokens y lo último que hizo; se pliegan y archivan. Punto que late si corre. | `a0da0f3`, `d32e88e`. Uno callado 15 min figura parado, no corriendo (`f559d18`). | igual |

## Paneles acoplables

En escritorio (`Acople.tsx`), Chats se acopla a la izquierda, a la derecha o abajo. Cuando queda solo y desplegado a la izquierda y hay espacio, forma una columna con el riel. Si se mueve, comparte la izquierda o pasa a una tira, el riel vuelve a dibujarse aparte. En celular (`<= 35rem`), la lista y el chat abierto se ven por separado.

| Señal | Qué dice | Por qué existe | Estado |
| --- | --- | --- | --- |
| Agarre y menú `⋯` del panel | Arrastrá por el agarre o elegí la zona en el menú `⋯`. Al arrastrar, las tres zonas llevan un rótulo y una raya marca dónde cae el panel. | Acomodar la ventana a la pantalla. | vigente |
| **`Plegar Chats` en `⋯`** | En la columna única, el agarre y `⋯` aparecen al pasar el mouse por la cabecera o al llegar con Tab. Con el dedo quedan a la vista. `Plegar Chats` manda el panel a la tira, desde donde se puede desplegar con la flecha. | Plegar el panel Chats desde su cabecera. | vigente |
| Divisores entre zonas y entre paneles | Se tiran con el puntero o con las flechas; doble clic vuelve al tamaño de fábrica. | | nueva |
| Panel plegado | Queda sólo su encabezado; doble clic en el encabezado o la flecha lo abre. Una zona de costado con todo plegado se achica a una tira con el ícono y la flecha de cada panel; la de abajo, a una tira baja. | Un panel plegado no puede dejar una columna vacía. | nueva |
| Columna derecha plegada | «Misión» primera, aunque esté cerrada (tocarla la abre desplegada), con `?` y cuántas preguntas esperan y la rueda con cuánto corre (ícono, número y palabras al pasar; sin nada, sólo su ícono). Los demás, sólo si están abiertos. Con «Misión» en otra zona no se repite. | Lo que más importa no puede perderse al plegar. | nueva |
| Lo que se recuerda | Zona, orden, tamaños, plegados y cerrados (`localStorage`, `hilos:acople`). `Restablecer paneles` despliega Chats a la izquierda y Misión a la derecha. Contexto, Cupo y Tablero quedan cerrados. | | vigente |
| Panel Cupo | Lo mismo que el uso del riel, con detalle: uso de `5 h` y de la semana, ritmo semanal en palabras y el detalle por suscripción. El uso del riel sigue siempre a la vista; el panel no lo reemplaza. | Los cupos se ven sin clic; el panel es para el detalle. | nueva |
| `Modo de gasto`: `Ahorrar`, `Normal`, `Gastar`, y `Hasta cuándo` | La misma tarjeta (`TarjetaPlanDia.tsx`) en el panel Cupo y en Ajustes > Plan y cupos. Es el modo de `pa --plan` (`plan-dia.ts`): vale sólo hoy, hasta una fecha o hasta que se reinicie el cupo semanal, y una frase dice cuándo vuelve solo a normal. `Normal` lo saca sin tocar los días marcados como ausente. Se guarda al tocar, desde la PC y desde el celular. | Cambiar cuánto gastan los workers sin abrir una terminal. | nueva |
| Ventana angosta (tira forzada y cajón) | Si no entra el centro mínimo (`26rem`) con los costados abiertos, primero se achican hasta su mínimo (`15rem`), luego pasa la derecha a una tira (`data-forzado-tira`) y después la izquierda. Un clic en la tira abre el panel como cajón superpuesto sobre `.acople-medio`. Cerralo con `Esc` o clic afuera. | Al agrandar la ventana vuelve el acomodo guardado. | vigente |

## Pasos del chat

El trabajo de cada turno del líder queda plegado en un renglón. En vivo muestra lo que está haciendo y cuánto lleva. Al terminar muestra el resumen y la duración, cuando hay dato. Tocá el renglón para desplegar los pasos. El texto de la conversación y los pedidos aparecen en el chat.

## Marca única del modelo

Un modelo se ve igual en toda la app (`src/ui/MarcaModelo.tsx`, lógica pura en `src/ui/marca-modelo.ts`, CSS en `src/ui/marca-modelo-estilos.css`; `tests/marca-modelo.test.ts`). De izquierda a derecha: **logo del fabricante, nombre corto con su versión, cuatro barritas de esfuerzo y la palabra del esfuerzo** («Fable 5.2 ▂▃▅▇ xhigh»). Reemplaza a las figuras de color por familia (rombo, círculo, triángulo, cuadrado), al nombre solo, al logo solo y al esfuerzo como texto suelto: **no se vuelven a dibujar.**

- Barritas: `low` 1, `medium` 2, `high` 3, `xhigh` 4; `max` las cuatro llenas y la palabra «max». Siempre son cuatro, de ancho fijo: el nivel no mueve el renglón.
- Logo: Anthropic, OpenAI, Google, la «G» con Anthropic (`agy`) u OpenCode; un modelo sin fabricante conocido (local, gratuito) lleva el ícono genérico, nunca un hueco.
- Sin esfuerzo conocido (o `off`): la marca va sin barritas ni palabra.
- Dos tamaños: **compacto** (filas de la lista, línea de actividad) y **normal** (cabecera del chat, compositor). El esfuerzo nunca se lee sólo por las barritas: la palabra va al lado y, en el compacto cuando no entra (columna de Chats de 340 px o menos), queda en el tooltip y en el `aria-label` («Fable 5.2, esfuerzo xhigh»; clave `marca.aria`).
- Las cápsulas del compositor (modelo y esfuerzo) llevan cada una su parte (`parte="logo"` y las barritas de `Barritas`); su texto va aparte.

## Forma

- Una línea por hilo (28 px), elegida por el dueño contra dos líneas (`maquetas/rediseno-0.4/barra-densa-b.html`): entran 26 hilos en vez de 6. A cambio, lo que no entra va al tooltip.
- A la derecha, siempre en este orden: frase tierna, modelo y esfuerzo, rayito, palabra o píldora, tiempo. Si falta lugar cede primero la frase, después el título; el modelo no cede.
- CSS sólo con tokens; textos en `es.ts` y `en.ts`; movimiento por `latido.ts` y con `prefers-reduced-motion` respetado.
