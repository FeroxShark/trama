# Convenciones de la barra lateral

Cada señal de la barra con qué dice y por qué existe. Se fueron aprendiendo con el dueño, una por una, y no se las quiere repetir.
Regla: **antes de rediseñar la barra, leer esto y conservar cada señal, o justificar el cambio en el RESULTADO** (y corregir acá).
`tests/barra-convenciones.test.ts` controla las claves sobre el render.

Tres principios mandan sobre todos los demás:

1. **Cada ícono dice algo o no está.** Si hay que explicarlo, sobra. Lo que parece otra cosa (un triángulo que parece una flecha de desplegar) también sobra.
2. **Nada depende sólo del color.** Todo estado lleva ícono o palabra; lo que pide atención lleva las dos. El verde de la casa es turquesa (`--ok`), porque contra el rojo se confunde con deuteranomalía.
3. **Sólo llama lo que necesita algo de vos.** Lo que corre o terminó queda calmo; lo que falló o pregunta es lo único que resalta.

En escritorio, con Chats solo y desplegado a la izquierda, el riel lo enmarca en una columna de **416 px de fábrica**. La cabecera y el resumen van arriba, los proyectos en la lista de Chats y, al pie, Uso y los accesos a paneles.

## Caja por proyecto (opción B, 2026-12-30)

- **Arriba:** logo, buscador (con orden y «buscar en todo» adentro), «+» y plegar; debajo los proyectos (celular) y, en un renglón, los contadores y el historial. La palabra «Trama» no va.
- **Una caja por proyecto** (y una de Fijados), con línea fina entre chats; nada de cápsulas ni tarjetas por chat. Poco espacio entre chats, más entre proyectos, más entre secciones.
- **Renglón:** título y caché arriba; abajo, el ícono del estado al lado de su palabra (el logo sólo lleva el dibujito del gesto). Los workers se pliegan a la derecha de ese renglón.
- **«Demás proyectos»** es un renglón que se despliega y recuerda cómo quedó; cerrado dice con ícono y palabra lo que adentro necesita algo. Sin nada caliente ni fijado arranca abierto. Reemplaza a «N proyectos más».

## Fijados

- **Arriba de todo, en una sola pieza:** el título lleva la chinche, la palabra «Fijados» y la cuenta (pedido del dueño: que diga que están fijados). Un renglón fino por chat con la marca del proyecto, el nombre y el estado con ícono y palabra; el quieto dice hace cuánto, sin verse apagado. Sin workers y sin pastilla: el abierto lleva sólo contorno. Sin fijados no hay nada.

## Lo vivo, lo viejo y los workers (dirección A, 2026-12-28)

En celular y computadora, sólo lo vivo (pide, pregunta, se cortó, corre, sigue solo, terminó hace poco, tibio) lleva tarjeta.

- **Workers en árbol adentro de la tarjeta:** encabezado plegable siempre a la vista («3 workers · 1 corriendo»). Cada worker cuelga de una línea de árbol en dos renglones: arriba, nombre, estado con ícono y palabra más el tiempo; abajo, «en qué anda» (sale de lo que la ventana ya tiene: `cola-motivo.ts`, actividad cargada en memoria o resultado; sin dato no hay renglón ni hueco) más modelo (logo y nombre) y esfuerzo. «En cola» va en gris: el ámbar queda sólo para lo que necesita al dueño.
- **Chat «Terminó»:** tilde, palabra y tono verde calmo (`--ok` mezclado con `--texto`), distinto de los otros estados y nunca color solo.
- **Chats viejos («Anteriores N»):** debajo de lo vivo (y al abrir un proyecto sin nada vivo), con una línea fina. Renglón sin caja, título en peso normal, fecha relativa a la derecha («ayer», «hace 3 días», «hace 2 semanas») y abajo máquina (sin color) y «Para integrar» si corresponde. «N no terminaron» y «Archivados (N)» comparten un renglón sin caja al final.
- **En la computadora:** en el chat abierto se muestra también «Corriendo» a la vista, y modelo, esfuerzo, máquina y caché en su segundo renglón; en los demás vivos, un renglón (salvo `Necesita tu respuesta`, que baja para no cortar el título). Un suelto sigue en un renglón sin pieza.
- **Fondo de imagen y tema claro en el celular:** lo viejo sin caja hereda el tono alto de contraste sobre el fondo (`fondo-celular.css`, ≥ 4,5:1).

## Un renglón por worker (vista de proyecto solo y sueltos)

En la vista de un proyecto elegido (`Carpeta`) y en los workers sueltos en la computadora, un worker sigue en un renglón: estado, nombre, ícono del modelo y tiempo. Misión sigue con sus dos líneas.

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
| Corona en círculo ámbar, halo + mano y `Necesita tu respuesta` | Pide un permiso o preguntó algo, y no avanza sin vos. | Lo que espera es lo único que llama desde lejos. | cambió (2026-12-27, pedido del dueño): antes `te espera` salía también en lo que había terminado. El motivo, en el tooltip. |
| Alerta y `Se cortó`, en coral | Se cortó por un error o un límite y no sigue solo. | Hay que retomarlo a mano. | nueva |
| Tilde y `Terminó`, en verde calmo (`--ok`) | Terminó el turno y queda en pausa. Al abrirlo se va. Con workers en marcha no sale: todavía corre. | Distinguirlo de un vistazo de los demás estados sin depender sólo del color. | cambió (2026-12-28) |
| Reloj y `Sigue 23:52` o `Sigue solo`, sin color | Retoma solo: tiene algo de fondo o una tarea programada. | No hay que hacer nada. | nueva |
| Rojo en el líder por un worker suyo | (Ya no.) Antes el `✕` reemplazaba la corona. | | cambió en `a48526d`: el worker que falló está a la vista justo debajo y resalta él; el líder no lo repite. |
| **✓ en un líder, sólo al lado de `Terminó`** | Terminó su turno. | Nunca reemplaza la corona ni va suelto: el glifo ✓ solo es de un worker. | cambió (2026-12-27): antes, nunca. |
| `2 sub.` con punto que late | Corren N subagentes: la sesión trabaja, no se enfría. Con eso no se muestra el caché. | `sub.chipTip`. | recuperada la palabra (el Riel dejaba un número suelto) |
| Ícono y nombre de la máquina (`EtiquetaMaquina`) | Dónde corre el chat: notebook, monitor, servidor o un equipo genérico, y su nombre. Con el enchufe suelto y «sin conexión», esa máquina no contesta. | Con sólo un ícono gris no se sabía si un chat estaba en la PC o en la laptop. | Va en el segundo renglón (nunca al lado del título), en todas las filas de chat y sólo con más de una máquina. En una columna muy angosta queda el ícono. |
| **Marca única del modelo, en texto gris y sin caja**, junto al ⚡ (ver «Marca única del modelo») | Con qué modelo y esfuerzo habla. En la barra angosta la palabra del esfuerzo pasa al tooltip y al `aria-label`. Un líder sin proceso no la lleva: ya dice `Murió`/`Cerrado`. | Saber con qué gasta cupo sin abrirlo (#1919). | cambió: la marca única reemplaza a las figuras de color por familia (rombo, círculo, triángulo, cuadrado). Sin chip con fondo (pedido del dueño, dirección B, tablero #2988): la única caja de una fila es la que pide algo. |
| Lo que hace ahora (`Corriendo Bash`) + cuánto lleva | Sólo líderes de la app, que cuentan lo que hacen. | B12. | recuperada: el tiempo del turno (`12 s`) en la columna del tiempo, lo que hace en su tooltip; la frase entera no entra en una línea. |
| `Archivar` / `Cerrar líder` al pasar el mouse | Quieto se archiva; respondiendo se cierra. Con ramas sin integrar o siendo de la app, pregunta en el mismo botón (otro clic confirma, Esc o irse cancela). | No perder nada de un clic. | igual |

## El rayito (el caché)

| Señal | Qué dice | Por qué existe | Estado |
| --- | --- | --- | --- |
| **`⚡ 21m`** | La conversación está caliente: el caché dura 21 min más; retomarla ahora sale barato. El tooltip lo dice en palabras. | Decide si conviene seguir ahora o dejarla. Es el dato que el dueño mira para no gastar. | **recuperada**: el Riel lo escondió hasta pasar el mouse, y sin mouse no había ninguna señal. Va siempre a la vista, como texto y antes del tiempo. Sin píldora (pedido del dueño, dirección B, tablero #2988). |
| **Bloque «Calientes»** (debajo de la bandeja de proyectos) | Por urgencia (`RANGO` en `calientes-logica.ts`): `Necesita tu respuesta` (mano), `Se cortó` (alerta), `Terminó` (tilde), corriendo (anillo), `Sigue solo` (reloj) y los tibios o recientes, por vencimiento. En los tres primeros, el que está así hace más va primero. Los contadores, el globito «?» y el filtro `Te necesita` cuentan sólo los dos primeros y las decisiones de workers. El tibio lleva una llama y la palabra «Tibio». Un motor que no informa vencimiento lleva un reloj y `hace 4 min` durante una hora desde la última actividad. Los chats sin proceso quedan afuera. Junto al aro del proyecto van dos renglones. Arriba, el título con puntos suspensivos (entero en el globo) y el estado. Abajo, proyecto, modelo, esfuerzo y caché a la derecha. Sus workers van adentro de la misma tarjeta (una superficie y un borde para el chat y sus workers, tras una línea), plegables, con cantidad total y en marcha, alineados al texto del chat. **En la computadora cada worker es un renglón** (ver «Un renglón por worker»). En el celular y en los workers sin líder, dos líneas: título, ícono, modelo, esfuerzo y tiempo, con el motivo de la cola. El anillo identifica al worker que corre y el lector de pantalla lee `Trabajando`. Los avisos llevan ícono y palabra. La selección se reconoce por el fondo de acento, el contorno y el título en negrita, sin pastilla «Abierto». Abarca toda la tarjeta del líder o sólo la fila del worker elegido. El rayito con el tiempo de caché aparece si el motor informa el vencimiento. Los workers remotos también cuelgan de su líder por `jefe_id`. Los que esperan o corren sin líder van en filas chicas con su proyecto al final, bajo «Workers sin líder», los que esperan primero. Cada chat aparece una sola vez. Se respetan el filtro de proyecto y los contadores. Buscando, o sin chats calientes, el bloque se oculta. | Ubicar lo que estás usando y saber cuándo conviene retomar por el caché. Los escalones de tono y el espacio entre botones señalan dónde tocar. | vigente |
| **Carpetas por proyecto** (`ListaGrupos.tsx`) | Cada proyecto una sola vez, con logo, nombre y sus chats calientes siempre a la vista. «N más» abre el resto; se recuerda. Plegado avisa con ícono y palabra (`1 murió`, `1 te necesita`, `Para integrar`; si hay varias, las demás con ícono y número, enteras en el globo y el lector). Lo que no tiene nada caliente va en «Demás proyectos», con hace cuánto y cantidad. El renglón frío lleva título y estado o tiempo; el modelo, en el globo. | Un proyecto con un chat que necesita respuesta o se cortó va arriba de todos, también con orden a mano; entre ellos y en el resto manda lo puesto a mano. Un solo lugar por proyecto, como las carpetas de T3 Code, sin perder Calientes ni Uso (elegido por el dueño, boceto C). | reemplaza a «Anteriores», al aro y a la brasa del caché (queda el rayito con el tiempo) |
| **Arrastrar en las carpetas** (`arrastre.ts`) | El encabezado ordena los proyectos dentro de su parte; un chat sobre otro proyecto se mueve (contorno y `Mover a esta carpeta`); los fríos se ordenan entre sí. Escape o afuera cancelan. Con el dedo no aplica: quedan los menús. | Los gestos de la bandeja, sin la bandeja. | cambió |
| **Carpetas en el celular** | Los mismos grupos, con blancos de 44 px. Mantener apretado el encabezado abre su menú. La tira de proyectos de arriba sigue filtrando. | Misma lista en las dos pantallas. | cambió |
| **Motivo de un worker en cola, en el celular** (`MotivoCola`) | Donde los demás tienen el tiempo, una frase corta (`Espera memoria`, `Espera lugar`, `Espera cupo`…); al tocarla, el porqué debajo, la memoria en GB. | La razón que escribe `pa` es larga, en español y en megas, y no entraba. | nueva |
| Texto blanco con un pulso | Quedan menos de 10 min (o 1/6 de un TTL corto): el pulso una sola vez. | Avisar sin molestar. | igual |
| Anillo vacío (el rayo sin carga) | `Uncached`: venció o no va a pegar; el próximo mensaje relee todo y gasta más cupo. La palabra vive en el tooltip y el lector de pantalla la sigue leyendo. | Va apagado: no pide nada, y la fila gana ancho para el título (#1919, pedido del dueño). | cambió: antes la palabra `Uncached` a la vista. Sigue sin depender del color: tiene forma (anillo vacío ≠ rayo), el nombre se apaga y el tooltip lo dice con palabras. |
| **`⚡ ?`** (líder Codex o Gemini activo) | Caché de ChatGPT o Gemini sin vencimiento informado (el stream no entrega TTL). El tooltip lo explica y nunca marca el hilo frío por TTL inexistente. | Saber que el motor maneja el caché solo sin inventar un reloj ni confundir con un motor sin caché. | nueva |
| Nada | Otro motor sin TTL (OpenCode, dsh) o sin dato. | `41ec09f`. | igual |
| Nada en un líder sin proceso y frío | `Murió`/`Cerrado` ya lo dice: el anillo al lado no suma. | Falta de lugar en una línea. | cambió |
| Con `Necesita tu respuesta`, `Se cortó` o `Terminó` | Se ve igual: es cuando más importa el caché. | | igual |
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
| `Necesita tu respuesta`, `Se cortó`, `Terminó` o `Sigue solo` sin tiempo al lado | La palabra y el rayito mandan; no entran los tres con un título que se lea. | | cambió |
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
| `⊘` + `N no terminaron`, al final de su proyecto | Sin líder vivo: lo que murió, se paró o entregó fallado, plegado en un renglón (`sin-terminar.ts`). Abierto, `Quitar todos` los archiva a los 8 s (hasta entonces, `Deshacer`; no borra resultados ni ramas). No prende contadores ni marcas. Lo que pide una respuesta nunca entra. Buscando no se pliega. | La lista se llenaba de workers muertos sueltos (27/12). | cambió: ya no hay una fila por cada uno ni cuentan como `falló` |
| `✕` + `N fallaron`, debajo de su líder | Los fallos de un líder vivo en una sola línea que se abre. Los maneja el líder: no cuentan en `Te necesita` ni marcan el proyecto. | Una fila roja por worker pedía algo que no le toca a la persona. | cambió |
| `Título · N` | Varias corridas sin líder con el mismo título, juntas; al tocarla, cada una. | Ocho `Revisión de una rama sensible` seguidas no decían nada más que una. | nueva |
| `En cola, vuelve a las 12:46` | Lo que espera cupo: reloj quieto, sin tiempo de trabajo, y su líder no gira por él. | Figuraba girando con `1 h 22 m`. | cambió el texto (`Espera cupo, sigue…`) |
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
| **Uso al pie de la columna** | Con la columna abierta hay una columna por suscripción conectada, con un número (lo más usado entre sus ventanas generales) y una barrita. Fable, Argon y `Claude y GPT por Google` no tienen barra: si uno se agota, la suscripción lleva el círculo tachado y sale un renglón (`Claude y GPT por Google: sin cupo, vuelve vie 15:24`). `—` indica que falta la lectura y `libre` que no hay tope publicado. Un triángulo marca que queda poco. Con la columna achicada, cada motor muestra el porcentaje de su ventana más apretada y arriba se destaca la peor cuando ya avisa. Tocá Uso para abrir el detalle. El tooltip de cada motor lo dice en palabras (`5 horas: 5 % usado` · `va bien` · `vuelve en…`). La cuenta de Claude es la del contexto (`elegirContextoCupo`). | Comparar los cupos sin abrir el detalle. Ámbar desde 80 % o si al ritmo no llega. Rojo al agotarse, con ícono de aviso. | vigente |
| **Pie con palabras** (`BotonPie`, `.pie-etq`) | Con la columna de 380 px o más (consulta de contenedor del pie), cada botón lleva su palabra chica debajo del ícono (`Ramas`, `Estadísticas`, `Tablero`, `Privado`, `Reportar`, `Ajustes`), todos del mismo ancho para que cambiar de idioma no los mueva. Más angosta (y achicada, y celular) sólo íconos como siempre; el nombre accesible y el globo son los de siempre. | El ícono solo obliga a adivinar; con lugar, la palabra lo dice. | nueva |
| **Tus suscripciones** (`PanelSuscripciones.tsx`), lo que abre Uso | Una fila por suscripción con su número y un renglón (`Alcanza hasta el domingo`, `No llega: se acaba el sábado`, `Conectado, no informa su uso`), y abierta la de la columna que se tocó: 5 horas y semana con cuándo vuelven, si alcanza a este ritmo, `Límites de adentro` (Fable, Argon, `Claude y GPT por Google`) en letra chica y sin barra, plan y las otras cuentas. Lo agotado va en rojo **sólo en su renglón**, con ícono y la palabra `sin cupo, vuelve vie 01:01`. | Una suscripción con tres barras no se entendía (elegido por el dueño, boceto A). Un grupo agotado de Google no agota la suscripción (#1924). | reemplaza al detalle con un bloque por suscripción. `Gratis · sin límite conocido` pasa a `Gratis, sin tope conocido`. |
| `Actualizado hace 2 m` junto a releer; `No se pudo actualizar · datos de hace 8 m` | Cuándo se leyó el uso; si la lectura falla se dice y lo que se ve queda apagado. | Nunca un número viejo como si fuera de ahora (#1924). | cambió |
| `Trama no cambia de cuenta sola` sólo con varias cuentas; pie `Ver Plan y cupos` | La nota sólo dice algo si hay una cuenta para cambiar. El enlace abre Ajustes > Plan y cupos. | Sin cuentas la frase era ruido (#1924). | cambió |
| `En uso` con tilde / `Usar primero` | Qué cuenta usa cada motor. Es la única palomita de cupos: va con su palabra. Trama no rota de cuenta sola. | `959f3b4`. | igual |
| Número en el Tablero | Cuántos ítems te esperan ahí. | | igual |
| **Pastilla `Actualizar` junto a «Trama»** (riel ancho) | Hay una Trama nueva o un build listo para reiniciar. En la computadora, desde que se pide la actualización no hay pastilla ni globito: se cuenta en la cabecera (título al lado del logo, cuatro tramos, lo que falta si hay con qué; espera, error e instalada en el mismo lugar), y plegada, los tramos bajo el logo. En el celular: si el reinicio cortaría algo dice `En espera` (con reloj) y su globito a quién espera; instalando, `Instalando`. Con un reinicio listo, el aviso del release no se muestra (serían dos `Actualizar`). | Los avisos al pie de la lista de chats eran incómodos (pedido del dueño, 2026-12-14): **al pie de la lista no va ningún aviso**. | cambió: antes al pie de la lista. |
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
- En la fila de un chat de «Calientes» nada se aplasta ni se pisa: lo que no entra se va entero, en orden: esfuerzo, máquina, dibujo del modelo (siguen en el globo y para el lector de pantalla). Quedan el estado y el tiempo, que si al lado no entra sube al renglón del título (`useEnFila`, piezas.tsx). Lo mide `scripts/prueba-cortados.mjs`.
- CSS sólo con tokens; textos en `es.ts` y `en.ts`; movimiento por `latido.ts` y con `prefers-reduced-motion` respetado.

## Flecha en el chat y barra angosta (computadora)

- La flecha que pliega los workers es de la pieza del chat y no suma renglón: aparece al apuntar la pieza o con el teclado, en el lugar del
  ícono de estado. En un chat quieto y en táctil está siempre. Plegada, es un renglón con texto.
- Con la lista a 17rem o menos se ocultan a la vista el dibujo del modelo y la palabra del estado del worker (queda el ícono; la palabra
  sigue para el lector de pantalla y el modelo en el globo). Las señales del proyecto quedan en ícono y número, y con señales no va «N más».

## El logo de cada chat (2026-12-28)

Cada chat de «Calientes» lleva a la izquierda el logo de su modelo (`LogoChat.tsx`). Mientras trabaja hace el gesto de lo que hace (pensar, leer, escribir, correr, buscar, repartir), con un dibujito en la esquina y la frase en palabras; «Corriendo» queda para el lector. Sólo datos reales: sin saber qué hace, quieto y «Corriendo». En la computadora el ícono de estado pasó a la esquina del logo y la fila es siempre de dos renglones, así no cambia de alto. En el celular, tocar la fila lleva el logo hasta el de adentro y volver hace el camino inverso (`vuelo-logo.ts`).
