# Lee la misma tabla que los hooks Node. Los NUL conservan los escapes de los patrones.
cargar_reglas_worker() {
  local id campo valor
  local tabla="$1/reglas-worker.json"
  [[ -r "$tabla" ]] || { echo "BLOQUEADO: faltan las reglas de los workers de Trama." >&2; return 2; }
  declare -gA reglas_worker=()
  while IFS= read -r -d '' id && IFS= read -r -d '' campo && IFS= read -r -d '' valor; do
    reglas_worker["$id.$campo"]="$valor"
  done < <(jq -j --arg motor "$2" '
    .[] | select(.motores | index($motor)) | .id as $id |
    (.patron + {mensaje, mensajeSinRuta}) | to_entries[] | select(.value | type == "string") |
    $id, "\u0000", .key, "\u0000", .value, "\u0000"
  ' "$tabla")
  (( ${#reglas_worker[@]} )) || { echo "BLOQUEADO: no se pudieron leer las reglas de los workers de Trama." >&2; return 2; }
}

calza_regla() {
  local patron="${reglas_worker[$1.$2]:-}"
  [[ -n "$patron" ]] || return 1
  # Los patrones comparten \s de JS. Dentro de un conjunto hace falta la clase POSIX.
  patron="${patron//\[\^\\s\]/[^[:space:]]}"
  patron="${patron//\[\^\\s;\&\|\]/[^[:space:];\&|]}"
  patron="${patron//\\s\]/[:space:]]}"
  patron="${patron//\\s(\]/[:space:](]}"
  patron="${patron//\\s/[[:space:]]}"
  [[ "$3" =~ $patron ]]
}
