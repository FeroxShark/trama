# Reglas: barra

Salieron de `AGENTS.md` (sección «Cómo se trabaja» y «Mapa rápido»): van enteras, sin resumir.

## Barra lateral

- **Barra lateral:** Antes de rediseñar la barra, leer app/src/barra/CONVENCIONES.md y conservar cada señal o justificar el cambio en el RESULTADO. Lo controla `tests/barra-convenciones.test.ts`.
- **Columna única (`Acople.tsx`, `Riel.tsx`).** Con lugar para Chats solo y desplegado a la izquierda, el riel lo enmarca en una columna de 416 px de fábrica. Arriba van la cabecera y el resumen en tres segmentos (`Te necesita`, `Corriendo`, `Para integrar`). Cada segmento con cuenta positiva filtra los hilos. Abajo van Uso y los accesos a paneles. `Ctrl+B` y el botón de la esquina achican toda la columna a monogramas y permiten volver a abrirla.
- **Panel Chats.** Su opción `Plegar Chats` está en `⋯` de la cabecera del marco. Pone Chats en una tira con una flecha para desplegarlo. El agarre y `⋯` se muestran al pasar el mouse o con foco de teclado. Con puntero táctil quedan visibles.
- **Proyectos en Chats (`Barra.tsx`, `riel-lista-logica.ts`).** La cabecera lleva nombre, logo o monograma y estado con palabra e ícono. Por defecto los proyectos quietos quedan plegados. El nombre alterna su plegado manual y lo recuerda. Elegir un proyecto en la bandeja de logos (`BandejaProyectos.tsx`) deja en la lista sólo ese proyecto y lo abre; «Todos» quita el filtro. Con «Todos» y sin buscar, debajo de «Calientes» va la isla plana «Anteriores» (`ListaPlana.tsx`, `lista-plana-logica.ts`): sin cabeceras de proyecto (salvo con el orden «Por proyecto», que la agrupa adentro), y los proyectos se reordenan arrastrando su ficha en la bandeja (`arrastre-bandeja.ts`, el mismo `Orden.carpetas` que guardaba el arrastre de cabeceras) y un chat (isla de «Calientes», renglón de «Anteriores» o fila de un proyecto elegido) se mueve soltándolo sobre la ficha de otro proyecto (anillo y globo `Mover a …`; corre `moverA`, como el menú «Mover»); reordenar chats dentro de un proyecto sigue siendo con un proyecto elegido (`arrastre.ts`). El menú de proyecto sale con clic derecho en su ficha de la bandeja. Con la columna de 380 px o más, el pie lleva la palabra de cada botón debajo del ícono (`.pie-etq`); más angosta, sólo íconos.
- **Transición de chats (`deslizar-chats.tsx`, `deslizar-chats-logica.ts`).** Cuando un chat cambia de bloque («Anteriores» ↔ «Calientes») o de puesto, desliza con FLIP por `transform`/`opacity` (`movimiento.ts`) pasando por encima de los vecinos, conservando el foco y sin bloquear clics; no anima sin cambio de firma ni en primera carga, búsqueda, filtro, cambio de orden, pliegues, arrastre o capturas (con `prefers-reduced-motion`: sólo un fundido corto). Lo cubre `tests/deslizar-chats.test.ts` y `scripts/prueba-orden.mjs`.
- **Pasos de un turno (`Turno.tsx`).** El trabajo del líder queda plegado en un renglón por turno. En curso muestra la actividad actual. Al terminar muestra el resumen del trabajo. Tocá el renglón para ver los pasos.

## Carpeta de un líder en la barra

- **Carpeta de un líder en la barra (`armarArbol`):** `mover` (a mano) > Shark > `fijadas` > primer worker > `inferido` > general. Lo que se decide solo se fija con el líder (`nombres.json.fijadas`, vía `Arbol.decididas`) y no se recalcula; lo elegido a mano no se pierde (`nombres.json.bak`). No hagas depender la carpeta de algo que cambia por sondeo. Detalle en `docs/estado/carpeta-estable.md`; lo controla `tests/carpeta-estable.test.ts`.

## Uso

- **Uso (`CuposRiel.tsx`, `riel-lista-logica.ts`).** En la columna abierta, Uso muestra todos los motores conectados (`columnasUso`) en una tabla con una fila por motor. Las columnas `5 h` y `semana` se rotulan una vez y muestran la barra fina, la marca del ritmo parejo y el porcentaje usado. Si falta medir una ventana, se ve `–`. Los motores sin tope lo dicen al lado del nombre. El aviso o el agotamiento llevan un triángulo en el renglón y color en la ventana afectada. En la columna achicada, cada motor muestra su peor ventana y arriba aparece la peor de todas si ya avisa. Tocá Uso para abrir el detalle. La cuenta de Claude es la del contexto (`elegirContextoCupo`), en orden de preferencia por líder seleccionado, worker seleccionado o el último que arrancó. Lo prueban `tests/riel-lista.test.ts` y `tests/riel.test.ts`.
- **Logos:** los de motor usan `.logo-motor` (sólo la caja; heredan el color del texto) y el de la carpeta de un proyecto, `.logo-carpeta` (pinta del color del fondo, sobre su tono). No hay una clase `.logo` a secas.

## La lista del celular (2026-12-22)

- **Qué es:** sólo con `useAngosto`, `Barra.tsx` dibuja `ListaCelular.tsx` en vez del riel y la lista. El grupo, el orden y el texto de cada chat y de la píldora salen de `pildora-celular-logica.ts` (pura, `tests/pildora-celular.test.ts`). «Te espera» cuenta sólo preguntas, planes y permisos sin contestar: no da lo mismo que el filtro `Te necesita`, que suma los que terminaron.
- **Nada se mueve bajo el dedo:** con el dedo en la lista cada chat queda en su lugar (`conservarLugares`) y un toque que cae recién movida la lista no abre nada.
- **Las hojas (`HojaLista.tsx`):** el «⋯» (`HojaMas.tsx`) y la píldora sin conexión. Están siempre montadas, porque los avisos deciden solos si se dibujan: nada de adentro puede poner `visibility: visible`. El Atrás las cierra con su entrada propia (`useAtrasHoja`, `src/angosto.ts`).
- **Se mira con** `CELU=412x915 HILOS_VARIANTE=tres|nada|sin-conexion|vacia|muchos|largos|mas-lista|pildora|workers scripts/captura.sh lista-celular`.
