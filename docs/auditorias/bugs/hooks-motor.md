# Auditoría de bugs: hooks y motor

Fecha: 2026-11-21. Rama revisada: `pa/trama/20261121-172737-1860091`.

Se encontraron **16 bugs: 3 de severidad alta, 12 media y 1 baja**. No se modificó código del producto. Se siguieron los llamadores del motor TS, el registro de hooks, sus lectores de estado y el armado del payload de Windows.

Las reproducciones se hicieron con datos ficticios en carpetas temporales, sin lanzar modelos, Docker ni instalar dependencias. El sandbox devuelve `EPERM` al usar `spawnSync` de Node: para probar el adaptador de agy se inyectaron las respuestas de sus guardias hijas mediante `node --import` y `syncBuiltinESMExports`; el resto del adaptador corrió sin cambios. Python lanzó directamente los hooks independientes. Las comprobaciones de Windows fueron de funciones puras y recorrido del código; no se ejecutó Windows.

### HOOKS-MOTOR-1 · Leer un enlace permite salir del worktree
- **Severidad:** alta · **Confianza:** alta
- **Dónde:** `motor/hooks/agy-pa.mjs` línea 446 (validación de argumentos de lectura).
- **Qué pasa:** un worker remoto puede leer un archivo ajeno al proyecto mediante un enlace simbólico que está dentro del worktree. El contenido queda disponible para enviarlo al proveedor aunque el hook prometa impedir esa lectura.
- **Por qué:** la lectura sólo hace `if (sospechosa(v) && tokenSale(v, cwd)) negar(...)`. `tokenSale` termina en `prohibida(lex(p))` (línea 349): normaliza el nombre, pero no resuelve enlaces. La resolución real con `realpathM(...)` existe en la línea 490 y se aplica únicamente a Write/Edit. `armarLlamada` entrega el worktree como `PA_AGY_RAIZ` y usa permisos automáticos (`app/electron/cli/pa/motores/llamada.ts`, líneas 122-134); el chequeo previo de privacidad revisa nombres de archivos secretos, no el destino de los enlaces (`privacidad.ts`, `secretoTrackeado`). No hay una segunda guarda de lectura que cierre este camino.
- **Cómo reproducir:** crear una carpeta temporal con `work/link.txt` enlazado a `fuera.txt`, un hermano de `work`. Ejecutar `agy-pa.mjs pre` con `PA_AGY_HB` definido, `PA_AGY_RAIZ=<work>` y entrada `{"toolCall":{"name":"read_file","args":{"Path":"<work>/link.txt"}}}`. Aislar la llamada a latido devolviendo estado 0. El adaptador sale con 0 y stdout vacío (permite), aunque `realpathSync` apunta fuera de `work`. Reproducción comprobada con contenido ficticio.
- **Arreglo propuesto:** resolver el destino real de cada argumento de lectura antes de compararlo con las carpetas permitidas, como se hace para escribir; usar también esa validación para Cwd y las rutas explícitas de comandos. Agregar una prueba con un enlace a un archivo externo y otra con un enlace interno permitido; en Windows cubrir junctions cuando correspondan.
- **Archivos que tocaría el arreglo:** `motor/hooks/agy-pa.mjs`, `app/tests/hooks-mjs.test.ts`.

### HOOKS-MOTOR-2 · Una guardia hija rota deja pasar la herramienta
- **Severidad:** alta · **Confianza:** alta
- **Dónde:** `motor/hooks/agy-pa.mjs` línea 164 (PreToolUse; también línea 529).
- **Qué pasa:** si destructive-guard o latido falta, falla o no puede arrancar, agy permite el comando. Se pierden las restricciones de borrado, git, builds o lectura sin mostrar un error a la persona.
- **Por qué:** `correrHook` devuelve solamente `{ status: r.status, stdout: ..., stderr: ... }` (líneas 99-102), descartando `r.error` y `signal`. Luego sólo rechaza `if (g.status === 2)` y `if (l.status === 2)`. Un módulo ausente devuelve 1; un fallo de lanzamiento devuelve null. Ambos llegan a `nada()` con salida 0. El `/hooks` del chequeo previo sólo comprueba que haya una acción PreToolUse habilitada (`chequeo.ts`, `pluginCargado`); no ejecuta ni valida los módulos hijos.
- **Cómo reproducir:** inyectar una respuesta `{status:1,stdout:"",stderr:"modulo ausente"}` para la guardia al correr `agy-pa.mjs pre`. Con `PA_AGY_HB` definido y `run_command` de `rm -rf carpeta`, sale con 0 y stdout vacío; la ejecución directa de destructive-guard para ese comando devuelve 2. Repetir con latido fallido y `cargo clean`: también permite. Ambas variantes se comprobaron sin ejecutar los comandos protegidos.
- **Arreglo propuesto:** conservar `error`/`signal` y denegar cualquier resultado que no sea una ejecución exitosa de la guardia, con un motivo que identifique el módulo. Agregar pruebas para código 1, `ENOENT`, señal y código 2 en ambas guardias; ninguna debe permitir la herramienta.
- **Archivos que tocaría el arreglo:** `motor/hooks/agy-pa.mjs`, `app/tests/hooks-mjs.test.ts`.

### HOOKS-MOTOR-3 · Los bloqueos copian valores privados a stderr
- **Severidad:** alta · **Confianza:** alta
- **Dónde:** `motor/hooks/destructive-guard.mjs` línea 223 (mensaje de bloqueo).
- **Qué pasa:** un comando que lleva una credencial o un dato privado como argumento o asignación se copia al error del hook. El bloqueo evita ejecutar el comando, pero conserva ese dato en la salida de error y se lo devuelve al modelo.
- **Por qué:** `corto = [...cmd].slice(0, 300).join("")` (línea 76) se agrega sin filtrar mediante `| cmd: ${corto}`. Lo repiten los mensajes de las líneas 166 y 208 y `docker-guard.mjs`, línea 889. En agy, `negar(sinFinales(g.stderr))` vuelve a publicar el texto como `reason`. Los llamadores guardan stderr de las corridas (`llamada.ts`, `stderr = <id>.err`), sin una redacción de este contenido en el hook. Truncar a 300 caracteres no elimina una clave ubicada al principio.
- **Cómo reproducir:** pasar a destructive-guard la entrada Bash con `TOKEN=VALOR_FICTICIO rm -rf carpeta`. Devuelve 2 y su stderr contiene literalmente `TOKEN=VALOR_FICTICIO`. Se comprobó sólo con un marcador inventado, sin leer ni imprimir secretos reales.
- **Arreglo propuesto:** sacar el comando crudo de los mensajes del hook y mostrar sólo la regla que bloqueó; si se necesita contexto, usar una descripción que no incluya argumentos ni asignaciones. Cubrir los tres mensajes del guard y el de Docker con una prueba que asegure que un marcador privado no aparece en stdout ni stderr.
- **Archivos que tocaría el arreglo:** `motor/hooks/destructive-guard.mjs`, `motor/hooks/docker-guard.mjs`, `app/tests/hooks-mjs.test.ts`, `app/tests/docker-guard.test.ts`.

### HOOKS-MOTOR-4 · Compose queda sin revisar en una instalación sin yaml
- **Severidad:** media · **Confianza:** alta
- **Dónde:** `motor/hooks/docker-guard.mjs` línea 688 (`revisarComposeArchivos`).
- **Qué pasa:** `docker compose up` puede arrancar un servicio con `privileged: true` o montajes del host sin que la guardia advierta nada. La instalación normal no garantiza el módulo necesario para revisar el archivo.
- **Por qué:** `await import("yaml")` se captura como `yaml = null` (líneas 22-29) y `if (!yaml) return` omite toda la revisión. `yaml` no está declarado en `app/package.json`; además, los hooks del motor están fuera de `app/node_modules`, por lo que una dependencia transitiva de la app no asegura su resolución. El payload copia sólo los `.mjs` de `motor/hooks` a `app/hooks` (`windows/src/payload-nativo.js`, línea 34). `analizarDocker` vuelve inmediatamente para Compose con verbo distinto de `run` (línea 588): ninguna otra rama ve `privileged` del YAML.
- **Cómo reproducir:** crear `compose.yaml` temporal con `services: {x: {image: alpine, privileged: true}}`. Invocar destructive-guard con Bash `docker compose -f '<archivo>' up` y `cwd` temporal. En este checkout sin `yaml` resoluble, devuelve 0, sin salida ni advertencia. No se ejecutó Docker.
- **Arreglo propuesto:** distribuir un parser YAML resoluble desde los hooks en Linux y Windows y, si falta, rechazar los verbos de Compose que crean contenedores con un mensaje explícito. Probar el YAML privilegiado con parser y el mismo comando en un payload sin parser.
- **Archivos que tocaría el arreglo:** `motor/hooks/docker-guard.mjs`, `app/package.json`, `app/package-lock.json`, `windows/src/payload-nativo.js`, `motor/scripts/instalar-producto.sh`, `app/tests/docker-guard.test.ts`, `windows/tests/payload-nativo.test.js`.

### HOOKS-MOTOR-5 · El runner no puede lanzar el shim de npm en Windows
- **Severidad:** media · **Confianza:** alta
- **Dónde:** `motor/opencode/correr.mjs` línea 192 (`main`; también línea 183).
- **Qué pasa:** un worker de OpenCode falla al arrancar si la instalación encontrada es `opencode.cmd`, aun cuando el chequeo previo lo haya encontrado correctamente.
- **Por qué:** el runner usa `spawnSync(bin, ["run", "--help"], ...)` y `spawn(bin, ["run", ...], ...)` directamente, sin shell ni adaptación para `.cmd`. `resolverOpencode` devuelve literalmente `HILOS_OPENCODE` (`config.mjs`, línea 47). El llamador TS pone allí lo que encontró `opencodeBin`, que usa `enPath` con extensiones de Windows (`llamada.ts`, línea 208; `chequeo.ts`, líneas 53-76). Por lo tanto, el camino de producción sí puede entregar un `.cmd` a esas dos llamadas. `windowsHide: true` está puesto, pero no convierte un script de cmd en un ejecutable.
- **Cómo reproducir:** en Windows con la instalación npm encontrada como `.cmd`, lanzar el runner con `HILOS_OPENCODE=<ruta a opencode.cmd>` y argumentos válidos; falla antes de obtener una respuesta del modelo. Se comprobó en función pura que esa ruta llega sin adaptación al runner y se verificaron ambas llamadas directas; falta ejecución en Windows para registrar el código concreto del sistema.
- **Arreglo propuesto:** adaptar el binario y sus argumentos para Windows antes de las dos llamadas, usando el equivalente de `paraLanzar` o resolver el ejecutable real del paquete. Probar un shim `.cmd` ubicado en una ruta con espacios que sólo devuelva ayuda y eventos falsos, sin conectar un modelo.
- **Archivos que tocaría el arreglo:** `motor/opencode/correr.mjs`, `motor/opencode/config.mjs`, `app/tests/opencode-correr.test.ts`.

### HOOKS-MOTOR-6 · OpenCode guarda sus datos fuera del estado nativo de Windows
- **Severidad:** media · **Confianza:** alta
- **Dónde:** `motor/opencode/go-topes.mjs` línea 29 (`rutaCache`).
- **Qué pasa:** al ejecutar el motor desde una terminal de Windows sin variables de rutas, los topes actualizados y pedidos de OpenCode quedan en carpetas distintas de las que lee Trama. El plan puede caer en «gratis» aunque se haya configurado Go en la app.
- **Por qué:** `rutaCache` usa `home/.local/state/hilos`; `anotarPedidos` usa `home/.local/state/pa` (`correr.mjs`, línea 134), y `rutaModelos` usa `home/.config/trama` (`config.mjs`, línea 76). No hay rama para Windows. Los defaults nativos son `%LOCALAPPDATA%/trama/estado/{hilos,pa}` y `%LOCALAPPDATA%/trama/config` (`app/electron/rutas.ts`, líneas 31-48). `prologo` calcula su `state`, pero conserva `env` sin insertar esas variables; `armarLlamada` hereda ese entorno y no agrega `PA_STATE`, `HILOS_STATE` ni `TRAMA_MODELOS` para el runner. Las variables explícitas sí evitan el problema, pero no son obligatorias al usar `pa` desde una terminal.
- **Cómo reproducir:** evaluar `rutaCache({LOCALAPPDATA:"C:\\Datos"}, "C:\\Users\\Persona")`: el resultado contiene `.local` y no contiene `Datos`. Se comprobó sin tocar disco de Windows y se siguieron los defaults y el entorno del llamador. En Windows, ejecutar con las tres variables de rutas ausentes y comparar el destino con `estadoHilos`/`estadoPa`/`configTrama` muestra la separación.
- **Arreglo propuesto:** unificar en los módulos del motor los defaults por plataforma y pasar también las rutas calculadas al runner desde TS. Cubrir los tres destinos con rutas Windows sintéticas y los overrides de entorno; no mezclar disco temporal real de Linux con plataforma Windows.
- **Archivos que tocaría el arreglo:** `motor/opencode/config.mjs`, `motor/opencode/correr.mjs`, `motor/opencode/go-topes.mjs`, `app/electron/cli/pa/motores/llamada.ts`, `app/tests/opencode-correr.test.ts`, `app/tests/opencode-go.test.ts`.

### HOOKS-MOTOR-7 · La misma compactación devuelve dos veces la nota
- **Severidad:** media · **Confianza:** alta
- **Dónde:** `motor/hooks/nota-compactar.mjs` línea 330 (`decidir`, SessionStart).
- **Qué pasa:** si corren dos registros del hook para SessionStart, el contexto posterior a compactar recibe dos copias de la nota. Gastan espacio y pueden traer encabezados de antigüedad diferentes.
- **Por qué:** la primera ejecución lee `<sid>.md` y lo mueve a `.devuelta.md` (líneas 303-315). La segunda no encuentra `.md`, vuelve al transcript con `trasCompact: true` y devuelve la misma nota. No consulta `.devuelta.md` ni crea una marca exclusiva de devolución. El registro global se agrega desde `app/scripts/registrar-hook.mjs` (líneas 156-166) y el líder agrega otro mediante `settingsCierreCupo` (`app/electron/lider.ts`, líneas 721-739). Sus comandos pueden diferir en intérprete, ruta o umbrales, por lo que no se puede depender de una deduplicación de comandos idénticos del cliente. La marca `.pedida` sólo protege el pedido previo, no la devolución.
- **Cómo reproducir:** crear un transcript con una nota, llamar `decidir` con PreCompact para guardarla, agregar un `compact_boundary` y llamar dos veces con SessionStart/source compact y el mismo sid. Las dos respuestas contienen `ESTADO REAL`; la primera consumió el archivo y la segunda lo recuperó del transcript. Reproducción comprobada.
- **Arreglo propuesto:** crear una marca exclusiva de devolución por sid y compactación antes de consumir el archivo o consultar el transcript; una segunda ejecución de ese evento debe devolver null. Probar las dos llamadas consecutivas y simultáneas, y una segunda compactación legítima de la misma sesión.
- **Archivos que tocaría el arreglo:** `motor/hooks/nota-compactar.mjs`, `app/tests/nota-compactar-hook.test.ts`.

### HOOKS-MOTOR-8 · Un ejemplo de código se guarda como nota personal
- **Severidad:** media · **Confianza:** alta
- **Dónde:** `motor/hooks/nota-compactar.mjs` línea 167 (`extraerNotaDeTexto`).
- **Qué pasa:** explicar cómo escribir una nota, mostrando sus etiquetas como código, puede reemplazar la nota verdadera por el texto del ejemplo. La sesión recibe ese ejemplo como si fuera su resumen al compactar.
- **Por qué:** el extractor busca todos los bloques con `/\[\[nota-compactar\]\]([\s\S]*?)\[\[\/nota-compactar\]\]/g`, sin distinguir código inline ni cercas. `ultimaNotaDeLineas` lo aplica a texto del asistente, y `decidir` guarda el resultado sin otra validación (líneas 358-361). La guarda de subagentes no cubre una explicación del asistente principal. La interfaz sí omite código con `buscarTagFueraDeCodigo` (`app/src/hilo/nota-compactar.ts`, línea 37): lo que el hook guarda puede no aparecer como nota en la ventana.
- **Cómo reproducir:** `extraerNotaDeTexto('Usá `[[nota-compactar]]...[[/nota-compactar]]`.')` devuelve `...`, en vez de null. Se comprobó importando el módulo. Usar ese texto como último mensaje del asistente hace que se seleccione antes que una nota real anterior.
- **Arreglo propuesto:** reconocer etiquetas fuera de código, con la misma semántica de la interfaz, y usar ese reconocimiento al extraer desde el transcript. Probar ejemplos inline, cercas, una nota real después de un ejemplo y una etiqueta de cierre citada dentro de la nota.
- **Archivos que tocaría el arreglo:** `motor/hooks/nota-compactar.mjs`, `app/tests/nota-compactar-hook.test.ts`.

### HOOKS-MOTOR-9 · Una línea grande oculta el contexto y la nota actuales
- **Severidad:** media · **Confianza:** alta
- **Dónde:** `motor/hooks/nota-compactar.mjs` línea 104 (`leerColaTranscript`).
- **Qué pasa:** un mensaje grande al final del transcript puede desactivar el pedido de nota justo cuando el contexto está lleno. Si la nota está en ese mismo registro, PreCompact tampoco la guarda.
- **Por qué:** el lector toma sólo `TAIL_BYTES = 256 * 1024` y, cuando empieza dentro de una línea, descarta hasta el primer salto. Si el único salto de ese tramo es el final del último registro, `texto.slice(nl + 1)` queda vacío. `ultimoUsoDeLineas` devuelve tokens null y `decidir` sale sin pedir nada (línea 381); `ultimaNotaDeLineas` tampoco encuentra el bloque. No hay lectura alternativa del uso para el hook. Las rutas de líderes de terminal y workers dependen de esta lectura del transcript.
- **Cómo reproducir:** escribir un solo registro assistant válido con texto de 300.000 caracteres, `usage.input_tokens: 900000` y salto final. `leerColaTranscript` devuelve `[]` y `ultimoUsoDeLineas(...).tokens` es null. Se comprobó; incluir la nota en ese registro tiene la misma pérdida. Un resultado de herramienta grande después del último assistant también puede expulsar del tramo el uso necesario.
- **Arreglo propuesto:** buscar hacia atrás el comienzo de los registros necesarios con un límite explícito mayor y una estrategia para registros que exceden ese límite; obtener el uso de una fuente independiente cuando no se pudo recuperar el registro. Probar una línea assistant grande, una herramienta grande posterior y una nota dentro de la línea grande.
- **Archivos que tocaría el arreglo:** `motor/hooks/nota-compactar.mjs`, `app/tests/nota-compactar-hook.test.ts`.

### HOOKS-MOTOR-10 · Leer git falla cuando la carpeta tiene espacios
- **Severidad:** media · **Confianza:** alta
- **Dónde:** `motor/hooks/latido.mjs` línea 141 (`gitDeLectura`).
- **Qué pasa:** un worker con `--leer` no puede ejecutar un `git -C` de lectura válido cuando la ruta lleva espacios entre comillas. El aviso le indica usar justamente `git -C`, pero esa forma sigue bloqueada.
- **Por qué:** `palabras` usa `s.split(/[ \t\n]+/)` (línea 121), sin reconocer comillas. El bucle de `-C` salta dos tokens: en `git -C "carpeta con espacios" status`, termina tomando `con` como subcomando y rechaza. El adaptador de agy también pasa los comandos de lectura a este latido (líneas 527-529 de `agy-pa.mjs`), por lo que afecta a ambos motores. Ninguna capa quita correctamente las comillas antes de ese análisis.
- **Cómo reproducir:** ejecutar latido con argumentos `"" pre leer` y entrada Bash `git -C "carpeta con espacios" status`: devuelve 2. Con `git -C carpeta status`, devuelve 0. Ambos resultados se comprobaron; no hace falta ejecutar git ni crear esas carpetas.
- **Arreglo propuesto:** separar los argumentos con un parser que respete las comillas del shell correspondiente, conservando el rechazo de sustituciones, redirecciones y encadenamientos. Probar rutas con espacios, comillas escapadas y las mismas rutas en Windows.
- **Archivos que tocaría el arreglo:** `motor/hooks/latido.mjs`, `app/tests/hooks-mjs.test.ts`.

### HOOKS-MOTOR-11 · La privacidad corta una ruta permitida en el primer espacio
- **Severidad:** media · **Confianza:** alta
- **Dónde:** `motor/hooks/agy-pa.mjs` línea 401 (`comandoSale`).
- **Qué pasa:** un worker Gemini que escribe tampoco puede usar una ruta absoluta válida dentro de su worktree si la carpeta contiene espacios. Recibe un bloqueo de privacidad para una ruta que nunca pidió abrir.
- **Por qué:** `c.split(delim)` divide por espacios y por ambas comillas, incluso dentro de un argumento citado. Con raíz `/home/persona/Mi Proyecto`, el argumento `"/home/persona/Mi Proyecto"` produce `/home/persona/Mi`; `tokenSale` lo considera fuera de la raíz y dentro de `/home`, y lo niega antes de llamar a latido. El parámetro Cwd se valida entero en otra rama, pero no protege ni corrige los argumentos de CommandLine.
- **Cómo reproducir:** correr `agy-pa.mjs pre` en modo escritor con `PA_AGY_RAIZ=/home/persona/Mi Proyecto`, heartbeat definido y `CommandLine: git -C "/home/persona/Mi Proyecto" status`. Con las guardias hijas exitosas inyectadas, devuelve `decision: deny` y nombra `/home/persona/Mi`. Reproducción comprobada.
- **Arreglo propuesto:** conservar los argumentos citados al recorrer las rutas de un comando, con reglas de POSIX o Windows según la plataforma. Probar una raíz con espacios, un hijo de esa raíz y una ruta externa con el mismo prefijo; esta última debe seguir bloqueada.
- **Archivos que tocaría el arreglo:** `motor/hooks/agy-pa.mjs`, `app/tests/hooks-mjs.test.ts`.

### HOOKS-MOTOR-12 · Un pid reciclado se toma como otro worker vivo
- **Severidad:** media · **Confianza:** alta
- **Dónde:** `motor/hooks/latido.mjs` línea 218 (`otroWriterVivo`).
- **Qué pasa:** después de una caída que deja un `.running` viejo, la guardia puede bloquear la instalación de dependencias aunque ya no corra otro worker. Alcanza con que el número guardado ahora corresponda a un programa ajeno.
- **Por qué:** el chequeo hace `process.kill(Number(pid), 0); return true`, sin comprobar hora de arranque, mtime, zombie ni que sea un proceso y no un hilo. El proyecto ya tiene esa validación en `pidDeRunning`/`pidDeCampoRunning` (`app/electron/cli/base/proc.ts`, líneas 318 y 334), pero este hook no la usa. La rama que invoca `otroWriterVivo` (líneas 337-343) tampoco valida los candidatos previamente.
- **Cómo reproducir:** en una carpeta temporal crear `demo.running` con `proyecto=demo` y `demo@2.running` con el pid de un proceso de prueba ajeno al worker. Fijar el mtime del segundo archivo al comienzo de 1970. Ejecutar latido para `demo.heartbeat`, fase pre, con Bash `npm install ejemplo`: devuelve 2 por «otro worker corriendo». Se comprobó sin instalar nada; una validación de antigüedad descartaría ese archivo.
- **Arreglo propuesto:** validar identidad y antigüedad del proceso antes de contarlo como writer; reutilizar o portar la lógica de `pidDeCampoRunning` al hook distribuido. Probar un proceso real anterior al archivo, uno posterior, un pid inexistente y el fallback a `pa_pid`.
- **Archivos que tocaría el arreglo:** `motor/hooks/latido.mjs`, `app/tests/hooks-mjs.test.ts`.

### HOOKS-MOTOR-13 · Se conserva sólo la última parte del resultado
- **Severidad:** media · **Confianza:** alta
- **Dónde:** `motor/opencode/correr.mjs` línea 82 (`aResultado`).
- **Qué pasa:** cuando la respuesta final tiene varias partes de texto, el JSON que recibe `pa` pierde todas salvo la última. Puede desaparecer RESULTADO, ARCHIVOS o una decisión, aunque estén en el transcript.
- **Por qué:** `textos` recoge todos los eventos de texto, pero `dicho = (textos.at(-1)?.part?.text ?? "").trim()` elige una sola parte. No agrupa por paso ni concatena las partes del último turno. `result` usa directamente `dicho` (línea 107). El lector posterior usa ese campo como texto del resultado (`app/electron/cli/pa/resultado-lanzar.ts`, `textoResultado`); no reconstruye la respuesta desde el stream.
- **Cómo reproducir:** llamar `aResultado` con eventos de un mismo paso: texto `RESULTADO: listo`, texto `DECISION: nada` y `step_finish` con razón stop, rc 0. Devuelve success y `result: "DECISION: nada"`. Se comprobó importando la función, sin ejecutar OpenCode.
- **Arreglo propuesto:** identificar el último paso con respuesta y concatenar sus partes de texto en orden, respetando si el protocolo entrega partes completas o actualizaciones de una misma parte. Probar una respuesta multipartes y otra con comentarios de pasos anteriores que no deben mezclarse con la respuesta final.
- **Archivos que tocaría el arreglo:** `motor/opencode/correr.mjs`, `app/tests/opencode-correr.test.ts`.

### HOOKS-MOTOR-14 · Un turno sin texto queda marcado como exitoso
- **Severidad:** media · **Confianza:** alta
- **Dónde:** `motor/opencode/correr.mjs` línea 91 (`aResultado`).
- **Qué pasa:** OpenCode puede terminar sin entregar una respuesta y la corrida figura como buena, con resultado vacío. El jefe no recibe el informe esperado y las mediciones no registran el fallo.
- **Por qué:** `malo` exige `(!ultimoFin && !cerrado)`; si existe un `step_finish` con razón stop y rc 0, no exige ningún texto. El mensaje «opencode no devolvió respuesta» sí se calcula como `motivo`, pero queda descartado porque `is_error` es false. `main` termina con código 0 para ese resultado (línea 253) y `medir` toma su `is_error` tal cual (`ganchos.ts`).
- **Cómo reproducir:** pasar a `aResultado` sólo `step_start` y `step_finish` con `{reason:"stop"}`, rc 0, sin eventos text. Devuelve `subtype: "success"`, `is_error: false` y `result: ""`. Reproducción comprobada.
- **Arreglo propuesto:** exigir una respuesta final no vacía para marcar éxito en el runner de workers, o clasificar explícitamente el cierre sin texto como error. Probar ese caso, una respuesta sólo de razonamiento y una respuesta textual válida, tanto con step_finish final como sin él.
- **Archivos que tocaría el arreglo:** `motor/opencode/correr.mjs`, `app/tests/opencode-correr.test.ts`.

### HOOKS-MOTOR-15 · Registrar el statusline de Windows agrega una dependencia de bash
- **Severidad:** media · **Confianza:** alta
- **Dónde:** `app/electron/cli/hooks.ts` línea 159 (`registrarEnAjustes`).
- **Qué pasa:** instalar los hooks sobre un statusline propio que ya funciona en Windows lo reemplaza por un comando que requiere bash. Una instalación nativa sin ese programa pierde su statusline original.
- **Por qué:** la rama arma siempre `sl.command = `${espejo} bash -c ${entreComillas(actual)}``, sin distinguir `o.plataforma`. `instalar-nativo.ts` llama a esta función con la plataforma real y variante mjs (línea 82). Luego `statusline-espejo.mjs` ejecuta el primer argumento con `spawnSync(comando[0], ...)` (línea 178); por lo tanto, intenta lanzar literalmente bash. Si no existe, devuelve 127. No hay otra adaptación en el espejo.
- **Cómo reproducir:** llamar `registrarEnAjustes` sobre `{statusLine:{type:"command",command:"node C:/status.mjs"}}` con `{variante:"mjs",carpeta:"C:\\Trama\\hooks",plataforma:"win32"}`. El comando guardado contiene ` bash -c `. Se comprobó en función pura. El fallo de lanzamiento se deriva del recorrido del espejo; no se ejecutó Windows.
- **Arreglo propuesto:** envolver el statusline con el intérprete nativo correspondiente, usando argumentos y comillas compatibles con Windows; conservar bash sólo para la plataforma que ya lo usa. Probar registro y ejecución de un statusline propio desde una ruta con espacios en ambos sistemas, sin exigir bash en Windows.
- **Archivos que tocaría el arreglo:** `app/electron/cli/hooks.ts`, `motor/hooks/statusline-espejo.mjs`, `app/tests/hooks-registro.test.ts`, `app/tests/hooks-mjs.test.ts`.

### HOOKS-MOTOR-16 · La cola descarta una línea que ya estaba completa
- **Severidad:** baja · **Confianza:** alta
- **Dónde:** `motor/hooks/nota-compactar.mjs` línea 102 (`leerColaTranscript`).
- **Qué pasa:** si el comienzo del tramo coincide exactamente con el inicio de una línea válida, se pierde ese registro igual. Puede ser el único que contiene el uso del contexto o la nota que hacía falta guardar.
- **Por qué:** `if (start > 0)` descarta siempre hasta el primer salto, dando por hecho que el primer registro está cortado. No comprueba el byte anterior al offset. Si ese byte era `\n`, la línea ya estaba completa y no había que descartarla. Este caso también ocurre con el límite por defecto cuando la cola completa ocupa exactamente 256 KiB; es distinto del registro individual que supera el límite del bug 9.
- **Cómo reproducir:** escribir `registro anterior\n` seguido por una línea assistant válida y su salto final. Llamar `leerColaTranscript(archivo, Buffer.byteLength(lineaAssistantConSalto))`: devuelve `[]` aunque toda la línea cabe en el tramo. Reproducción comprobada con archivo temporal. Conservar ese registro sería suficiente para que `ultimoUsoDeLineas` encuentre los tokens.
- **Arreglo propuesto:** leer también el byte anterior al offset y descartar la primera línea sólo cuando ese byte no sea un salto. Probar offset 0, offset alineado, offset dentro de una línea y archivos CRLF con el corte a ambos lados de `\r\n`.
- **Archivos que tocaría el arreglo:** `motor/hooks/nota-compactar.mjs`, `app/tests/nota-compactar-hook.test.ts`.

## Zonas que no llegué a mirar

- Ejecución real en Windows, incluida la respuesta exacta del sistema al lanzar un `.cmd`, junctions y comillas de cmd/PowerShell.
- Todas las combinaciones de quoting, heredocs, expansiones y opciones del parser de Docker. Se revisaron el despacho, las salidas por error, el parser opcional y las rutas hasta Compose; no se validó cada regla contra un daemon.
- Carreras de actualización del historial de statusline y del contador de turnos bajo carga, ni cortes del proceso entre cada escritura y rename.
- Cancelación y escalado de señales con procesos reales de OpenCode, y versiones distintas de su protocolo. Los casos del resultado se probaron con eventos locales, sin conectar cuentas.
- HTML remoto actual de OpenCode Go: se leyó el parser y el flujo de caché, sin hacer pedidos de red.
