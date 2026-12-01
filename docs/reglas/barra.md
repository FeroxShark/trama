# Reglas: barra

Salieron de `AGENTS.md` (sección «Cómo se trabaja» y «Mapa rápido»): van enteras, sin resumir.

## Barra lateral

- **Barra lateral:** Antes de rediseñar la barra, leer app/src/barra/CONVENCIONES.md y conservar cada señal o justificar el cambio en el RESULTADO. Lo controla `tests/barra-convenciones.test.ts`.

## Carpeta de un líder en la barra

- **Carpeta de un líder en la barra (`armarArbol`):** `mover` (a mano) > Shark > `fijadas` > primer worker > `inferido` > general. Lo que se decide solo se fija con el líder (`nombres.json.fijadas`, vía `Arbol.decididas`) y no se recalcula; lo elegido a mano no se pierde (`nombres.json.bak`). No hagas depender la carpeta de algo que cambia por sondeo. Detalle en `docs/estado/carpeta-estable.md`; lo controla `tests/carpeta-estable.test.ts`.

## Anillos del riel

- **Cupo en contexto (`CuposRiel.tsx`, `cupos-riel-logica.ts`):** en automático (`pref === "auto"`), los anillos del riel muestran las ventanas reales del proveedor en contexto, empezando por `5 h` y `sem` (hasta `AROS_MAX` = 3, respetando el máximo de Ajustes). Regla de elección (`elegirContextoCupo`):
  1. **Líder seleccionado** → proveedor del modelo de ese líder (Opus/Sonnet/Haiku/Fable → Claude; Gemini y los «· por Google» → Google; GPT/Codex → ChatGPT; OpenCode → OpenCode).
  2. **Worker seleccionado** → proveedor del modelo de ese worker.
  3. **Nada seleccionado** (Home, lista) → proveedor del último turno (`actividad` del líder) o worker que arrancó (`inicio`), con Claude como respaldo.
- **Rótulo y límites:** un ícono y rótulo chico (`.an-prov`) indica el proveedor arriba de los anillos. Claude muestra `5 h`, semanal y, si existe, el límite semanal por modelo (`por_modelo`). Un proveedor sin límites medidos (OpenCode gratis) muestra «Free» sin anillos (`sinLimites`). Si la persona fijó límites a mano en Ajustes > Plan y cupos (`localStorage` `trama:cupos:aros`), se siguen respetando ésos. Lo prueba `tests/riel.test.ts`.
