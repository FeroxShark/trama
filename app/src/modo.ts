// En qué modo abrió la app. El main lo pasa en la query (`?guion=barra`), así
// se sabe de forma síncrona antes del primer render: nada de parpadeos.

const q = new URLSearchParams(location.search);

const CAPTURAS = [
  "normal",
  "hover",
  // La cabecera con el uso del plan en sus tres casos: todo, el 5 h sin hora de reinicio y ningún límite sabido,
  // con los dos tips abiertos (el panel de contexto tiene las suyas: contexto-panel*).
  "uso",
  "uso-sin-hora",
  "uso-sin-dato",
  // El menú del perfil de reparto en la barra de cupos (src/barra/PerfilRiel.tsx), abierto.
  "perfil-riel",
  "colapsado",
  "cerrados",
  "modelo",
  "esfuerzo",
  "trabajando",
  "oculta",
  "vacio",
  // La vista de hilo y los líderes.
  "buscar",
  "lider",
  "lider-terminal",
  // Un chat que se sigue desde el celular (Remote Control): sólo lectura, con la marca y la línea de arriba de la caja.
  "lider-celular",
  // Un líder que mataron, con Retomar (`HILOS_VARIANTE=no`: no se pudo).
  "lider-muerto",
  // Lo mismo con un líder de Trama al que mataron su `claude` (era de la app, no de una terminal): Murió + Retomar, sin caja.
  "lider-app-muerto",
  "lider-nuevo",
  // Un modelo local elegido: sus niveles de esfuerzo (`local-esfuerzo`) y el detalle del contexto con la cuenta de la VRAM (`local-ctx`; `HILOS_VARIANTE=error` deja a Probar con el motivo; `HILOS_VARIANTE=vram` lo deja sin lugar, con ComfyUI y Handy por liberar).
  "local-esfuerzo",
  "local-ctx",
  // El indicador y los avisos del chat de un líder, y la confirmación de su Settle.
  "lider-trabajando",
  // El techo de la caja (src/hilo/Techo.tsx): `HILOS_VARIANTE=nada|una|tres|tres-abierto|espera|fondo` (una sola cosa; el líder, dos workers y una tarea de fondo; lo mismo con un mensaje en espera).
  "lider-techo",
  // El chat mientras el modelo trabaja, arriba de la caja (src/hilo/LogoTrabaja.tsx), con datos inventados (hilo/logo-trabaja-muestra.tsx):
  // `HILOS_VARIANTE=pensando|leyendo|escribiendo|corriendo|buscando|mirando|delegando|esperando|termino`, a la que se le suman con guiones
  // `vacio` (sin datos), `muchos` (seis workers o páginas), `abierto` («Ver más»), `plegado`, `junto` (con dos workers, una tarea de fondo y
  // un mensaje en espera), `gemini` o `gpt` (otro logo), `vuelve` (venía escribiendo) y `rafaga` (diez estados en 2 s).
  "lider-trabaja",
  "lider-avisos",
  "lider-plan",
  // `HILOS_VARIANTE=grok`: el mismo pedido en un chat de Grok (con `modelo`, el selector con Grok conectado; `grok-sin`, sin conectar).
  "lider-permiso",
  // Tarjeta de pedido de sudo sobre la caja del líder (`HILOS_VARIANTE=error` muestra clave incorrecta; `=editado` marca el comando editado; `=desconocido`, un pedido que no salió de ningún líder; `=leido` después de «Ya lo leí»; `=largo` varias líneas; `=guion` corre un archivo; `=temporal` sólo para copiar; `=parecidas` una letra de otro alfabeto; `=espacios` una barra invertida que no une las líneas; `=generado` código que sale de otro comando; `=trabado` sudo no aceptó la contraseña; `=sin-respuesta` no se sabe si corrió).
  "lider-sudo",
  // «Esperan sudo»: la lista con los pedidos de todos los líderes y los comandos del tablero (`HILOS_VARIANTE=tanda` a mitad de la tanda; `=frenado` tras dos contraseñas malas; `=trabado` sudo no aceptó la contraseña; `=windows` sólo para copiar; `=raros` lo que no se puede aprobar; `=guion` varias líneas, un guion y uno de una carpeta temporal; `=listo` todo resuelto).
  "sudo-cola",
  "lider-preguntas",
  // Dos tandas de cuatro preguntas largas a la vez: una sola a la vista, "1 de 2", el cuerpo scrollea y Enviar queda fijo.
  "lider-preguntas-dos",
  // El menú de "/" abierto; `HILOS_VARIANTE=agy`: el de un líder de agy (marcas "Anthropic only" / "Google only").
  "lider-comandos",
  // El panel de /mcp (Conectores) abierto debajo de la caja; `HILOS_VARIANTE=mcp-vacio`: sin conectores apagados ni propios.
  "lider-mcp",
  // Dictar: el botón del micrófono en la caja; `HILOS_VARIANTE=grabando` (contador), `transcribiendo`, `error` (Reintentar y Descartar) e `inseguro` (apagado, por http).
  "lider-dictado",
  "programar",
  "settle-confirmar",
  // El árbol líder → workers con los pliegues abiertos.
  "arbol",
  "aviso",
  "lider-aviso-cambio",
  // Los paneles del pie.
  // Privado abre un chat de ejemplo (HILOS_VARIANTE=bloqueado: pide la frase; =crear: alta de la bóveda).
  "privado",
  "ajustes",
  "ajustes-tema",
  "ramas",
  "ramas-confirmar",
  "ramas-analista",
  // Ramas con la limpieza de worktrees y ramas viejos abierta (el mismo bloque de Ajustes > Proyectos).
  "ramas-limpieza",
  // Una rama que chocó con main (80): su fila ofrece Actualizar; el paso previo de lanzarlo (modelo, esfuerzo, texto), y con el error de pa.
  "ramas-conflicto",
  "ramas-lanzar",
  "ramas-lanzar-error",
  "estadisticas",
  "registro",
  "estadisticas-30",
  // Estadísticas con el peso de arrancar ya medido ("Medir exacto"), en lugar del estimado.
  "estadisticas-medido",
  // Estadísticas sin ninguna corrida todavía (no hay medicion.tsv): el estado vacío, sin error ni botón.
  "estadisticas-vacia",
  // El cartelito de muertes de workers en el pie (se va solo a los pocos segundos); `HILOS_VARIANTE=varias`: tres juntas, un solo cartel.
  "avisos-muerte",
  // El aviso de Claude Code nuevo en el pie, cerrado y abierto.
  "claude",
  "claude-abierto",
  "claude-actualizado",
  // El aviso de "hay una Trama nueva" (release de GitHub) en el pie: cerrado, abierto y con cambios sin commitear en el checkout.
  "trama",
  "trama-abierto",
  // Actualizar en la computadora: la espera a un chat y el error.
  "trama-esperando",
  "trama-error",
  "trama-sucio",
  // El globito desde el celular, pidiendo la contraseña de la PC (`HILOS_VARIANTE=mal`: la que se mandó era incorrecta).
  "trama-clave",
  // Lo mismo con trabajo en curso (Actualizar cuando terminen / ya) y con la Trama nueva ya instalada.
  "trama-ocupado",
  "trama-instalada",
  // Trama instalándose, el aviso abierto con el avance en cada paso («Compilando · paso 2 de 4», cuánto lleva); `-lento`: un paso sin línea nueva hace más de 3 minutos.
  "instalando-bajando",
  "instalando-compilando",
  "instalando-motor",
  "instalando-ventana",
  "instalando-lento",
  // Las novedades de la versión recién instalada en el pie: cerrada y abierta (`HILOS_VARIANTE=abierto`).
  "novedades",
  // «Qué cambió» abierta (src/novedades); `HILOS_VARIANTE=paso3` abre en esa lámina.
  "que-cambio",
  // "Falta configurar" en el pie (Handy y Ollama por instalar), cerrada y abierta.
  "setup",
  "setup-abierto",
  // Lo terminado escondido: un líder con su "N terminados" desplegado.
  "ocultos",
  // Un líder de terminal de tres vivos y ocho terminados: la línea "N terminados" plegada.
  "terminados",
  // El anillo de contexto de la caja del líder: 30, 75 y 95 %, y su detalle abierto.
  "contexto-30",
  "contexto-75",
  "contexto-95",
  "contexto-abierto",
  // Lo de sistema en la conversación, en un líder y en un worker; `HILOS_VARIANTE=ocho`: la tanda de avisos con ocho workers (dos decisiones, una falla, cinco terminados).
  "lider-sistema",
  // Las tarjetas «Te dejé esto en el tablero» del chat: una que dejó el líder y las de un worker suyo; `HILOS_VARIANTE=respondida` | `cerrada` cambia su estado, `muchas` suma más de las que caben. `fotos` | `fotos-paradas` | `foto-unica` | `foto-falta` | `foto-sin`: una pregunta con fotos (también en `tablero-nuevo-proyecto`).
  "lider-tablero-dejado",
  // «Cómo va» (src/hilo/EstadoChat.tsx): la tira de los workers que el líder espera (`HILOS_VARIANTE=uno|doce|largo`) y la tarjeta, abierta a mano o al
  // volver (`abierta`, o `vuelta`: la marca en su botón; solas o con `-uno`, `-doce`, `-largo`, `-vacio` y `-numeros`).
  "lider-estado",
  // «Seguir en un chat limpio» (src/hilo/ChatLimpio.tsx): la oferta debajo de la caja; `HILOS_VARIANTE=nuevo` el chat que se abrió, `viejo` el de antes con su enlace.
  "lider-limpio",
  // Seguir la conversación con un modelo de otro motor: la raya en el historial; variante `menu` el selector con todas las columnas, `confirmar` la nota para confirmar.
  "lider-cambio-motor",
  "cuenta-lider",
  "sistema",
  // Lo que hizo el modelo, herramienta por herramienta (Bash y Edit abiertos), compactar y el relevo del líder.
  "herramientas",
  // La conversación de un worker con el final de lo que devolvió cada herramienta, plegado bajo su línea.
  "herramientas-resultados",
  "lider-compactando",
  // Un líder con subagentes: dos corriendo, uno terminado con su informe y uno que falló.
  "subagentes",
  // Un worker y un líder de terminal compactando: la fila y el chat (`HILOS_VARIANTE=lider`: la vista del líder).
  "compactando",
  "lider-relevo",
  // El segundo nivel del menú de "/" (/output-style con sus valores).
  "lider-valores",
  // Imágenes en el globo y en la caja.
  "lider-imagenes",
  "lider-cache",
  // Caché vencida con opción de compactar antes con un modelo más barato (+ selector del modelo barato).
  "lider-cache-compactar",
  // Nota para no perder al compactar: tarjeta plegada + divisor con "con nota" y "Ver la nota".
  "lider-nota-compactar",
  // Un pedido propio abierto para editar: el campo con sus capturas y su archivo.
  "lider-editar",
  // La tarjeta del revisor de un plan (el mensaje con la marca `[[revision-de-plan …]]`; `lider-plan` + `HILOS_VARIANTE=revisar` deja abierto el selector del revisor).
  "lider-revision",
  // «Revisar con otro modelo» en vivo: el modal con el progreso del revisor (`lider-revision-vivo`), el selector con Google sin sesión (`lider-revision-sin-sesion`) y la tarjeta «Revisando con…» en el chat con el modal cerrado (`lider-revision-chat`).
  "lider-revision-vivo",
  "lider-revision-sin-sesion",
  "lider-revision-chat",
  // El debate entre modelos con la mesa de columnas: en vivo, ronda 2 de 2 (`lider-debate`; `HILOS_VARIANTE=tres` con tres modelos) y «Qué se acordó» junto al plan al terminar (`lider-debate-acuerdo`).
  "lider-debate",
  "lider-debate-acuerdo",
  // El punto de control de un turno del líder (HILOS_VARIANTE=abierto: la lista con el primer diff; =confirmar: el diálogo de volver atrás).
  "lider-puntos",
  // La tarjeta «Cupo bajo» del cierre por cupo en el chat de un líder (HILOS_VARIANTE: `cerrando` = el turno sigue; `cerrada` = ya cerró, con «Retomar solo» prendido; `apagado` = cerrada con el interruptor apagado). `ajustes-cierre`: Ajustes > Plan y cupos con el bloque «Cierre ordenado» a la vista. `ajustes-sin-contestar`: Ajustes > General con las filas del aviso al celular a la vista.
  "lider-cierre",
  "ajustes-cierre",
  "ajustes-sin-contestar",
  // Ajustes > General con el «Historial de sudo» a la vista (`HILOS_VARIANTE=vacio`: el panel prendido y sin pedidos; `=trabado`: con «Destrabar»).
  "ajustes-sudo",
  // Tablas del markdown en la respuesta de un líder.
  "lider-tabla",
  // Cada forma del texto de un mensaje, y lo que no tiene espacios (`HILOS_VARIANTE=pegado`).
  "lider-formato",
  // Respuestas finales muy largas: enteras las que terminan en una pregunta o traen un comando para copiar, recortada con «Ver todo» la última.
  "lider-larga",
  // Tablas y bloques de código adentro de listas numeradas y con viñetas, anidadas; `HILOS_VARIANTE=numeros`: números de tres y cuatro cifras.
  "lider-listas",
  // El botón del hover en las filas de los líderes: Archivar (quieto) y Cerrar líder (respondiendo).
  "lider-hover",
  // El razonamiento del líder en el chat: plegado en cada turno ("Pensó"); `HILOS_VARIANTE=abierto` abre uno y `=vivo` lo deja llegando, con "Pensando…" abierto.
  "lider-pensando",
  // Un turno del líder con textos intermedios entre las herramientas: cada texto queda en la conversación, en orden (el modo celular se mira con TAM chico).
  "lider-intermedios",
  // El hilo de pasos de un turno (src/hilo/HiloPasos.tsx): `HILOS_VARIANTE=<cuántos>` (5 de fábrica) corriendo, con la escena
  // debajo; con `-terminado` el turno cerrado (un renglón) y con `-abierto` la lista entera.
  "lider-pasos",
  // Lo que se integró de los workers, entre los mensajes: tres juntos, uno solo y uno revertido; `HILOS_VARIANTE=abierto` abre los juntos.
  "lider-registro",
  // Mensajes en cola: la solapa arriba de la caja. `HILOS_VARIANTE=`: tres (default) | uno | largo (un mensaje, comando de 3 m) | largo-tres | fallo | camino | aviso | visor (la imagen ampliada) | muchos.
  "lider-cola",
  // Rutas (carpeta y .html) nombradas en un mensaje del asistente, tocables en su lugar.
  "chat-rutas",
  // Tarjetas de archivos (imágenes con miniatura y visor propio) debajo de un mensaje.
  "chat-archivos",
  // Visor propio de imagen abierto con barra de datos, acciones, zoom y arrastre.
  "visor-imagen",
  // El visor con una imagen muy vertical (800 × 3000): abre llenando el ancho, desde arriba.
  "visor-imagen-alta",
  // El visor con el menú del clic derecho abierto.
  "visor-imagen-menu",
  // Un líder de Gemini a mitad de un turno: su último paso de razonamiento en la tarjeta y cada comando con su estado.
  "lider-gemini",
  // Te espera: un líder de terminal que terminó y el de la app (abierto) que pide un permiso; fila y cabecera con la marca en ámbar.
  "te-espera",
  // La lista de líderes con lo que pide atención: un worker que falló, una decisión, un líder que espera y workers corriendo (rediseño 0.4); `-300` abre la barra a 300 px; `HILOS_VARIANTE=resuelto`, todo ya resuelto (sin chips).
  "atencion",
  // La barra con mucho encima: varios líderes, trabajo en curso, lo que pide atención y 37 terminados plegados; `HILOS_VARIANTE=calma`, sin nada corriendo.
  "riel-pulido",
  // El tablero de pendientes: el kanban, el detalle de una tarjeta y la vista Proyectos.
  "tablero",
  "tablero-detalle",
  "tablero-proyectos",
  // Iniciar tareas del tablero: la confirmación con tres marcadas de dos proyectos.
  "tablero-iniciar",
  // Los items pospuestos con su lista abierta y "Traer de vuelta".
  "tablero-pospuestos",
  // El aviso "Lecciones por podar" del tablero (variante `editor`: el editor de lecciones.md abierto).
  "tablero-lecciones",
  // El tablero junto de las máquinas: items de la otra con su nombre al lado del número y el aviso de una máquina sin conexión.
  "tablero-maquinas",
  // El tablero sin vista todavía (no hay tablero): el cuadro para anotar el primero y lo que es el tablero.
  "tablero-vacio",
  // El cartel "Hay una actualización disponible" arriba del pie, esperando a un líder y a su worker, y con eso sin eventos hace 20 min: "Reiniciar igual".
  "actualizacion",
  "actualizacion-espera",
  "actualizacion-colgado",
  // "PC apagada · Prender" en la trama de la otra máquina: apagada, "Prendiendo…" y prendida con Abrir.
  "pc-apagada",
  "pc-prendiendo",
  "pc-prendida",
  // El cartel "Reconectando con la PC…" (sólo se ve por la tailnet).
  "conexion",
  // El cartel de un error al pintar, en vez de la ventana en blanco (src/ErrorBoundary.ts).
  "error",
  // Nada miente mientras carga: un worker recién lanzado ("Arrancando…"), la conversación mientras se lee
  // (`HILOS_VARIANTE=lider`: la de un líder) y uno frenado a propósito, sin rojo.
  "arrancando",
  "leyendo",
  // Un worker en cola (con su tarea, bajo su líder, "En cola · motivo", sin spinner) y otro que murió sin arrancar.
  "worker-en-cola",
  "frenado",
  // El tablero nuevo (Te esperan), con pendientes de fixture: la lista de proyectos, uno abierto con respuestas y el chat del líder con el mensaje armado
  // (`HILOS_VARIANTE=parados` despliega los parados, `abajo` baja hasta las pruebas, `mandadas` baja y despliega Mandadas, `todo` abre la pestaña Todo).
  "tablero-nuevo",
  "tablero-nuevo-proyecto",
  "tablero-nuevo-chat",
  // "Responder y avisar" en las preguntas de atlas ya contestadas: a un líder (su terminal), a elegir entre dos (el que originó la pregunta y el de la carpeta)
  // (`HILOS_VARIANTE=elegir` abre el selector, `sin` abre baliza, sin ningún líder: ni botón).
  "tablero-nuevo-avisar",
  // «Limpiar» del Tablero: el diálogo abierto con lo desactualizado sugerido y marcado (proyecto retirado, rama integrada, prueba vieja).
  "tablero-nuevo-limpiar",
  // «Repasar» del Tablero: las ideas viejas, con un grupo de parecidas. `HILOS_VARIANTE=tiradas` la lista de lo tirado, `vacio` sin nada para
  // repasar, `deshacer` recién contestada una, con su Deshacer al pie (y con `HILOS_FALLA=tablero`, la que no se pudo guardar).
  "tablero-nuevo-repasar",
  // El teclado: el anillo de foco en una fila de la barra y en un control de la caja del líder, y la lista de atajos (`?`).
  "foco-barra",
  "foco-caja",
  "atajos",
  // Cerrar del todo (Ctrl+Q, la bandeja): la pregunta con sus dos salidas y, con líderes respondiendo, la confirmación.
  "salir",
  "salir-ocupados",
  // El panel de contexto a la derecha de un líder abierto, con sus 3 workers; a 800 px (ancho intermedio) ocupa el lugar de la conversación.
  // `-cat`: una categoría del líder y del primer worker abiertas; `-skills`: el catálogo de skills (`HILOS_VARIANTE=buscar`: con una búsqueda).
  // El panel «Misión» (`HILOS_VARIANTE=contexto`: con el contexto desplegado; `privado` lo muestra en Privado).
  "mision",
  "contexto-panel",
  "contexto-panel-cat",
  "contexto-panel-ayuda",
  "contexto-panel-skills",
  "contexto-panel-previa",
  // `-sub`: la lista de Subagentes del líder (2 inventados) con el primero abierto: su gasto y el desglose de su contexto.
  "contexto-panel-sub",
  // `-auditoria`: la vista previa con «Revisar con IA» ya hecha (los cuatro tipos de hallazgo, uno aplicado y uno que cambió); `-prefacio-codex`: el panel de un líder de Codex
  // (fuente «prefacio»: las partes de lo que Trama le manda al arrancar, una con lo recortado). Los dos con `HILOS_VARIANTE=angosto`: el panel acoplado a la izquierda (320 px).
  "contexto-auditoria",
  "contexto-prefacio-codex",
  // Contexto acoplado a la izquierda bajo Chats (320 px) y en la zona de abajo (> 640 px, dos columnas).
  "contexto-angosto",
  "contexto-abajo",
  // "De Claude Code (N)": la sección plegable de atlas abierta, con el buscador y las conversaciones (con una de carpeta que ya no existe y una de otra cuenta).
  "claude-code",
  // El orden de la barra: a mitad de un arrastre (lo que se lleva apagado, la línea donde cae) y el menú de una carpeta con Subir / Bajar / Orden por defecto.
  "orden-arrastrando",
  "orden-menu",
  // El orden por prioridad, el de fábrica (`Orden.prioridad`): te necesita, caché vivo y el resto por actividad.
  "orden-prioridad",
  // La lista con el orden «Por proyecto» puesto; con `HILOS_VARIANTE=real`, abierta como la `normal`.
  "proyectos",
  // "Activas": la sección de arriba con líderes calientes de tres proyectos (te necesita, responde, workers vivos, caché caliente) y los fríos en su proyecto, con los proyectos calientes arriba.
  // `HILOS_VARIANTE=plegada` la deja plegada; `fijo` apaga la sección (cada líder en su proyecto).
  "activas",
  // Cuatro líderes con el caché de Claude caliente: cada fila con su rayito, sin tira ni duplicados arriba de la lista.
  "calientes",
  // La lista del teléfono (`CELU=412x915`) con seis chats, sus workers (uno en cola) y dos máquinas: `HILOS_VARIANTE=claro|chat|mision|pregunta`, `memoria` y `fria`, todo quieto (datos/fixtures-celular.ts).
  "lista-celular",
  // «Mientras dormías», la pila de tarjetas al volver (src/hilo/dormias/): `HILOS_VARIANTE=0|1|3` preguntas (la primera, con dos fotos paradas),
  // con `-tarde` si no fue de noche y `-pastilla` si ya se cerró (datos/fixtures-dormias.ts).
  "dormias",
  // "Mover a proyecto…" de un líder, con la lista larga: el buscador, Automático aparte, el marcado y el dónde está ahora.
  "mover-menu",
  // Trama en dos máquinas: con la otra máquina conectada, la barra con su líder y sus workers y el ícono de máquina en cada líder;
  // abierto el líder de la otra máquina (el ícono y el nombre en la cabecera); con la otra máquina sin conexión (sus filas no están y la barra lo dice); y con
  // la otra máquina en otra versión ("sólo lectura"). Con una sola máquina nada de esto aparece: las demás capturas no cambian.
  "maquinas",
  "maquinas-lider",
  "maquinas-caida",
  "maquinas-version",
  // La caja de un líder nuevo con el selector de máquina abierto: con la otra máquina conectada, y sin conexión (se ve, dice por qué y no se elige).
  "maquinas-selector",
  "maquinas-selector-caida",
  // La caja de un líder nuevo con el campo "Carpeta" abierto y una ruta puesta.
  "lider-nuevo-carpeta",
  // La caja de un líder nuevo con un pedido que nombra un proyecto: la carpeta de ese proyecto arranca sola, con el "automático" (#1877).
  "lider-nuevo-proyecto",
  // El cartel "Actualizando Trama…" en cada paso: 1 y 2 son de la ventana que se va (con velo, se ve la app detrás), 3 y 4 de la que llega.
  "actualizando-1",
  "actualizando-2",
  "actualizando-3",
  "actualizando-4",
  // La vista de un worker con pasos (src/hilo/Worker.tsx): uno que terminó y uno que sigue corriendo `npm test`.
  "worker-vista",
  "worker-vista-vivo",
  // La vista de un worker con una corrida entera (pensamientos, grupos, ediciones, un commit); `HILOS_VARIANTE=trabajando` (default), `trabado`, `termino` o `fallo`.
  "worker-vista-hilo",
  // Un worker de Windows con rutas largas y líneas de 200 caracteres, con el panel de contexto abierto a la derecha (la columna central, sin cortarse).
  "worker-vista-rutas",
  // La vista grande de un subagente (src/hilo/Subagente.tsx): el que corre `npm test`; `HILOS_VARIANTE=terminado`, el que terminó.
  "subagente-vista",
  // La bienvenida del primer arranque (src/paneles/Bienvenida.tsx); `HILOS_VARIANTE=<paso>` abre en ese paso; `automatico-key` (key puesta con 187 modelos) y `automatico-mala` (key puesta que Artificial Analysis rechaza) abren «Modelos automáticos».
  "bienvenida",
  // Las otras máquinas (src/paneles/Maquinas.tsx), el diálogo desde Ajustes > General.
  "maquinas-config",
  // Las guías de pantalla (src/guia): `guia-<id>` muestra esa guía en su pantalla; `HILOS_VARIANTE=nuevo`, como si ya hubiera visto la anterior (sólo lo nuevo, con su marca).
  "guia-principal",
  "guia-lider",
  "guia-caja",
  "guia-worker",
  "guia-modelo",
  "guia-ajustes",
  "guia-ajustes-general",
  "guia-ajustes-modelos",
  "guia-ajustes-cupos",
  "guia-ajustes-proyectos",
  "guia-ajustes-guia",
  "guia-ramas",
  "guia-ramas-analisis",
  "guia-estadisticas",
  "guia-tablero",
  // «Borrar proyecto…» abierto para atlas (`HILOS_VARIANTE=vivos`: se niega por trabajo en marcha; `papelera`: con la papelera tildada, la ruta y el aviso de git).
  "borrar-proyecto",
  // «Historial de chats»: la ventana con los archivados y cerrados de atlas, cauce y brote (`HILOS_VARIANTE=borrar`: con la burbuja de borrar pegada a la papelera del primero).
  "historial",
  // «Reportar un bug» (el bicho del pie de la barra): el diálogo abierto; `HILOS_VARIANTE=reporte-falla` con el error al armarlo.
  "reporte",
  // Las barras lisas de cupo (src/ui/BarraCupo.tsx) solas: 20 %, 85 %, 100 % y sin dato, en las variantes normal y compacta (`HILOS_TEMA=claro`, en claro).
  "barra-cupo-demo",
  // Las piezas de apoyo visual (src/ui/apoyo.tsx) solas: anillos, pastillas y un ⓘ con su ayuda abierta.
  "apoyo-demo",
  // Los paneles acoplables solos en pantalla de demostración (acomodo de fábrica y con paneles movidos).
  "acople-demo",
  "acople-demo-movido",
  "acople-app",
  "acople-app-movido",
  // La columna derecha plegada: «Misión» (cerrada, con su indicador), «Cupo» y «Tablero» (`HILOS_VARIANTE=abierta`, sin cerrar «Misión»).
  "acople-app-tira",
  "acople-cupo",
  // El panel acoplable «Tablero» abierto, con las preguntas, las esperas y los pendientes del proyecto del chat (`HILOS_VARIANTE=vacio` sin nada).
  "acople-tablero",
  "acople-angosto",
  "acople-angosto-cajon",
  // El Recorrido (src/recorrido) con datos inventados: `HILOS_VARIANTE=respuesta` (escribiendo en Otro) | `destino` (los dos caminos abiertos) | `al-dia`.
  "recorrido",
  // El logo que se hace cerebro (src/hilo/cerebro/CerebroDemo.tsx): todos los logos en los tres tamaños. `HILOS_VARIANTE=piensa` los deja
  // pensando; `veinte`, veinte mini pensando a la vez (scripts/prueba-cerebro.mjs).
  "cerebro-demo",
] as const;

export type Captura = (typeof CAPTURAS)[number];

const captura = q.get("captura");
const guion = q.get("guion");
// `HILOS_VARIANTE=real`: datos con la forma de una barra muy usada (src/datos/fixtures-real.ts).
// Con `lider-trabajando`, `real-pensando` / `real-leyendo` / `real-editando` conservan el mismo marco real y fijan la acción de la línea viva.
const vReal = q.get("variante");
const realAccion =
  captura === "lider-trabajando" && (vReal === "real-pensando" || vReal === "real-leyendo" || vReal === "real-editando")
    ? (vReal.slice(5) as "pensando" | "leyendo" | "editando")
    : null;
// `real-abierto-<bloque>[+<bloque>]`: la captura de Misión con esos bloques abiertos a mano (`tareas+contexto` abre dos).
const vTarjeta = /^(real-)?abierto-([a-z]+(?:\+[a-z]+)*)$/.exec(vReal ?? "");
const real =
  (vReal === "real" || (captura === "lider-trabajando" && vReal === "borrador-largo") || realAccion !== null || vTarjeta?.[1] !== undefined) &&
  (captura === "normal" || captura === "proyectos" || captura === "calientes" || captura === "mision" || captura === "lider-cola" || captura === "lider-trabajando" || captura === "lider-preguntas");

// `boceto` (capturas `calientes` y `mision`): los datos del boceto de la ventana de la computadora (src/datos/fixtures-boceto.ts).
const boceto = vReal === "boceto" && (captura === "calientes" || captura === "mision");

export const MODO = {
  boceto,
  /**
   * `b0`: la pantalla de prueba de B0. `barra`: la barra corriendo su guion de
   * medición. `paneles`: lo mismo con los paneles del pie (src/paneles/guion.ts).
   */
  guion: guion === "b0" || guion === "barra" || guion === "paneles" ? guion : null,
  /** Captura `proyectos`: la barra con el orden «Por proyecto» (con datos reales, `captura` ya es `lider`). */
  porProyecto: captura === "proyectos",
  /** Estado forzado para las capturas (sin mouse ni teclado). */
  // La `normal` real es `lider` por dentro: abre el chat caliente. El PNG sigue llamándose `normal` (lo nombra scripts/captura.sh).
  captura: (CAPTURAS as readonly string[]).includes(captura ?? "") ? ((real && (captura === "normal" || captura === "proyectos") ? "lider" : captura) as Captura) : null,
  real,
  realAccion,
  /** La captura se puede manejar (clic, teclas): la ventana de `pantalla` (#1869). Una captura común es sólo una foto y no deja tocar nada. */
  interactivo: q.has("interactivo"),
  /** El reloj quieto de las capturas comparadas (`?ahora=`, src/reloj-fijo.ts): sin fase en lo que late. */
  quieto: q.has("ahora"),
  falla: q.get("falla"),
  /** El renderer murió varias veces seguidas y el main dejó sólo el cartel: el detalle de la muerte (electron/main.ts). */
  cartel: q.get("cartel"),
  /**
   * Una variante de la captura (`HILOS_VARIANTE`): `modelo` abre el selector de
   * modelo de Ajustes (`fuente` y `mono`, los de las fuentes); `asistente` llena Nuevo líder
   * con el prompt del asistente de Ramas; `sin-uso`, los límites sin dato; `error` (con `ajustes` o
   * `estadisticas`), el panel que no cargó con su Reintentar (`error-historial`: sólo el registro histórico,
   * que queda debajo de lo que se ve sin scrollear: lo mira scripts/prueba-paneles.mjs).
   * Con `ajustes`: `celular` deja a la vista el acceso desde el celular (prendido, con la dirección y el QR); `prendiendo` el mismo
   * apagado con el motor contestando a un prender ("Prendiendo…"); `editando` lo que se cambió sin guardar
   * (plan, red de seguridad, con Guardar y Cancelar a mano) y `editando-mal` lo que no vale
   * (red de 50 tokens, puerto 80, una dirección en vez de un dispositivo), con su motivo en línea.
   * Modelos y proveedores (`AjustesModelos.tsx`): `mdl` deja a la vista la sección con un archivo de muestra, `mdl-auto` el dibujo del equipo con Automático (`-elegir` el elegidor de Diseño abierto, `-solo` «Hacelo vos», `-otra` con una orquestación propia encontrada, `-reglas` las reglas abiertas, `-cel` desde el celular), `mdl-agregar` con el
   * panel de Ollama en otra dirección abierto, `mdl-lider` con el elegidor del chat abierto, `mdl-bajando` con un modelo bajándose a mitad,
   * `mdl-sinollama` con Ollama sin instalar (distro, GPU y el comando para copiar), `mdl-apagado` instalado pero apagado, `mdl-sugeridos` andando con los modelos sugeridos a la vista, `mdl-servidores` lo que se detecta en la máquina (llama.cpp, LM Studio, vLLM, Ollama), `mdl-prender` con el aviso de prender un modelo abierto `mdl-guias` las guías de instalación y `mdl-win` lo mismo visto desde Windows, `mdl-tope` con el aviso de un tope de Claude cruzado, `mdl-compactar` con «Contexto antes de compactar» y «Destrabar» a la vista (`mdl-compactar-pisado` con una variable que manda sobre el tope, `-apagado` con la compactación apagada, `-sin` sin poder medir, `-midiendo` esperando, `-igual` los líderes con el tope de los workers, `-limpio` hasta los interruptores de los chats largos), `mdl-wk` la tabla «Modelos para workers» (`mdl-wk-todo` con todos los grupos abiertos, `mdl-wk-sin` sin la lista del reparto, `mdl-wk-cargando` con la tabla todavía cargando: se ve su esqueleto y el resto del panel ya listo; `mdl-wk-sin-planes` sin datos de Priors; `mdl-efectivo-tarda` con «Hoy elegiría» todavía en espera; `mdl-curva` el gráfico «Qué modelo conviene», `mdl-curva-tabla` su tabla, `mdl-curva-tip` con un tooltip abierto, `mdl-curva-viejo` con datos sin actualizar y `mdl-curva-vacio` sin datos) y `sinmdl` sin archivo (lo de hoy).
   * `cargando`: Modelos y Celular no reciben respuesta nunca: se ve su esqueleto (`PanelCargando.tsx`); `cargando-dsh` lo mismo con DeepSeek Harness (Modelos sí carga: el de dsh nace adentro de su sección).
   * OpenCode (`AjustesOpencode.tsx`): `oc-sin` sin instalar, `oc-sin-login` instalado sin sesión, `oc-go` con el plan Go prendido (y la tarjeta de topes en Plan y cupos).
   * Conectores como tienda (`AjustesConectores.tsx` y `Tienda*.tsx`): `mcp` deja a la vista los conectores de Claude Code y los propios, `mcp-vacio` sin nada conectado; `plugins` el catálogo de plugins y `plugins-vacio` con los oficiales sin agregar. Descubrir: `descubrir` con skills y conectores de muestra, `descubrir-vacio` sin catálogo bajado, `descubrir-falla` donde el registro MCP no contesta; `tienda-detalle` abre el detalle de una tarjeta y `tienda-categoria` una categoría de plugins.
   * NVIDIA NIM (`AjustesNvidia.tsx`, en Ajustes > OpenCode): `nim` con la clave guardada y dos modelos prendidos, `nim-falla` donde Probar falla; sin variante, sin clave. `cupos-nim`: Plan y cupos con la tarjeta y la fila de la barra con 25 de 40 pedidos. `cupos-planes`: Plan y cupos con «Tu plan en cada suscripción» y el crédito de Priors a la vista.
   * DeepSeek Harness (`AjustesDsh.tsx`): `dsh` instalado y con la key de OpenCode guardada, `dsh-sin` sin instalar y sin keys, `dsh-falla` donde Instalar falla y DeepSeek rechaza su key; `dsh-menu` (con `modelo`) el selector con los modelos de dsh.
   */
  variante: real && vReal !== "borrador-largo" ? "real" : vReal,
  tarjeta: vTarjeta?.[2] ?? null,
  /** Fixtures de Estadísticas con pocos datos: lo que se ve los primeros días (`HILOS_POCOS=1`). */
  pocos: q.has("pocos"),
  /** Capturas y mediciones no recuerdan nada entre corridas (ni ancho, ni colapsados, ni leídos). */
  datosFijos: captura !== null || guion !== null,
  /**
   * Datos falsos en vez de `pa`. Lo decide el main (`HILOS_FIXTURES`; sin ella,
   * fixtures en bench y captura). Sin main (Vite en un navegador), fixtures.
   */
  fixtures: q.has("fixtures") ? q.get("fixtures") !== "0" : true,
  /** La vista de la barra al abrir (preferencias.json): todo o sólo líderes. */
  /** El panel de contexto (a la derecha) a la vista al abrir (preferencias.json); sin nada guardado, oculto. */
  consumo: q.get("consumo") === "1" || real || captura === "mision" || (captura?.startsWith("contexto") ?? false) || (captura?.startsWith("acople-app") ?? false) || captura === "acople-cupo" || captura === "acople-tablero" || (captura?.startsWith("acople-angosto") ?? false) || captura === "worker-vista-rutas" || captura === "privado",
  /** Cómo se llama esta máquina (lo pasa el main con datos reales): va en la ficha de cada worker. */
  maquina: q.get("maquina"),
  /** La ventana es cliente del motor (electron/ventana-cliente.ts): lo que se cae es el motor, no la PC. */
  cliente: q.get("cliente") === "1",
  /** Esta ventana nace de un reinicio por un build nuevo: el cartel "Actualizando Trama…" desde el primer cuadro (src/actualizando.ts). */
  actualizando: q.get("actualizando") === "1",
  /** Volvió a la vista después de cambiar de versión (electron/mostrar.ts): el aviso corto de Portero. */
  actualizada: q.get("actualizada") === "1",
  /** El usuario del sistema (lo pasa el main con datos reales): el nombre de la carpeta del home. */
  usuario: q.get("usuario"),
};
