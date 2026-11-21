# Auditoría de bugs: pa en TypeScript

Revisión del 21/11/2026 sobre `ec613482`. Alcance: lanzamiento, puestos, worktrees, integración, espera, estado, continuación y motores de `app/electron/cli/pa/`. Se siguieron también sus consumidores en la app para comprobar las guardas. Resultado: **15 bugs: 5 de severidad alta y 10 de severidad media**. No se modificó la implementación.

Las reproducciones usaron repositorios y archivos ficticios en `/tmp`, sin modelos, workers ni servicios reales. El comprobador temporal `/tmp/trama-pa-cli-audit.mjs` ejecutó 15 comprobaciones con `node --experimental-test-module-mocks /tmp/trama-pa-cli-audit.mjs`. El entorno negó abrir sockets (`listen EPERM`): se reemplazó exclusivamente `tomar`/`probar`/`consultar` de `base/lock.ts` por un candado libre y liberable. Esto comprueba la lógica con el puesto libre; no prueba el transporte ni la exclusión entre procesos. La comparación de rutas de Windows fue pura, con rutas literales; no hubo ejecución nativa en Windows. Cada entrada deja los pasos para reproducirla sin depender de conservar ese archivo temporal.

### PA-CLI-1 · El resumen de continuación esquiva el chequeo de secretos

- **Severidad:** alta · **Confianza:** alta
- **Dónde:** `app/electron/cli/pa/cli.ts` línea 475 (`correrPa`).
- **Qué pasa:** `--seguir-con` puede mandar a otro proveedor un secreto que estaba en la conversación anterior, aunque el pedido nuevo no lo contenga. La revisión de privacidad se hace sobre el texto corto, antes de agregar el resumen.
- **Por qué:** primero se ejecuta `await aplicarPolitica(l, pa, depsPol)` en la línea 421; después `armarSeguirCon(...)` y `l.tarea = r.tarea` en las líneas 470 y 475. La política llama a los chequeos de los motores con `l.tarea`; `seguir-con.ts` incorpora tanto el transcript como, de respaldo, el `result` anterior. No hay otro chequeo antes de `dp("lanzar", ...)`. En async, además, el hijo omite los chequeos externos por `PA_ASYNC` (`politica.ts`, líneas 606 y 628).
- **Cómo reproducir:** en un repo temporal sin secretos trackeados, crear una `.corrida`, una `.hilo` con el pedido anterior y una `.json` cuyo resultado incluya `sk-AUDITORIA123456789` (dato ficticio). Invocar `main` con `--seguir-con codex:gpt-6-sol-high --id <id> "continuá"`, inyectando el chequeo real `privacidad(repo, l.tarea, ...)` y un lanzador que sólo capture la tarea. El chequeo recibe `continuá`, permite pasar y el lanzador recibe el secreto. Fue la comprobación 12.
- **Arreglo propuesto:** volver a revisar el contenido final al reemplazar la tarea en la línea 475, antes de relanzar async o despachar el motor. El mismo control debe cubrir el resumen por caché frío y el worktree que realmente se retoma. Agregar un test que niegue el envío del dato ficticio aunque el pedido extra sea inocuo.
- **Archivos que tocaría el arreglo:** `app/electron/cli/pa/cli.ts`, `app/electron/cli/pa/orquesta.ts`, `app/electron/cli/pa/motores/chequeo.ts`, `app/tests/cli-pa-seguir-con.test.ts`.

### PA-CLI-2 · Se reutiliza el puesto de un hijo que sigue vivo

- **Severidad:** alta · **Confianza:** alta
- **Dónde:** `app/electron/cli/pa/puestos.ts` línea 462 (`Admision.tomarPuesto`).
- **Qué pasa:** si muere `pa` y sobrevive su worker, otro `pa` puede ocupar el mismo worktree y cambiarle la rama mientras todavía trabaja. También borra el `.running` que permitía encontrar al worker anterior.
- **Por qué:** el candado por socket pertenece al padre y desaparece cuando éste muere. `workersSueltos` sí cuenta al hijo para el tope global, pero `tomarPuesto` sólo toma el candado del puesto y luego hace `if (existsSync(this.run)) { rmSync(this.run, ...) }`, sin revisar `runningVivo`. Con espacio dentro del tope global, no existe una guarda por puesto para ese hijo.
- **Cómo reproducir:** crear un `.running` con `pid` de un proceso de prueba vivo, `pa_pid` inexistente y `puesto=1`; dejar libre el candado y usar un tope mayor que uno. `runningVivo` devuelve `true`, pero `tomarPuesto()` admite el puesto 1 y borra ese archivo. La comprobación 3 usó el proceso del comprobador como pid, sin lanzar ni señalar un worker.
- **Arreglo propuesto:** después de tomar el candado del puesto y antes de aceptarlo, validar el `.running`; si su hijo sigue vivo, liberar ese puesto y tratarlo como ocupado. Agregar un test con padre muerto e hijo vivo que impida preparar el worktree.
- **Archivos que tocaría el arreglo:** `app/electron/cli/pa/puestos.ts`, `app/tests/cli-pa-puestos.test.ts`.

### PA-CLI-3 · Dos repositorios con igual carpeta comparten worktree

- **Severidad:** alta · **Confianza:** alta
- **Dónde:** `app/electron/cli/pa/worktrees.ts` línea 538 (`asegurarWorktree`).
- **Qué pasa:** dos proyectos distintos llamados, por ejemplo, `/clientes/a/demo` y `/clientes/b/demo` comparten estado, puestos y worktrees. Si tienen historia compatible, el segundo puede terminar escribiendo y commiteando en el repositorio del primero.
- **Por qué:** `slugDe` usa sólo `path.basename(ruta)` en la línea 50 y `wtDePuesto` arma el destino con ese slug. `asegurarWorktree` devuelve `true` apenas encuentra `.git`, sin verificar su directorio Git común. `prepararWorktree` obtiene la base del segundo repo, pero hace el checkout en el worktree existente del primero; en clones con el mismo HEAD ese checkout sí funciona. Los nombres distintos del registry no cambian la clave.
- **Cómo reproducir:** crear `a/demo`, clonarlo en `b/demo` y registrar ambos nombres. Con el mismo estado, llamar a `prepararWorktree` para A y después para B, con ids distintos y el puesto 1. Ambos devuelven código 0 y la misma `rutaTrabajo`; `git rev-parse --path-format=absolute --git-common-dir` dentro del segundo resultado sigue apuntando a `a/demo/.git`. Fue la comprobación 2.
- **Arreglo propuesto:** antes de devolver `true` en la línea 538, comparar el Git común con el del proyecto y rechazar cualquier mezcla. Dar a cada ruta real una clave de estado y worktree inequívoca, conservando una resolución compatible del estado viejo. Probar dos clones con igual basename y nombres distintos del registry.
- **Archivos que tocaría el arreglo:** `app/electron/cli/pa/worktrees.ts`, `app/electron/cli/pa/corridas.ts`, `app/electron/cli/pa/ramas-base.ts`, `app/electron/cli/pa/politica.ts`, `app/tests/cli-pa-worktrees.test.ts`.

### PA-CLI-4 · Un rescate sin commit contamina la siguiente corrida

- **Severidad:** alta · **Confianza:** alta
- **Dónde:** `app/electron/cli/pa/worktrees.ts` línea 519 (`commitearHuerfano`).
- **Qué pasa:** si falla el commit de trabajo huérfano, se anuncia que quedó commiteado y se lanza otra corrida con esos cambios sin guardar. Sus archivos pueden quedar staged y entrar en el commit de una tarea distinta.
- **Por qué:** se hace `await g(..., ["commit", "-qm", ...])` y se imprime «quedó commiteado» sin revisar `codigo`. `prepararWorktree` continúa después de `await commitearHuerfano(x, wt)` y ejecuta `checkout -qB` para una rama nueva. Git permite transportar cambios sin conflictos entre ramas con la misma base. La guarda `rescatarSiAjeno` no interviene cuando lo sucio es reciente y la rama sigue siendo de pa. `ramas-base.ts`, líneas 429-431, repite el error.
- **Cómo reproducir:** preparar un puesto temporal, modificar un archivo trackeado y poner un hook `pre-commit` que termine con 1. Preparar otra corrida en ese puesto desde la misma base. Devuelve código 0; HEAD sigue en el commit base, pero la rama nueva tiene el archivo viejo modificado y staged. Fue la comprobación 5.
- **Arreglo propuesto:** comprobar `add`, `commit` y el estado final; si el rescate falla, abortar la preparación con código 87 y conservar la rama y sus cambios. Aplicar la misma guarda al rescate usado para integrar. Testear un hook que rechace el commit y exigir que no nazca otra rama de trabajo.
- **Archivos que tocaría el arreglo:** `app/electron/cli/pa/worktrees.ts`, `app/electron/cli/pa/ramas-base.ts`, `app/tests/cli-pa-worktrees.test.ts`.

### PA-CLI-5 · Una corrida fallida puede habilitar la integración automática

- **Severidad:** alta · **Confianza:** alta
- **Dónde:** `app/electron/cli/pa/hilos.ts` línea 463 (`armar`).
- **Qué pasa:** una corrida con código distinto de cero o `is_error=true` puede figurar como lista y quedar habilitada para integrarse sola. Esto ocurre si dejó commits, `DECISION: nada` y los tests del proyecto pasan, aunque el worker haya fallado después de guardar un resultado parcial.
- **Por qué:** `armar` decide `else if (reciente) estado = "listo"` a partir de que existe `.listo`, sin mirar su `rc` ni `Jo.is_error`. Su objeto de salida tampoco expone `rc`. La guarda real de `seguro.ts`, línea 58, sólo rechaza el código si `h.rc != null`; `autointegrar.ts` consume estas mismas filas mediante `seguras`. Los tests de integración siguen siendo una barrera, pero no comprueban que el worker haya terminado bien.
- **Cómo reproducir:** crear `.hilo` con `decision_nada=1`, `.json` con `is_error:true` y un bloque RESULTADO parcial, y `.listo` con `rc=1`. `cmdHilos` devuelve `estado="listo"` y ningún `rc`. Con una rama que tenga commits pendientes, proyecto con tests y sin líder vivo, `esSeguro` devuelve `true`. La comprobación 10 verificó la clasificación y la guarda usando `commits=1` como dato del consumidor; no integró una rama.
- **Arreglo propuesto:** leer el código durable de `.listo` o `.entregado`, exponerlo en la fila y distinguir el fallo antes de asignar `listo`/`decision`. Conservar compatibilidad con corridas viejas sin código. Un test debe impedir que una fila con `rc=1` sea candidata a integración automática aunque los demás campos sean favorables.
- **Archivos que tocaría el arreglo:** `app/electron/cli/pa/hilos.ts`, `app/electron/seguro.ts`, `app/tests/cli-pa.test.ts`, `app/tests/seguro.test.ts`.

### PA-CLI-6 · Integrar no reconoce los puestos cortos de Windows

- **Severidad:** media · **Confianza:** alta
- **Dónde:** `app/electron/cli/pa/ramas-base.ts` línea 123 (`puestoDeRuta`).
- **Qué pasa:** en una instalación normal de Windows, integrar o descartar una rama que quedó en su puesto de pa se niega diciendo que está fuera de los puestos. La falla no aparece si las pruebas fijan `PA_STATE` y usan la disposición larga.
- **Por qué:** los lanzamientos usan `worktrees.ts`, líneas 55-64: sin `PA_STATE`, el puesto vive en `%LOCALAPPDATA%\trama\wt\<slug>\<k>`. En cambio, `ramas-base.ts` sólo reconoce `path.join(state, "worktrees", slug)` y sus sufijos `@k`. `cmdIntegrar` usa ese segundo resolvedor en la línea 511 y rechaza `aca`; `cmdDescartar` hace lo mismo en las líneas 732-735. También crea el puesto de integración con la disposición vieja.
- **Cómo reproducir:** usar rutas literales de Windows, `plat:"win32"`, `LOCALAPPDATA` y ningún `PA_STATE`. `worktrees.wtDePuesto(x, "1")` da `C:\Users\Prueba\AppData\Local\trama\wt\demo\1`; el `puestoDeRuta` que importa integración devuelve `aca`. Fue la comprobación pura 4; no se ejecutó Git nativo de Windows.
- **Arreglo propuesto:** hacer que los helpers de integración usen la misma disposición y comparación de rutas que los de lanzamiento, incluyendo el puesto reservado `integrar`. Agregar un test con la disposición predeterminada de Windows y otro con `PA_STATE` explícito.
- **Archivos que tocaría el arreglo:** `app/electron/cli/pa/ramas-base.ts`, `app/electron/cli/pa/worktrees.ts`, `app/tests/cli-pa-ramas.test.ts`.

### PA-CLI-7 · Un error recuperado del stream se vuelve un fallo final

- **Severidad:** media · **Confianza:** media
- **Dónde:** `app/electron/cli/pa/motores/salida.ts` línea 136 (`codexAJson`).
- **Qué pasa:** aunque el proceso termine con 0 y el stream cierre con `turn.completed` y un resultado válido, un evento `error` anterior fuerza el fallo. Pa comunica que falló y entrega código 1.
- **Por qué:** `fallos` reúne todos los eventos `error` y `turn.failed` de la conversación, sin considerar si después hubo una recuperación. La salida usa `is_error: fallo !== null || rc !== 0`. `lanzarClaude`, línea 982, considera fallo cualquier `is_error=true`, aunque el rc del proceso sea cero.
- **Cómo reproducir:** pasar a `codexAJson` un stream con `error: "Reconnecting... 1/5"`, después un `item.completed` con RESULTADO y por último `turn.completed`; usar `rc=0` y último mensaje válido. Devuelve `is_error=true`. Fue la comprobación 6. Falta contrastar el caso con un stream real de la versión instalada que emita un `error` recuperable; no se lanzó el proveedor para obtenerlo.
- **Arreglo propuesto:** clasificar el desenlace del turno y conservar los errores previos como advertencias cuando exista una terminación exitosa posterior. Agregar casos de error recuperado seguido de éxito y error terminal sin `turn.completed`, conservando el fallo ante un rc distinto de cero.
- **Archivos que tocaría el arreglo:** `app/electron/cli/pa/motores/salida.ts`, `app/tests/cli-pa-motores.test.ts`.

### PA-CLI-8 · La cola aparece trabajando y sin tarea ni modelo

- **Severidad:** media · **Confianza:** alta
- **Dónde:** `app/electron/cli/pa/async.ts` línea 584 (`lanzarAsync`).
- **Qué pasa:** mientras espera cupo o puesto, el worker figura como trabajando pero sin tarea ni modelo. En Windows no hay un respaldo que recupere el pedido desde el proceso; el respaldo de Linux tampoco reconoce la entrada compilada `pa.js`.
- **Por qué:** antes de esperar sólo se guardan `.leer`, `.log`, `.jefe` y `.pid`; `.hilo`, con tarea y modelo, se escribe recién al lanzar (`lanzar.ts`, línea 932). `hilos.ts`, líneas 327-329, representa la cola como `trabajando`; su tarea y modelo quedan null. Se revisó la guarda adicional de la app: `completarCola` intenta leer `/proc/<pid>/cmdline`, pero `tareaDeArgv` exige `path.basename(a) === "pa"` en los dos primeros argumentos (`cola-pa.ts`, línea 39), por lo que no acepta `node .../pa.js`. Tampoco recupera el modelo.
- **Cómo reproducir:** armar un estado en cola con pid de prueba vivo y un `/proc` ficticio cuyo argv sea `node /app/dist-electron/cli/pa.js demo -m <modelo> -- "tarea visible"`. Ejecutar `cmdHilos` y después `completarCola`: quedan `estado="trabajando"`, `en_cola=true`, `tarea=null` y `modelo=null`. Fue la comprobación 1.
- **Arreglo propuesto:** persistir tarea, modelo, cuenta y líder antes del fork y hacer que `--hilos` los lea también en cola. Mantener el estado de espera explícito y evitar depender de `/proc`. El test debe comprobar la fila completa antes de admitir el puesto, tanto para Linux como para Windows.
- **Archivos que tocaría el arreglo:** `app/electron/cli/pa/async.ts`, `app/electron/cli/pa/hilos.ts`, `app/electron/cola-pa.ts`, `app/tests/cli-pa-async.test.ts`, `app/tests/cola-pa.test.ts`.

### PA-CLI-9 · Cobrar un éxito hace decir que no terminó bien

- **Severidad:** media · **Confianza:** alta
- **Dónde:** `app/electron/cli/pa/hilos.ts` línea 453 (`armar`).
- **Qué pasa:** después de `pa --esperar`, una corrida que terminó bien deja de ser candidata a integración automática y el aviso explica «no terminó bien». El resultado y sus commits siguen intactos: lo único que cambió fue que el líder lo leyó.
- **Por qué:** `cmdEsperar` renombra `.listo` a `.entregado` en `async.ts`, línea 284. `hechos` define `listo` sólo con la existencia de `.listo` (`hilos.ts`, línea 368); por eso `reciente` pasa a falso y el estado cae a `entregado` en la línea 464. `motivoNoSeguro` en `seguro.ts`, línea 56, admite únicamente `listo` o `decision`; para `entregado` devuelve «no terminó bien», sin revisar el éxito ni el rc. `integracionDe` usa ese motivo en el aviso al líder.
- **Cómo reproducir:** crear una corrida reciente con `.json` exitoso, `DECISION: nada` y `.listo` con rc 0. Renombrar esa marca a `.entregado`, como hace `--esperar`; volver a leer los hilos. El estado pasa a `entregado` y `motivoNoSeguro` devuelve «no terminó bien». Fue la comprobación 11.
- **Arreglo propuesto:** conservar el desenlace independientemente de si el resultado ya fue entregado. Con un código de éxito durable, permitir evaluar una corrida entregada o informar un motivo de entrega que no afirme un fallo. Testear que cobrar el resultado no convierta un éxito en ese aviso.
- **Archivos que tocaría el arreglo:** `app/electron/cli/pa/hilos.ts`, `app/electron/seguro.ts`, `app/tests/cli-pa.test.ts`, `app/tests/seguro.test.ts`.

### PA-CLI-10 · Al recuperar una sesión se conserva el id roto

- **Severidad:** media · **Confianza:** alta
- **Dónde:** `app/electron/cli/pa/lanzar.ts` línea 1075 (`lanzarClaude`).
- **Qué pasa:** cuando ya no existe la conversación retomada, pa logra crear otra, pero `--seguir --id <esta corrida>` vuelve a buscar el identificador viejo. Las continuaciones pierden otra vez la conversación que se acaba de recuperar.
- **Por qué:** `escribirCorrida` guarda `<id>.sid` antes del primer intento. Al recibir «No conversation found with session ID», se hace `c.sid = randomUUID()` y se corrigen argv y transcript, pero no ese archivo. `guardarSesion` sólo escribe `<slug>.session` y `<slug>.session.ts`, líneas 762-763. El próximo `--seguir --id` lee justamente `<id>.sid` (`orquesta.ts`, líneas 265-272); `--seguir-con` también lo usa para ubicar el transcript.
- **Cómo reproducir:** ejecutar `lanzarClaude` con `resume:true` e `ejecutar` inyectado: primer intento con ese mensaje en `.err` y código 1; segundo intento exitoso con el nuevo `c.sid`. El rc final es 0, pero `<id>.sid` difiere del id de la sesión exitosa. Fue la comprobación 7.
- **Arreglo propuesto:** escribir atómicamente `<id>.sid` al cambiar `c.sid`, y mantenerlo alineado con cualquier `session_id` definitivo. Agregar un test de recuperación que luego retome esa misma corrida por su id.
- **Archivos que tocaría el arreglo:** `app/electron/cli/pa/lanzar.ts`, `app/tests/cli-pa-lanzar.test.ts`.

### PA-CLI-11 · Async fija el límite antes de heredar el tipo

- **Severidad:** media · **Confianza:** alta
- **Dónde:** `app/electron/cli/pa/orquesta.ts` línea 318 (`orquestar`).
- **Qué pasa:** continuar o actualizar una corrida por async puede usar un límite de turnos distinto del correspondiente a su tipo. Una continuación de tipo `final` sin `--tipo` explícito queda en 50 turnos en lugar de 120; una mecánica puede recibir 50 en lugar de 30.
- **Por qué:** el parseo calcula el default con el tipo conocido en ese momento (`opciones.ts`, línea 479). El padre lo pasa como `--max-turns` mediante `argsHijo`, línea 519, convirtiéndolo en una elección explícita del hijo (`maxTurnsDado=true`). El tipo de la corrida anterior se hereda recién después de tomar puesto, en `orquesta.ts`, líneas 467-470. Su recálculo de la línea 478 queda bloqueado por ese flag. En primer plano el recálculo sí ocurre.
- **Cómo reproducir:** parsear `--seguir --id <id-final> --async "seguir"` sin tipo ni límite y pasar sus opciones por `argsHijo` y el parseo del hijo. Quedan `maxTurns="50"` y `maxTurnsDado=true`; al heredar `final`, `topeDeTurnos("final", "max")` exige 120 pero la guarda impide aplicarlo. La comprobación 8 verificó el traslado de argumentos y el valor esperado; no lanzó el hijo.
- **Arreglo propuesto:** transmitir además si el límite fue pedido explícitamente; cuando era un default, recalcularlo después de heredar el tipo en el hijo. Mantener `--max-turns 0` explícito como desactivación. Testear continuaciones async de `final`, `mecanico` y un límite explícito.
- **Archivos que tocaría el arreglo:** `app/electron/cli/pa/orquesta.ts`, `app/electron/cli/pa/async.ts`, `app/tests/cli-pa-async.test.ts`, `app/tests/pa-orquestacion.test.ts`.

### PA-CLI-12 · El motor de ChatGPT no hace cumplir el límite de turnos

- **Severidad:** media · **Confianza:** alta
- **Dónde:** `app/electron/cli/pa/motores/llamada.ts` línea 152 (`armarLlamada`).
- **Qué pasa:** `--max-turns` se acepta para un worker de ChatGPT, pero no limita su ejecución. El límite por tipo tampoco lo corta; puede seguir usando herramientas y cupo después de superar lo pedido.
- **Por qué:** la rama `codex` construye `exec --json ...` sin usar `d.maxTurns`. `llamadaDe` lo entrega correctamente, y `envDeLaLlamada` exporta `PA_MAX_TURNS`, pero este motor no instala los hooks que leen esa variable. `ejecutarOtro` sólo agrega un latido por intervalo; ni cuenta pasos ni cancela al alcanzar el tope. En cambio, agy tiene el hook `PostInvocation`, y dsh/opencode reciben `--max-pasos` en las líneas 199-201. Los shims de `motor/codex/bin` no leen `PA_MAX_TURNS`.
- **Cómo reproducir:** llamar a `armarLlamada` con `motor:"codex"` y los mismos datos, cambiando `maxTurns` de `"1"` a `"500"`: su argv es idéntico. La comprobación 9 lo verificó y la lectura de `ejecutarOtro` confirmó que no existe un contador externo. No se gastó una suscripción para forzar el límite.
- **Arreglo propuesto:** contar y limitar los pasos del stream en este motor, con cierre de árbol y resultado `error_max_turns`, o rechazar el flag hasta tener un mecanismo efectivo. Un proceso ficticio que emita más pasos que el tope debe ser cortado; cero debe conservar la ejecución sin límite.
- **Archivos que tocaría el arreglo:** `app/electron/cli/pa/otros-motores.ts`, `app/electron/cli/pa/motores/llamada.ts`, `app/tests/pa-otros-motores.test.ts`.

### PA-CLI-13 · Al volver el cupo se lanza el modelo agotado

- **Severidad:** media · **Confianza:** alta
- **Dónde:** `app/electron/cli/pa/cupo.ts` línea 91 (`esperarCupo`).
- **Qué pasa:** una corrida en espera de cupo puede arrancar con el modelo anterior todavía agotado, aunque reparto ya haya ofrecido otro motor disponible. El mensaje afirma que TypeScript sólo corre Claude, pese a que los demás motores ya están implementados.
- **Por qué:** el bucle termina con cualquier `c.modelo && !c.todoLleno` en la línea 77. Si el candidato es agy, codex o dsh, imprime «sigo con el modelo de antes» y no cambia nada. No vuelve a esperar por el modelo viejo. Además, si acepta un candidato de Claude desde otro motor, cambia `l.modelo` pero no `l.motor`; `orquestar` ya capturó `const motor = l.motor` antes de llamar a esta función y lo usa para construir la corrida.
- **Cómo reproducir:** usar un reparto ficticio que sólo devuelva `{ "modelo": "codex:gpt-6-sol-high", "todo_lleno": false }`. Con `l.repartoEsperar=true`, un tipo válido y el modelo viejo de Claude, `esperarCupo` devuelve null, anuncia el rechazo del nuevo motor y conserva el modelo viejo. Fue la comprobación 13; el reparto falso sólo imprimió JSON y no eligió ni lanzó un modelo real.
- **Arreglo propuesto:** aplicar el candidato mediante el mismo cambio completo de modelo, motor y entorno que usa el relanzamiento por cupo; validarlo antes de salir de la espera y actualizar el motor que usa `orquestar`. Si no se puede usar, mantener la espera. Testear cambios en ambos sentidos entre Claude y otro motor.
- **Archivos que tocaría el arreglo:** `app/electron/cli/pa/cupo.ts`, `app/electron/cli/pa/orquesta.ts`, `app/tests/cli-pa-cupo-otro-motor.test.ts`.

### PA-CLI-14 · Vencer la espera de cupo pierde el resultado de cierre

- **Severidad:** media · **Confianza:** alta
- **Dónde:** `app/electron/cli/pa/orquesta.ts` línea 373 (`orquestar`).
- **Qué pasa:** cuando se agota el tiempo de espera de cupo, el hijo sale de forma controlada con 96, pero quien lo espera recibe 82 y el mensaje de que murió sin dejar resultado. Se pierde la causa durable del cierre y la fila queda como una muerte sin datos.
- **Por qué:** `esperarCupo` borra `.cola` y devuelve 96 en `cupo.ts`, líneas 78-81. `orquestar` hace `if (sinCupo !== null) return sinCupo` antes de definir `salidaTemprana` y antes del `try/finally` del lanzamiento. Ningún camino escribe `<id>.listo`, `.hilo` ni el evento final. El `.pid` async queda; `cmdEsperar`, líneas 367-373, lo clasifica como muerte sin resultado y sale 82.
- **Cómo reproducir:** ejecutar `lanzarProyecto` con estado temporal de hijo async, `PA_GEMINI_ESPERA_MAX_MIN=0` y reparto ficticio que diga `todo_lleno:true`. Devuelve 96 y no existe `.listo`. Dejar el `.pid` como muerto y pedir `cmdEsperar` por ese id: lanza `Salida(82)`. Fue la comprobación 14.
- **Arreglo propuesto:** instalar el cierre async antes de esperar cupo y guardar una marca `.listo` con rc 96 y el motivo incluso si nunca se admitió un puesto. Registrar también el fin sin inventar un inicio de ejecución del modelo. Testear que `--esperar` conserve 96 al vencer esa espera.
- **Archivos que tocaría el arreglo:** `app/electron/cli/pa/orquesta.ts`, `app/electron/cli/pa/cupo.ts`, `app/tests/cli-pa-cupo-otro-motor.test.ts`, `app/tests/cli-pa-async.test.ts`.

### PA-CLI-15 · El timeout de tests puede dejar la integración colgada

- **Severidad:** media · **Confianza:** alta
- **Dónde:** `app/electron/cli/pa/ramas.ts` línea 419 (`correrTests`).
- **Qué pasa:** en Linux, un test que ignore SIGTERM deja `--integrar --tests` esperando indefinidamente aun después de vencer `PA_TESTS_MAX`. Conserva tomado el puesto de integración y bloquea su reutilización.
- **Por qué:** el timeout sólo ejecuta `matarArbol(pid, "SIGTERM", { plat })`; no programa SIGKILL ni resuelve el resultado al vencer. La promesa se resuelve únicamente en `error` o `close`, que no llegan si el proceso sobrevive. `cmdIntegrar` espera esa promesa en la línea 642 mientras conserva `l9`. En Windows `matarArbol` usa `taskkill /F`, por lo que este caso específico de ignorar TERM afecta a Linux.
- **Cómo reproducir:** en Linux, usar como comando de tests un `exec node <guion>` que instale un handler de SIGTERM, escriba una marca al recibirlo y mantenga abierto un intervalo. Invocar `correrTests` con un tope corto; esperar la marca y comprobar que la promesa sigue pendiente. La comprobación 15 hizo eso y recién obtuvo 124 después de enviar SIGKILL al grupo creado por ese mismo comprobador; no dejó el proceso vivo.
- **Arreglo propuesto:** usar el helper común `correr` con `timeoutMs` y `killAfterMs`, o programar una escalada equivalente con limpieza de ambos timers. Probar un hijo que ignore TERM y exigir un cierre acotado con 124 y liberación del puesto. Mantener la terminación nativa de Windows.
- **Archivos que tocaría el arreglo:** `app/electron/cli/pa/ramas.ts`, `app/tests/cli-pa-ramas.test.ts`.

## Zonas que no llegué a mirar

- No se ejecutaron binarios de proveedores, modelos ni workers; el caso de error recuperable de ChatGPT necesita un stream real para subir su confianza.
- No se probó Windows nativo, su instalador ni los permisos de junctions/hardlinks. Se compararon los resolvedores que usa cada flujo y se siguieron los llamados compartidos.
- No se completó una revisión exhaustiva de `objetivo.ts`, medición de costos, `rinde.ts`, limpieza/archivo, extracción de transcripts ni las variantes completas de cuentas y fallback.
- No se midieron carreras reales entre procesos con sockets: el sandbox no permitió abrirlos. El caso de padre muerto se reprodujo con el candado libre, que es precisamente su estado al morir el dueño.
- No se corrieron builds ni la suite completa, por el alcance de esta auditoría. Los comandos de prueba se limitaron a los comprobadores temporales y a Git sobre repositorios descartables.
