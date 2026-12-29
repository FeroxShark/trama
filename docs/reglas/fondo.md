# Reglas: fondo

Salieron de `AGENTS.md` (sección «Cómo se trabaja» y «Mapa rápido»): van enteras, sin resumir.

## Salida en vivo de una tarea de fondo

- **Salida en vivo de una tarea de fondo (`app/electron/tarea-salida.ts`, canal `tarea:salida`, se ve al desplegar una tarea en el techo de la caja, fila y salida en `app/src/hilo/Fondo.tsx`):** lee sólo el
final (16 KB, 200 líneas) de `<tmp>/claude[-<uid>]/<cwd>/<sid>/tasks/<id>.output` (la ruta sale de "Output is being written to:" del resultado), con la ruta
resuelta (`realpath.native`) antes de validar: un enlace o un `../` fuera de eso es `null`. El canal también lo llama el celular, así que NUNCA se le agrega lectura de
rutas libres. La salida de un Agent es un enlace al transcript (fuera del temporal): queda "sin salida todavía" a propósito. Sin polling en reposo: el `setTimeout`
(2 s) vive sólo mientras la fila está desplegada y la ventana visible. Captura: `HILOS_VARIANTE=tres-abierto` en `lider-techo`.

## El techo de la caja: lo que está corriendo en un chat

- **Una sola pieza (`app/src/hilo/Techo.tsx`, `techo-caja.css`):** `.compo` envuelve, de arriba abajo, la escena del logo (lo que hace el líder), el techo (lo que corre), la cola (`Bandeja.tsx`) y la caja. El marco se dibuja por
fuera (`.compo::before`, `--marco`), así que la caja no se mueve ni un píxel cuando algo aparece: todo crece para arriba. Nada de lo que corre va en otra tarjeta suelta.
- **Cada cosa se cuenta una vez (`techo-logica.ts`, `armarTecho`):** una tarea de fondo o un paso que sólo espera a un worker (`pa --esperar … --id X`, `--esperar-todos`) ES ese worker.
La línea cerrada dice lo más importante (el paso, si no los workers, si no lo de fondo) y «+N»; sin nada corriendo no hay línea. Lo cubre `tests/techo-logica.test.ts`.
- **Parar una tarea de fondo sola (`lider:frenarTarea`):** manda `control_request` `stop_task` al `claude` del líder; la fila se va sola cuando llega su `<task-notification>`. Sólo líderes de
Claude de la app con el proceso vivo.
- **Capturas:** `HILOS_VARIANTE=nada|una|tres|tres-abierto|espera|fondo scripts/captura.sh lider-techo`.
- **La escena del logo que trabaja (`LogoTrabaja.tsx`, `logo-trabaja-logica.ts`, `escena-trabaja.css`):** va arriba del techo, nunca en la conversación. Mide lo mismo en todos los
estados (`TALLE`: 147 px en la PC y 96 en el celular con la letra de fábrica; topes, 170 y 112), así el chat no sube y baja con cada paso; el alto cambia sólo al empezar, al terminar,
al plegarla tocando el título (se recuerda por dispositivo, `trama.escena-plegada`) y con «Ver más» (14 renglones, 8 en el celular, hasta «Ver menos»). Con el teclado del celular abierto
es un renglón. Con la escena, `Techo` recibe `escena` y su línea no repite el paso propio (abierto, la parte «Ahora» sigue, y su lista
  cede el alto de la escena para no empujar la caja). La luz de la palabra es una animación web (`lt-luz`): como CSS infinita recalculaba estilo
  por cada letra. Sin foco de la ventana no hay recorridos: cada cambio aparece terminado. Con el panel de conectores abierto la escena queda en su renglón (`recogida`) y el panel mide lo que queda, con scroll propio. En «Falta N», la frase fija va entera y sólo se recorta el nombre del trabajo. Capturas: `lider-trabaja` (variantes en `src/modo.ts`; con `junto`, workers, fondo y cola). La prueba: `scripts/prueba-escena-trabaja.mjs`.
- **Después del turno** (`armarTrabajando`, `src/hilo/trabajando.ts`): «Listo, ya está todo» (sólo con `terminoTodo`, `electron/espera.ts`, y si el
  turno usó herramientas o workers) queda fijo hasta que se escriba o el chat vuelva a trabajar, también al reabrir Trama; si algo sigue,
  «Falta N, sigo solo»; si preguntó en texto, «Necesita tu respuesta», con botones sólo si la pregunta trae opciones reales. Con la
  tarjeta de pregunta o de permiso a la vista, no sale. Los chats de Remote Control (sólo lectura) y el chat privado no tienen escena.
  De punta a punta: `scripts/prueba-trabaja-conectado.mjs` (con `FOTOS=<carpeta>`: la guardia cambia el HOME).
- **La escena dice en palabras qué hace** (`Dicho`, `dichoDe` en `src/hilo/actividad-logica.ts`): nunca un comando crudo como título; el comando va abajo, en chico. «Pensando» cuenta lo último que hizo, no repite su salida.
- **Reacciones del logo (`reacciones-logica.ts`, `tests/reacciones.test.ts`):** cada una sale de un dato y sin el dato no hay nada. «Falló un paso» / «una prueba» (sólo si todo lo que corre el comando son pruebas y nada tapa su resultado) queda dicho hasta que lo mismo salga bien («Ahora sí»); «va rápido» es el último mensaje entero (`tokens` llega al empezar y al terminar cada uno); «Esperando» a los 30 s sin novedades y «Trabado» a los 2 min (nunca esperando workers); escribir o dictar dice por dónde entra el mensaje según la cola. Van en el título o en un renglón que sale del alto de la escena (el panel y la caja no se mueven), se mueven una vez y en ≤ 1 s. La voz late en escalones: con transición eran 46 recálculos por segundo.
- **Gestos del logo (`escena-trabaja.css`):** uno por acción, en escalones de 0,08 s. Los rayos arrancan juntos y la onda va en los valores (`ondaDeRayo`), nunca en un `animation-delay` por rayo: así eran 57 recálculos de estilo por segundo, y ahora entre 10 y 17 (techo 20, `scripts/prueba-reposo.mjs`).
- **El equipo sale del logo (`equipo-logica.ts`, `tests/equipo-sale.test.ts`):** «delegando» con ayudantes, o el líder sin turno con 2 o más trabajando, muestra a cada uno con su logo, su nombre y lo que hace (sin pasos, su modelo). Cada uno vuela una sola vez (no el que ya estaba al abrir el chat); el que termina vuelve y deja la primera oración de su `resultado` («Volvió» sin él); el que falla se queda con palabra e ícono. `worker:vivo` se pide sólo para los que están a la vista y vivos; los demás van en «y N más». El alto no cambia, y al pasar de 2 a 1 se espera la vuelta antes de mostrar su código. Prueba: `prueba-escena-trabaja.mjs` con `COMBO=equipo`.
- **«Falta N» en vivo (`electron/worker-vivo.ts`, canal `worker:vivo`, `src/hilo/useWorkerVivo.ts`):** con un solo worker trabajando, debajo del título va lo que hace (o la salida de la tarea de fondo) con las piezas de la escena, con el mismo alto; el chat de un worker sin pasos a la vista muestra la misma (`EscenaWorker.tsx`; con pasos es «el escenario», abajo). Lee sólo el final de su transcript o stream, sólo cuando se lo piden (escena desplegada y a la vista), y tapa como el líder. Cada cosa dura 4 s como mínimo (`worker-vivo-logica.ts`). Prueba: `prueba-escena-trabaja.mjs` con `COMBO=vivo`.

## De mano en mano

- **`app/src/hilo/manos.ts` (lo puro en `manos-logica.ts`, `tests/manos.test.ts`):** copias de adorno que viajan por encima de la ventana: lo mandado entra al logo (`anunciarEnvio` en `Lider.tsx`, sólo si el mensaje entra en la conversación; en cola no vuela), la imagen que mira llega desde su miniatura o desde la mano del logo, y el archivo escrito va al hilo de pasos. Nunca demoran ni mueven lo de verdad, duran menos de un segundo y no hay viaje sin foco o con «reducir movimiento».
- **La repetición del turno (`Repeticion.tsx`, `repeticion-logica.ts`, `repeticion-estilos.css`, `tests/repeticion-logica.test.ts`):** «Ver cómo lo hizo» está en la despedida («Listo») y debajo del hilo de pasos junto (en un turno viejo, con su lista abierta); nunca arranca sola y sin pasos no está. A lo sumo 8 momentos y menos de 12 s; se abre en una capa encima del chat. Sólo cuenta pasos que volvieron y no fallaron (un comando fallido sí corrió y se dice); «N pruebas bien» sólo si el número está en la salida (recortada, con cargo o varios corredores, no); «antes y ahora» sólo con dos `Read` de imágenes del mismo nombre y datos distintos. Las imágenes llegan después que el texto: el hilo y el turno se repintan al cargarse. Se dibuja como el boceto: abajo el logo del modelo que hizo el turno (`LogoVivo` y `CaraDelLogo`, de `LogoTrabaja.tsx`) con el gesto de cada momento y la tilde al final; los papeles salen de él (`data-vuela`) y al cambiar de momento vuelve entera al logo una copia del cuadro (`.rep-vuela`); el gesto del logo va en el compositor (`gm-*`) para no pasar el techo de `prueba-reposo`, por eso `.rep-escena` no recorta. Lo corto de cada cuadro (vuelos, tildes, número, cara, copia que vuelve) va en **una sola tanda** (`correr`), con la espera y el final quieto adentro de los keyframes: un `delay` suelto, una animación CSS o un número que se redibuja termina en otro cuadro, y cada uno es un recálculo (eran 21 por segundo; así, 15, con 10 del fondo). `+N −M` sólo con `Edit`/`MultiEdit` llegados enteros (`lineasCambiadas`); la imagen de «cómo quedó», sólo la mirada después del último cambio. Con hasta 4 momentos la barra lleva nombres; la tarjeta no cambia de alto durante la repetición (`data-bajo` si nada pide lugar). Prueba: `scripts/prueba-repeticion.mjs` (`FOTOS=` deja capturas y GIF).

## La pantalla de un ayudante: el escenario

- **`app/src/hilo/worker-escenario/`** (lo puro en `escenario-logica.ts`, `tests/worker-escenario.test.ts`): `Escenario.tsx` arma pedido, escena (logo en caja fija, lo que tiene entre manos, frase y botones), línea de tiempo (`LineaDeTiempo.tsx`) y lo que dejó; los visores de un paso y los botones los pone `Worker.tsx` (`VistaWorker`). Los subagentes (`Subagente.tsx`) siguen con la tira y el hilo de pasos.
- **Momentos:** trabajando, trabado, terminó (la entrega), falla o frenado, pide decisión (la pregunta ocupa el lugar del objeto), en cola y sin conexión con la otra PC (sin botones). Sin un dato, esa parte no se muestra.
- **Una frase, una vez:** si el encabezado de la tarjeta dice lo mismo que el título (un comando), no sale.
- **Quieto:** el logo sólo se mueve trabajando y a la vista; lo que ya estaba al abrir no se anima; la línea sólo se corre sola si está en la punta.
- **Fondo del celular:** pedido, escena, línea y lo que dejó llevan pieza sólida (`src/fondo-celular.css`; `prueba-fondo.mjs solidez` y `contraste`).
- **Nombres:** las clases son `esc-*`; `.esc` a secas es la baldosa de `index.css`, no se usa acá. Prueba de punta a punta: `scripts/prueba-worker-escenario.mjs`.
