# Auditoría de reparto y cupos

Fecha: 2026-11-21. Resultado: **15 bugs: 5 de severidad alta, 9 media y 1 baja**, todos con confianza alta. No se modificó código de la aplicación.

Se siguieron las llamadas desde `cli/pa/politica.ts`, `cli/pa/cupo.ts`, `cli/pa/orquesta.ts`, `nucleo.ts` y `statusline.ts`. Se leyeron `AGENTS.md` y las reglas de procesos, reparto, internet de workers y tests. No se tomaron como bugs las diferencias intencionales con el motor congelado, las reservas configuradas ni que rendimiento y equilibrado coincidan con ritmo normal.

Las reproducciones A01–A15 se ejecutaron con un script temporal, fuera del repositorio, sobre los módulos TypeScript actuales. Se aislaron casa, configuración, mediciones y estado en `/tmp`; no hubo consultas de cuentas reales, pedidos a modelos, builds ni suite completa. El script llamó `main()` de `cli/reparto.ts` y las funciones públicas de los otros módulos. Para imports que terminan en `.js` se resolvió al `.ts` correspondiente, sin cambiar los archivos. También pasaron los 15 tests existentes de `cierre-cupo.test.ts`.

Base para repetir los ejemplos de reparto: fijar `REPARTO_AHORA=2026-11-21T12:00:00Z`, `TZ=UTC`, `TRAMA_MODELOS`, `TRAMA_CUENTAS`, `PA_STATE`, `HILOS_STATE`, `CODEX_HOME`, `REPARTO_STATE` y `REPARTO_MEDICION` a archivos/carpetas temporales. Usar `REPARTO_AA=0`, `REPARTO_AA_FOTO=0`, `REPARTO_AA_SUPLEMENTO=0`, `REPARTO_CARGA_FIJA={}`, `TRAMA_GO_SIN_RED=1`, `REPARTO_AVISAR=0` y apagar los proveedores que el caso no necesite. `REPARTO_CUPOS_FIJOS` recibe `{version:1, leido:"2026-11-21T12:00:00Z", suscripciones:[...]}`. Los comandos que sólo leen o eligen se pueden repetir con `node app/electron/cli/reparto.ts --tipo <tipo> --json`. Los nombres A01–A15 identifican la reproducción ejecutada, no tests nuevos del repositorio.

### REPARTO-CUPOS-1 · Revive un modelo excluido y sin cupo
- **Severidad:** alta · **Confianza:** alta
- **Dónde:** `app/electron/cli/reparto.ts` línea 3141 (`elegir`)
- **Qué pasa:** un modelo gratis apagado en Ajustes y con el grupo agotado puede salir elegido como si tuviera cupo. También se salta el piso duro del perfil agresivo cuando sólo quedan estas ofertas.
- **Por qué:** en las ofertas dsh/OpenCode, `else if (calidad < minimo)` marca `duro_calidad` antes de llegar a `else if (x)`, `else if (nd)`, `else if (mid.toLowerCase() in enfr)` y `else if (gid in agot)` (líneas 3063–3080). Si todos quedaron descartados de forma dura, `if (c.duro_calidad || c.duro_historial) { c.descartado_por = null; delete c.duro; }` los revive sin volver a verificar esas restricciones. Para un gratis agotado, `agotado_grupo` y `cupo_libre=0` tampoco impiden que entre a `vivos`. En `pa`, el veto final de `excluir` sólo se consulta cuando `l.modeloDeM` es verdadero (`cli/pa/politica.ts`, línea 719); la elección automática no queda protegida por ese veto.
- **Cómo reproducir:** A02: configuración `{version:1, excluir:["claude-*","opencode:*"]}`, `REPARTO_OPENCODE=1`, `REPARTO_OPENCODE_FIJO=["opencode/beam-free"]`, dsh y agy apagados. En `<REPARTO_STATE>/agotado.json`, guardar `{"opencode-free":{"hasta":"2026-11-22T12:00:00Z"}}`. Pedir `--tipo debug --json`. Devuelve `modelo="opencode:opencode/beam-free"` y `todo_lleno=false`, aunque está excluido, agotado y por debajo del mínimo.
- **Arreglo propuesto:** en las líneas 3063–3080 comprobar exclusiones, indisponibilidad y límites antes de decidir si se puede relajar calidad; al revivir, conservar todos los vetos independientes. En la línea 3143 no relajar `duro_calidad` para agresivo. Cubrir con un caso de único gratis de calidad baja excluido, otro agotado y otro con perfil agresivo.
- **Archivos que tocaría el arreglo:** `app/electron/cli/reparto.ts`, `app/tests/reparto-agresivo.test.ts`.

### REPARTO-CUPOS-2 · Pierde el cierre si falla la escritura
- **Severidad:** alta · **Confianza:** alta
- **Dónde:** `app/electron/cierre-cupo-disco.ts` línea 37 (`crearCierreCupo.revisar`)
- **Qué pasa:** tras un error al escribir la señal, el cierre queda sólo en memoria y sus avisos pueden perderse. Aunque el disco se recupere, una lectura igual no vuelve a escribir ni a notificar ese cierre.
- **Por qué:** `const p = vig.paso(...)` cambia el vigilante antes de `escribirSenalAtomica(...)`. Si la escritura tira, no se llega a `for (const e of p.nuevas) ...`; en la siguiente revisión, `p.cambio` es falso y `p.nuevas` está vacío. El llamador `revisarCierre` captura el error en `nucleo.ts`, líneas 701–715, pero no conserva la escritura ni los eventos pendientes. Los hooks y `pa` leen el archivo, no este mapa en memoria.
- **Cómo reproducir:** A04: crear un archivo común en la ruta que se va a usar como carpeta de estado; construir `crearCierreCupo(ruta, () => ({activo:true, umbral:5, retomar_solo:false}))`. Registrar un oyente y llamar `revisar({five_hour:{pct:96,resets_at:2000}},1000)` capturando el error. Reemplazar el archivo por una carpeta y repetir a 1001. Resultado comprobado: `archivo=false; avisos=0; memoria=1`.
- **Arreglo propuesto:** conservar un paso pendiente hasta confirmar su escritura y entregar sus eventos una sola vez; reintentarlo aunque la siguiente lectura no cambie. Cubrir tanto un fallo al escribir como uno al borrar la señal.
- **Archivos que tocaría el arreglo:** `app/electron/cierre-cupo-disco.ts`, `app/tests/cierre-cupo.test.ts`.

### REPARTO-CUPOS-3 · ChatGPT no llega al vigilante de cierre
- **Severidad:** alta · **Confianza:** alta
- **Dónde:** `app/electron/cli/reparto.ts` línea 1921 (`cuposOpenai`)
- **Qué pasa:** la cabecera puede mostrar ChatGPT al 99 %, pero ese dato no dispara su cierre ordenado. La cuenta de siempre tampoco coincide con las señales que esperan el nombre `chatgpt`.
- **Por qué:** `return { id: "openai", nombre: "ChatGPT", grupos }` no trae `proveedor` ni `cuenta`. `parsearCuposReparto` conserva ese id sin traducirlo (`cupos.ts`, líneas 158–169), y `statusline.ts`, líneas 252–255, entrega la suscripción así al uso. `lecturasDeUso` hace `const p = s.proveedor ?? s.id; if (!esSuscripcion(p)) continue` (`cierre-cupo.ts`, líneas 72–73); sólo admite `claude`, `google` y `chatgpt`. Además, los candidatos toman `cuentaDe(s)="openai"` y no coinciden con `cuenta="chatgpt"` al consultar `cierreDe`.
- **Cómo reproducir:** A05: pasar a `parsearCuposReparto` una suscripción `{id:"openai", grupos:[{id:"codex", ventanas:[{id:"5h",usado:0.99,vuelve:"2026-11-21T15:00:00Z"}]}]}` y pasar sus `suscripciones` a `lecturasDeUso`. Resultado: `suscripciones=1; lecturas=0`.
- **Arreglo propuesto:** conservar `id:"openai"` si lo necesitan los consumidores existentes, pero agregar `proveedor:"chatgpt", cuenta:"chatgpt"` en la línea 1921. Verificar el recorrido real reparto → parser → vigilante, y que una señal de ChatGPT descarte sus candidatos.
- **Archivos que tocaría el arreglo:** `app/electron/cli/reparto.ts`, `app/tests/cupos.test.ts`, `app/tests/cierre-cupo-hook.test.ts`.

### REPARTO-CUPOS-4 · Ofrece Claude aunque no esté disponible
- **Severidad:** alta · **Confianza:** alta
- **Dónde:** `app/electron/cli/reparto.ts` línea 2753 (`armarCandidatos`)
- **Qué pasa:** sin proveedores disponibles, el reparto dice que puede correr un Claude. En una máquina con una sola suscripción de otro proveedor, también puede ofrecer ese Claude inexistente cuando la alternativa se queda sin cupo.
- **Por qué:** si no encuentra suscripción de Claude, inventa `claudes = [{ id: "claude" }]` (línea 2746). Sólo los borra con `if (ofertasDsh.length && !claudeInstalado()) claudes = []`: la comprobación depende de que haya alguna oferta dsh/OpenCode. Con ninguna oferta nunca comprueba ni siquiera `REPARTO_CLAUDE=0`; tampoco usa el estado de autenticación. `leerCupos` agrega Claude aun sin conexión. El prechequeo de Claude en `cli/pa/politica.ts`, líneas 546–554, mira la marca de límite, no instalación ni login.
- **Cómo reproducir:** A01: suscripciones fijas vacías, `REPARTO_CLAUDE=0`, `REPARTO_AGY=0`, `REPARTO_CODEX=0`, `REPARTO_DSH=0`, `REPARTO_OPENCODE=0`; pedir `--tipo codigo-acotado`. Resultado: `claude-haiku-5-5; todo_lleno=false`.
- **Arreglo propuesto:** quitar la condición `ofertasDsh.length` de la línea 2753 y filtrar Claude por disponibilidad de su cuenta antes de armar candidatos; no confundir falta de porcentajes con falta de conexión. Probar cero proveedores, sólo Google y sólo ChatGPT, con y sin cupo.
- **Archivos que tocaría el arreglo:** `app/electron/cli/reparto.ts`, `app/tests/reparto-dsh.test.ts`, `app/tests/cuentas.test.ts`.

### REPARTO-CUPOS-5 · El reparto fijo ignora modelos apagados
- **Severidad:** alta · **Confianza:** alta
- **Dónde:** `app/electron/cli/reparto.ts` línea 3117 (`elegir`)
- **Qué pasa:** un modelo asignado a un tipo sigue siendo la elección fija después de apagarlo en Ajustes. El veto de la persona no se aplica a esa selección.
- **Por qué:** con `cfg.reparto === "fijo"`, se devuelve `cfg.workers[tipo]` antes de `armarCandidatos`, que aplica `excluir`. El camino de ejecución de `pa` con reparto fijo toma la misma asignación mediante `modelos.worker(l.tipo)` (`cli/pa/politica.ts`, líneas 472–479; `cli/pa/modelos.ts`, líneas 218–228). Más adelante el control de exclusión exige `l.modeloDeM` (línea 719): no cubre una asignación automática del archivo. El control independiente de esfuerzos de Claude sí existe; por eso esta reproducción deja `high` habilitado y prueba exclusivamente `excluir`.
- **Cómo reproducir:** A06: guardar `{version:1,reparto:"fijo",excluir:["sonnet"],workers:{debug:{modelo:"claude-sonnet-5-5",effort:"high"}}}`. Pedir `--tipo debug --json`: devuelve `claude-sonnet-5-5; effort=high`, sin advertencia de exclusión.
- **Arreglo propuesto:** antes del retorno fijo, verificar la asignación contra las exclusiones; aplicar también ese veto a las elecciones fijas de `pa`, con la excepción explícita de `--ok-dueno`. Probar asignar, apagar y lanzar sin `-m`.
- **Archivos que tocaría el arreglo:** `app/electron/cli/reparto.ts`, `app/electron/cli/pa/politica.ts`, `app/tests/pa-politica.test.ts`.

### REPARTO-CUPOS-6 · No deja guardar elecciones de ChatGPT
- **Severidad:** media · **Confianza:** alta
- **Dónde:** `app/electron/modelos-tipos.ts` línea 375 (`validarEleccion`)
- **Qué pasa:** una elección `codex:*` de líder o worker no se puede guardar en `modelos.json`. Si ya viene del archivo, guardar otro ajuste que reenvía esa configuración también falla.
- **Por qué:** la condición permite `esClaude(m) || esGemini(m) || esAgy(m) || esOllama(m) || esDsh(m) || esOpencode(m)`, pero no Codex. El lector `eleccionDe` sí conserva cualquier modelo de texto (líneas 298–300), y `claseDeModelo` reconoce `codex:` en `modelos-config.ts`, línea 202. `guardarModelos` llama a este validador antes de escribir; el IPC no traduce ni elimina ese modelo. `guardarPerfil` reenvía el resto de la configuración en `src/datos/perfil-reparto.ts`, línea 38.
- **Cómo reproducir:** A03: `validarConfig({...vacia(), lider:{modelo:"codex:gpt-6.2-sol-high"}})` tira `main.modelosModelo`; lo mismo sucede bajo `workers.debug`. Un id válido para el reparto no pasa el contrato de guardado.
- **Arreglo propuesto:** agregar un reconocedor y una validación de ids Codex a la línea 375, manteniendo el esfuerzo en el id. Cubrir lectura → guardado sin cambios y cambio de perfil con líder y worker Codex.
- **Archivos que tocaría el arreglo:** `app/electron/modelos-tipos.ts`, `app/tests/modelos-config.test.ts`, `app/tests/perfil-riel.test.ts`.

### REPARTO-CUPOS-7 · Los modelos descubiertos de agy saltean los esfuerzos permitidos
- **Severidad:** media · **Confianza:** alta
- **Dónde:** `app/electron/cli/reparto.ts` línea 2830 (`armarCandidatos.hacer`)
- **Qué pasa:** un modelo de agy que no está en la tabla incorporada puede ser elegido aunque la persona le haya dejado la lista de esfuerzos vacía.
- **Por qué:** los modelos descubiertos pasan a `hacer(..., [])` (línea 3013), lo que activa `fijoAgy`. Esa rama asigna `[ePerm, notaEffort] = [null, ...]` sin llamar a `effortPermitido`; el descarte posterior exige `!fijoAgy` (línea 2852). Las otras exclusiones sí se comprueban, pero no compensan que `efforts_permitidos` se ignore. El control final de esfuerzos de `pa` sólo se ejecuta para `l.motor === "claude"`, no para agy (`cli/pa/politica.ts`, línea 739).
- **Cómo reproducir:** A07: Google con cupo, `agy_modelos=[{id:"claude-sonnet-4-6-thinking",nombre:"Claude Sonnet 4.6 (Thinking)"}]`; excluir los otros candidatos y configurar `efforts_permitidos:{"agy:claude-sonnet-4-6-thinking":[]}`. Con `--tipo codigo-acotado` sale elegido `agy:claude-sonnet-4-6-thinking`.
- **Arreglo propuesto:** en la rama de la línea 2830 consultar `effortsDe` aunque el id no admita un esfuerzo separado; la lista vacía siempre debe descartarlo. Para ids con sufijo, verificar su esfuerzo real. Cubrir ambos formatos de catálogo.
- **Archivos que tocaría el arreglo:** `app/electron/cli/reparto.ts`, `app/tests/reparto-agy-modelos.test.ts`.

### REPARTO-CUPOS-8 · Una semana agotada se anuncia con el reinicio corto
- **Severidad:** media · **Confianza:** alta
- **Dónde:** `app/electron/cli/reparto.ts` línea 2235 (`agotar`)
- **Qué pasa:** al marcar un grupo de Google sin cupo semanal, se anuncia que vuelve al reiniciarse la ventana de 5 h. Mientras rige la marca, también se reemplaza por esa hora el reinicio semanal que se había leído correctamente.
- **Por qué:** `hasta = cand["5h"] || cand["7d"] || null` prefiere cualquier hora de 5 h, sin mirar cuál ventana está agotada. Luego `aplicarAgotados` hace `g.ventanas = vs.map((w) => ventana(w.id, 1.0, hasta))` (línea 2077), pisando todas sus fechas y porcentajes. `pa` llama a `--agotar` sin `--hasta` cuando el mensaje de error no informa el reinicio (`cli/pa/cupo.ts`, líneas 351–354). Una lectura posterior correcta puede seguir descartando la semana, pero no arregla la fecha mientras la marca la sobrescribe.
- **Cómo reproducir:** A08: grupo `gemini` con 5 h usado 0.1 y reinicio en 3 h, semana usada 1 y reinicio en 96 h. Ejecutar `--agotar gemini-4-neon-high` sin `--hasta`. La marca vence en 3 h; `--cupos` también presenta la semana con esa hora.
- **Arreglo propuesto:** en la línea 2235 determinar las ventanas que bloquean y usar la más tardía de sus fechas; conservar las ventanas originales al aplicar una marca y separar la hora del bloqueo de los reinicios medidos. Probar semana llena con ventana corta libre y ambas llenas.
- **Archivos que tocaría el arreglo:** `app/electron/cli/reparto.ts`, `app/tests/reparto-agotar-claude.test.ts`, `app/tests/cupos.test.ts`.

### REPARTO-CUPOS-9 · Conserva como llena una ventana de Google que ya terminó
- **Severidad:** media · **Confianza:** alta
- **Dónde:** `app/electron/cli/reparto.ts` línea 1488 (`cuposGoogle`)
- **Qué pasa:** después del reinicio de Google, el reparto sigue descartando el modelo por el porcentaje anterior hasta que vence la caché. La lectura de fondo puede mantenerlo así hasta diez minutos.
- **Por qué:** `cacheQuota` decide frescura sólo por `leido` y TTL (líneas 1355–1357). `cuposGoogle` copia `remaining_fraction` y `reset_time` sin comprobar si el reinicio ya pasó; su parámetro `now` sólo se pasa a `quotaAgy`, que lo llama `_now` y no lo usa. Ni `ventanaLlena` ni el tope de código vencen ese porcentaje. En cambio, los lectores de Claude y Codex sí descartan ventanas vencidas. `entornoCupos` admite 600 s para el fondo (`cupos.ts`, líneas 208–212).
- **Cómo reproducir:** A09: sin `REPARTO_CUPOS_FIJOS`, dejar una `quota.json` recién leída con Gemini, 5 h `remaining_fraction=0`, `reset_time=2026-11-21T11:59:24Z`, semana con 80 % libre y reinicio futuro. Fijar `REPARTO_AGY_MODELOS_FIJO=gemini-4-neon-high` y un `HILOS_AGY` ejecutable de prueba, para que todo salga de caché. A las 12:00, `--tipo debug` sigue dando `todo_lleno=true` y descarta Neon por poco cupo de 5 h.
- **Arreglo propuesto:** invalidar la caché al cruzar un reinicio conocido y no usar como actual el porcentaje de un bucket vencido. Si no se puede refrescar, informarlo como sin dato. Probar avanzar el reloj a ambos lados del reinicio con la misma caché.
- **Archivos que tocaría el arreglo:** `app/electron/cli/reparto.ts`, `app/tests/reparto-lecturas-paralelo.test.ts`, `app/tests/cupos.test.ts`.

### REPARTO-CUPOS-10 · Codex elige el dato por archivo y no por fecha del evento
- **Severidad:** media · **Confianza:** alta
- **Dónde:** `app/electron/cli/reparto.ts` línea 1904 (`rateLimitsCodex`)
- **Qué pasa:** el porcentaje de ChatGPT puede bajar a una lectura vieja aunque otro transcript tenga una medición más nueva y mucho más alta. También puede reaparecer un porcentaje alto anterior.
- **Por qué:** primero ordena transcripts por `mtime` (líneas 1857–1858), luego devuelve el primer `out` no vacío. `timestamp` se calcula en la línea 1881, pero no se usa para comparar eventos entre archivos. Una escritura posterior sin `rate_limits` cambia el `mtime` del transcript y lo hace ganar con su medición anterior. No hay otro lector que corrija este dato antes de `cuposOpenai`.
- **Cómo reproducir:** A10: en `CODEX_HOME/sessions/2026/11/21/`, crear dos `rollout-*.jsonl`. El primero tiene `timestamp=2026-11-21T10:00:00Z`, primary usado 10 %, reinicio 15:00; el segundo, timestamp 11:00, usado 90 % y el mismo reinicio. Agregar `{}` al primero y darle el `mtime` más nuevo. Con binario de prueba y `auth.json` ficticio, `--cupos` devuelve 10 %, no 90 %. No se ejecutó Codex.
- **Arreglo propuesto:** juntar las mediciones válidas de los archivos examinados y elegir la más reciente por timestamp para cada ventana; usar `mtime` sólo como respaldo cuando no haya timestamp. Probar el transcript viejo que recibe una escritura sin medición.
- **Archivos que tocaría el arreglo:** `app/electron/cli/reparto.ts`, `app/tests/cupos-codex.test.ts`.

### REPARTO-CUPOS-11 · Olvida las ausencias al calcular la semana en curso
- **Severidad:** media · **Confianza:** alta
- **Dónde:** `app/electron/cli/reparto.ts` línea 2393 (`planLeer`)
- **Qué pasa:** al llegar la medianoche se olvida un día que se había marcado como no trabajado, aunque todavía pertenezca a la ventana semanal actual. El reparto cambia de ritmo como si ese día se hubiera trabajado.
- **Por qué:** sólo conserva ausencias con `x >= hoy`, pero `ritmoVentana` integra desde `fin - 168 h` hasta ahora y hasta el fin (líneas 2467–2473). Por eso necesita también los días ausentes pasados dentro de esa ventana. `planDe` usa directamente la lista ya recortada; no existe otro historial de esas ausencias para la cuenta.
- **Cómo reproducir:** A11: ahora 21/11 a las 12:00 UTC, semana que termina el 25/11 a las 12:00, y `plan.json` con `ausente:["2026-11-20"]`. El inicio de la semana es 18/11 a las 12:00: pasaron 72 h de calendario, 48 h activas. El total activo es 144 h, así que lo esperado es `48/144=0.3333`. `--tipo debug --json` devuelve `ritmo[0].esperado=0.4286`, que es `72/168`.
- **Arreglo propuesto:** en la línea 2393 conservar por lo menos las ausencias de los últimos siete días, además de las futuras; eliminarlas sólo cuando ya no puedan pertenecer a una ventana vigente. Probar el mismo plan antes y después de medianoche y su avance durante la semana.
- **Archivos que tocaría el arreglo:** `app/electron/cli/reparto.ts`, `app/tests/reparto-plan.test.ts`.

### REPARTO-CUPOS-12 · Dos guardados usan el mismo temporal
- **Severidad:** media · **Confianza:** alta
- **Dónde:** `app/electron/modelos-config.ts` línea 153 (`guardarModelos`)
- **Qué pasa:** dos cambios simultáneos de modelos pueden hacer fallar un guardado con `ENOENT`; el contenido de uno puede reemplazar al otro. No hay una cola compartida entre el riel y las distintas ventanas de Ajustes.
- **Por qué:** cada llamada lee el archivo antes de escribir y usa `const tmp = `${real}.trama-${process.pid}.tmp``. Las llamadas del mismo main comparten pid y temporal, y pueden ejecutar ambos `writeFile` antes de los `rename`; el primer rename consume el archivo que el otro esperaba renombrar. `nucleo.ts`, líneas 1302–1304, llama a `guardarModelos(config)` sin serializar. El bloqueo `ocupado` de `PerfilRiel` sólo protege esa instancia del componente.
- **Cómo reproducir:** A12: en un archivo temporal válido, ejecutar `Promise.allSettled([guardarModelos({...vacia(),perfil:"ahorro"},undefined,ruta), guardarModelos({...vacia(),perfil:"agresivo"},undefined,ruta)])`. Se comprobó un resultado cumplido y otro rechazado con `ENOENT`; el orden puede variar.
- **Arreglo propuesto:** serializar todo leer → unir → escribir por ruta real y generar temporales únicos, limpiándolos al fallar. Definir el orden de aplicación de cambios independientes para no pisarlos con un borrador anterior. Probar guardados concurrentes del perfil y de otra preferencia.
- **Archivos que tocaría el arreglo:** `app/electron/modelos-config.ts`, `app/tests/modelos-config.test.ts`.

### REPARTO-CUPOS-13 · Cuentas rechaza un listado de agy que el reparto acepta
- **Severidad:** media · **Confianza:** alta
- **Dónde:** `app/electron/cuentas.ts` línea 44 (`esModelo`, usado por `sondearAgy`)
- **Qué pasa:** Ajustes puede mostrar Google sin conectar aunque `agy models` haya devuelto modelos válidos. El reparto y la tarjeta de cuenta discrepan usando la misma salida.
- **Por qué:** `esModelo` exige un id con guiones seguido de espacios y otro texto. `agyParsearModelos` admite también sólo el id y nombres como `Claude Sonnet 4.6 (Thinking)` (`cli/reparto.ts`, líneas 1415–1418). Con esas salidas, `sondearAgy` encuentra cero modelos y devuelve `sin(true)` aunque el comando haya salido con 0; la validación posterior de cuentas conserva ese `logueado:false`.
- **Cómo reproducir:** A13: inyectar en `sondearAgy` una función `correr` que devuelve `{code:0,stdout:"Claude Sonnet 4.6 (Thinking)\n",stderr:"",noExiste:false,tiempo:false}`. Comparar con `agyParsearModelos` sobre el mismo texto: `catálogo=1; conectado=false`. También falla con un id válido sin descripción.
- **Arreglo propuesto:** compartir un parser puro para ambos caminos, con los tres formatos admitidos, sin importar todo el reparto desde Cuentas. Probar id solo, id con tabulación, nombre legible y mensajes sin modelos.
- **Archivos que tocaría el arreglo:** `app/electron/cuentas.ts`, `app/electron/cli/reparto.ts`, un módulo puro común, `app/tests/cuentas.test.ts`.

### REPARTO-CUPOS-14 · Descarta el único porcentaje conocido de Claude
- **Severidad:** media · **Confianza:** alta
- **Dónde:** `app/electron/cupos.ts` línea 146 (`parsearCuposReparto`)
- **Qué pasa:** cuando sólo se conoce una ventana de Claude, se pierde también ese dato válido. Sin otra fuente de uso, la cabecera y el vigilante no ven ni siquiera una semana al 99 %.
- **Por qué:** para `id === "claude"`, exige `c5?.pct != null && c7?.pct != null` y después hace `continue` aunque no se haya guardado nada. Si no hay otras suscripciones devuelve `null`. El productor `cuposClaude` puede emitir una ventana válida y otra `null`, por ejemplo al vencer el reinicio de 5 h mientras la semana sigue vigente (líneas 1202 y 1268–1270 de `cli/reparto.ts`). `statusline.ts`, líneas 227–240, sólo construye su fuente `lecturaCupos` si existe `cupos.claude`: no recupera esta ventana descartada. Otras fuentes pueden ocultar el fallo, pero no están garantizadas.
- **Cómo reproducir:** A14: parsear `{version:1,suscripciones:[{id:"claude",ventanas:[{id:"5h",usado:null,vuelve:null},{id:"7d",usado:0.99,vuelve:"2026-11-24T12:00:00Z"}]}]}`. Resultado comprobado: `null`, en vez de conservar el porcentaje semanal.
- **Arreglo propuesto:** permitir porcentajes ausentes por ventana en `CuposLeidos.claude` y construir cada ventana de `lecturaCupos` por separado. Mantener los valores desconocidos como `null`, sin inventar 0 %. Cubrir ambos casos de una sola ventana conocida.
- **Archivos que tocaría el arreglo:** `app/electron/cupos.ts`, `app/electron/statusline.ts`, `app/tests/cupos.test.ts`.

### REPARTO-CUPOS-15 · La cabecera vence los grupos con el día UTC
- **Severidad:** baja · **Confianza:** alta
- **Dónde:** `app/electron/cupos.ts` línea 103 (`vencido`)
- **Qué pasa:** en Argentina, un grupo válido hasta el día indicado desaparece de los cupos a las 21:00 de ese día. En zonas al este de UTC puede durar más de lo que corresponde en la vista.
- **Por qué:** compara `hasta` con `new Date(ahoraMs).toISOString().slice(0, 10)`, es decir, el día UTC. La selección real usa `hastaFin` con `new Date(año,mes,día+1,0,0,0,0)`, medianoche local (`cli/reparto.ts`, línea 2352). Así la cabecera y el reparto discrepan; el parser elimina el grupo antes de que `statusline` o el vigilante puedan verlo.
- **Cómo reproducir:** A15: con `TZ=America/Argentina/Cordoba`, grupo con `hasta:"2026-11-21"`, porcentaje conocido y ahora `2026-11-22T01:00:00Z` (21/11, 22:00 local). `parsearCuposReparto` devuelve `null` si ése era el único grupo, aunque para `hastaFin` todavía esté vigente.
- **Arreglo propuesto:** en la línea 103 comparar con la fecha local, usando el mismo criterio que `hastaFin`. Probar la hora anterior a medianoche local en UTC−3 y UTC+9.
- **Archivos que tocaría el arreglo:** `app/electron/cupos.ts`, `app/tests/cupos.test.ts`.

## Zonas que no llegué a mirar

- No se ejecutó Windows ni se probaron llaveros, credenciales o sesiones reales. Se revisó el uso de resolvedores y `windowsHide` en los caminos leídos; las pruebas funcionales fueron de módulos compartidos en Linux.
- No se recorrieron todas las curvas e índices de Artificial Analysis, los cruces de precios e historial de `reparto-costo.ts`, ni todas las ramas de OpenCode Go, NVIDIA y DeepSeek.
- No se comprobó visualmente la interfaz ni se auditó la totalidad de las traducciones; se siguieron únicamente los consumidores necesarios para confirmar los bugs anteriores.
- No se auditó el Python congelado como implementación activa. Las propuestas de arreglo mencionan tests para agregar o ampliar; no se escribieron ni se corrieron esos tests propuestos.
