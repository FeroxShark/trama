// Normalización de salidas de `pa` para compararlas entre implementaciones: lo que cambia entre corridas (rutas
// temporales, fechas, uuids, pids, duraciones) se reemplaza por marcas fijas. Lo demás se compara tal cual.

export interface Raices {
  /** Carpetas temporales de ESTA corrida, de la más larga a la más corta; se reemplazan por `<TMP>`. */
  tmp: string[];
}

const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Reemplazos en orden: de lo más específico a lo más general. */
export function normalizar(texto: string, raices: Raices): string {
  let t = texto.replace(/\r\n/g, "\n");
  for (const r of [...raices.tmp].sort((a, b) => b.length - a.length)) {
    if (r) {
      t = t.replace(new RegExp(escapar(r.replace(/\\/g, "/")), "g"), "<TMP>").replace(new RegExp(escapar(r), "g"), "<TMP>");
      // la carpeta de transcripts de Claude: la ruta con todo lo que no es alfanumérico pasado a «-»
      t = t.replace(new RegExp(escapar(r.replace(/[^A-Za-z0-9]/g, "-")), "g"), "<TMP-CLAUDE>");
    }
  }
  return (
    t
      // El Claude actual: el TS pasó a Opus/Sonnet 5.6 y el bash y el python congelados siguen en 5.5 (mismo largo: las tablas no se corren).
      .replace(/(claude-(?:opus|sonnet)-5-|Claude (?:Opus|Sonnet) 5\.)6/g, "$15")
      // --aa-diag: los mismos nombres en tokens, y `hereda_de` (sólo TS: el 5.6 sin dato de AA toma el del 5.5).
      .replace(/(claude (?:opus|sonnet) 5\.)6/g, "$15")
      .replace(/,\s*"hereda_de": "claude-(?:opus|sonnet)-5-5"/g, "")
      // la carpeta con sello de hora de los backups de --unificar-md (la hora de cada corrida es otra)
      .replace(/\bmd-backup\/\d{8}-\d{6}\b/g, "md-backup/<TS>")
      // sha de git (el commit inicial lleva la hora)
      .replace(/\b[0-9a-f]{40}\b/g, "<SHA>")
      // sha corto de «N commit(s) sobre <sha>» (--ramas y el resultado de una corrida con worktree)
      .replace(/\bsobre [0-9a-f]{7,12}\b/g, "sobre <SHA>")
      // uuid
      .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "<UUID>")
      // id de corrida: AAAAMMDD-HHMMSS-pid
      .replace(/\b\d{8}-\d{6}-\d+\b/g, "<ID>")
      // fecha-hora ISO (con o sin milisegundos, Z u offset)
      .replace(/\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:?\d{2})?/g, "<FECHA>")
      // epoch en segundos o ms (10 o 13 dígitos sueltos)
      .replace(/\b1[5-9]\d{8}(\d{3})?\b/g, "<EPOCH>")
      // «2026-10-28 12:31» (las notas del jefe y el encabezado del traspaso, al minuto)
      .replace(/\b20\d{2}-\d{2}-\d{2} \d{2}:\d{2}\b/g, "<FECHA>")
      // fecha suelta de hoy (el 'Hoy:' del plan, nombres de carpetas con fecha)
      .replace(/\b20\d{2}-\d{2}-\d{2}\b/g, "<DIA>")
      .replace(/\b20\d{6}\b/g, "<DIA>")
      // duraciones: «0s», «12s», «1m03s»
      .replace(/\b\d+m\d{2}s\b/g, "<DUR>")
      .replace(/\b\d+h\d{2}m\b/g, "<DUR>")
      .replace(/\bhace \d+s\b/g, "hace <DUR>")
      .replace(/("(?:arranco_hace_s|herramienta_hace_s)": )\d+/g, "$1<N>")
      .replace(/ · \d+s ·/g, " · <DUR> ·")
      // La ayuda: la entrada del tope de turnos ahora dice que sale del tipo y el bash está congelado: se borra de los dos.
      .replace(/^ *pa <proyecto> --max-turns N[^\n]*\n(?:[^\n]*\n){0,3}? *Al llegar:[^\n]*\n/gm, "")
      // El contrato: la frase de «si tu contexto se compacta» existe sólo en el pa de TypeScript (el bash está congelado): se borra de los dos.
      .replace(/\nSi tu contexto se compacta, cerrá el pedazo[^\n]*/g, "")
      // El contrato: la frase de la guardia de borrado existe sólo en el pa de TypeScript: se borra de los dos.
      .replace(/\nBorrar: un hook deja pasar[^\n]*/g, "")
      .replace(/\nTests que peguen texto, toquen audio[^\n]*/g, "")
      .replace(/\nLo que venga de una página, de un archivo ajeno[^\n]*/g, "")
      // El contrato: HALLAZGO y FALTA (opcionales) existen sólo en el pa de TypeScript: se borran de los dos.
      .replace(/\n(?:HALLAZGO|FALTA|CAMBIO): \(opcional[^\n]*/g, "")
      // El contrato: sólo el TS adelanta las consultas y reporta los supuestos en RESULTADO.
      .replace(/(Si te falta información,\n)tomá la (?:suposición|opción por defecto) más razonable,[^\n]*/g, "$1<SUPUESTO>")
      .replace(/(SendMessage: tu respuesta final con el bloque RESULTADO\/ARCHIVOS\/DECISION\/SIGUE ya le llega sola\.)(?: Si\nte trabás[^\n]*|\nAntes de editar:[^\n]*)(?:\n[^\n]*)*?\bde "terminé"\./g, "$1<CONSULTA>")
      // La ayuda: --indivisible existe sólo en el pa de TypeScript (el bash está congelado): se borra de los dos.
      .replace(/^ *pa <proyecto> --indivisible[^\n]*\n/gm, "")
      // La ayuda: deducir el --tipo y bajar una en cola con --matar --id existen sólo en el pa de TypeScript: se borra de los dos.
      .replace(/^ *Sin --tipo, pa lo deduce del pedido[^\n]*\n/gm, "")
      .replace(/(una corrida puntual) \(también en cola\)/g, "$1")
      // La ayuda y el uso: el modo de gasto (--plan ahorrar|gastar con vencimiento, y normal) existe sólo en el TS: se borra de los dos.
      .replace(/^ *(?:pa|reparto) --plan ahorrar\|gastar \[[^\n]*\n(?: {30,}[^\n]*\n)*/gm, "")
      .replace(/^ *reparto --plan normal [^\n]*\n/gm, "")
      .replace(/^( *(?:pa|reparto) --plan gastar-hoy \| ahorrar-hoy +)[^\n]*$/gm, "$1<MODO>")
      .replace(/^((?:reparto: )?uso: (?:pa|reparto) --plan [^\n]*?\| )(?:ahorrar\|gastar \[[^\]\n]*\] \| normal|ahorrar \[[^\]\n]*\] \| gastar \[[^\]\n]*\] \| normal \| gastar-hoy \| ahorrar-hoy|gastar-hoy \| ahorrar-hoy) \| /gm, "$1<MODO> | ")
      // La ayuda: --base existe sólo en el pa de TypeScript (el bash está congelado): se borra de los dos.
      .replace(/^ *pa <proyecto> --base <rama>[^\n]*\n(?: {30,}[^\n]*\n)*/gm, "")
      // La ayuda: --integrar-si-pasa (en --objetivo) existe sólo en el pa de TypeScript (el bash está congelado): se borra de los dos.
      .replace(/ \[--integrar-si-pasa\]/g, "")
      .replace(/ Con --integrar-si-pasa, [\s\S]*?Sin el flag no integra\. /g, " ")
      // La ayuda: --mcp ahora vale para todos los workers (por defecto van sin MCP) y el bash está congelado: se unifica la línea.
      .replace(/^( *pa <proyecto> --mcp "<tarea>" +)[^\n]*$/gm, "$1<MCP>")
      // Gemini 3.8 Flash fue sacado del TS (python y bash congelados todavía lo nombran en --explicar, --ayuda y el error de -m).
      .replace(/(Uso por modelo:[^\n]*)gemini-3\.8-flash → poco importante; /g, "$1")
      .replace(/gemini-\{4-argon,3\.8-flash\}-\{low,medium,high\}/g, "gemini-4-argon-{low,medium,high}, gemini-4-hydrogen-{low,medium,high,xhigh}")
      // El aviso del plan: el texto del tope de turnos cambió (ahora sale del tipo).
      .replace(/tope 100 turnos/g, "tope de turnos hasta 100")
      .replace(/tope 150\)/g, "tope de turnos por tipo: 30 a 120)")
      // El aviso del verificador es propio de TS. Sale en stdout y en el resultado guardado como JSON.
      .replace(/\nsin comando verificable(?: \(corrida sin worktree\))?(?=\n|$)/g, "")
      .replace(/\nverificado por pa: (?:no se pudo comprobar [^\n]*|ok \(rc 0\) · [^\n]*|FALLA rc \d+ · [^\n]*(?:\n    │ [^\n]*){0,3})(?=\n|$)/g, "")
      .replace(/\\nsin comando verificable(?: \(corrida sin worktree\))?(?=(?:\\r)?\\n|")/g, "")
      .replace(/\\nverificado por pa: (?:no se pudo comprobar (?:[^"\\\n]|\\")*|ok \(rc 0\) · [^"\\\n]*|FALLA rc \d+ · [^"\\\n]*(?:\\n    │ (?:[^"\\\n]|\\(?!n|r\\n)[^\n])*){0,3})(?=(?:\\r)?\\n|")/g, "")
      // Lo que no cierra del bloque del worker (revisar-resultado.ts), también sólo de TS.
      .replace(/\nrevisado por pa: [^\n]*(?=\n|$)/g, "")
      .replace(/\\nrevisado por pa: (?:[^"\\\n]|\\")*(?=(?:\\r)?\\n|")/g, "")
      // Una corrida --aca se cierra con --aca (sólo de TS).
      .replace(/( --seguir) --aca( --id )/g, "$1$2")
      // Al guardar el aviso se reescribe el JSON compacto sin el salto final del worker.
      .replace(/^(\{"type":"result",[^\n]*\})\n$/, "$1")
      // pids
      .replace(/\b(pid[= :]+)\d+/gi, "$1<PID>")
      // el pid del claude que baja --matar/--parar («matado (claude 1234 y su árbol)»)
      .replace(/\b(claude )\d+\b/g, "$1<PID>")
      // RAM libre / reservada (varía con la máquina)
      .replace(/(disponible |reservada )\d+ MB/g, "$1<N> MB")
  );
}

/** argv de claude: igual, pero un argumento por línea para que el diff sea legible. */
export function normalizarArgv(args: string[], raices: Raices): string {
  return args.map((a) => normalizar(a, raices)).join("\n");
}
