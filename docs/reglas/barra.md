# Reglas: barra

Salieron de `AGENTS.md` (sección «Cómo se trabaja» y «Mapa rápido»): van enteras, sin resumir.

## Barra lateral

- **Barra lateral:** Antes de rediseñar la barra, leer app/src/barra/CONVENCIONES.md y conservar cada señal o justificar el cambio en el RESULTADO. Lo controla `tests/barra-convenciones.test.ts`.

## Carpeta de un líder en la barra

- **Carpeta de un líder en la barra (`armarArbol`):** `mover` (a mano) > Shark > `fijadas` > primer worker > `inferido` > general. Lo que se decide solo se fija con el líder (`nombres.json.fijadas`, vía `Arbol.decididas`) y no se recalcula; lo elegido a mano no se pierde (`nombres.json.bak`). No hagas depender la carpeta de algo que cambia por sondeo. Detalle en `docs/estado/carpeta-estable.md`; lo controla `tests/carpeta-estable.test.ts`.

## Uso en el riel

- **Uso (`CuposRiel.tsx`, `riel-lista-logica.ts`):** el riel ancho muestra TODOS los motores conectados (`columnasUso`) en una tabla de una fila por motor a cualquier altura. Las columnas `5 h` y semana se rotulan una vez y muestran la barra fina, la marca del ritmo parejo y el porcentaje usado. Si falta medir una ventana, se ve `–`; los motores sin tope lo dicen al lado del nombre. El aviso o el agotamiento llevan un triángulo en el renglón y color en la ventana afectada. En el riel angosto, cada motor muestra su peor ventana y arriba aparece la peor de todas si ya avisa. Tocar el bloque abre el detalle. La cuenta de Claude que se ve es la del contexto (`elegirContextoCupo`: líder seleccionado, si no worker seleccionado, si no el último que arrancó). Lo prueban `tests/riel-lista.test.ts` y `tests/riel.test.ts`.
- **Logos:** los de motor usan `.logo-motor` (sólo la caja; heredan el color del texto) y el de la carpeta de un proyecto, `.logo-carpeta` (pinta del color del fondo, sobre su tono). No hay una clase `.logo` a secas.
