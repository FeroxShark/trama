#!/usr/bin/env bash
# Prepara una versión nueva de Trama: sube app/package.json y app/package-lock.json,
# renombra «Sin publicar» / «Unreleased» en los CHANGELOG que lo tengan al formato
# de las versiones anteriores (`## X.Y.Z`), crea el commit «Versión X.Y.Z» y el tag
# `vX.Y.Z`. Nunca empuja solo: al final imprime los comandos para forgejo y origin.
set -euo pipefail

uso() {
  cat <<'EOF'
Uso: scripts/version.sh [--dry-run] X.Y.Z

Prepara una versión nueva en main (sin empujar):
  1. Verifica rama main, árbol limpio y que el tag vX.Y.Z no exista.
  2. Corre `npm version X.Y.Z --no-git-tag-version` en app/ (actualiza package.json y package-lock.json).
  3. Renombra `## Sin publicar` (CHANGELOG.md) y `## Unreleased` (CHANGELOG.en.md) a `## X.Y.Z`.
  4. Hace commit «Versión X.Y.Z» y crea el tag vX.Y.Z.
  5. Imprime los comandos de `git push` para forgejo y origin.

Opciones:
  --dry-run   Muestra qué haría sin modificar archivos ni crear commits o tags.
  -h, --help  Muestra esta ayuda.
EOF
}

DRY_RUN=0
VERSION=""
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    -h|--help) uso; exit 0 ;;
    -*)
      echo "Error: opción desconocida: $arg" >&2
      uso >&2
      exit 2
      ;;
    *)
      if [[ -n "$VERSION" ]]; then
        echo "Error: sobra el argumento '$arg' (ya se indicó la versión '$VERSION')." >&2
        exit 2
      fi
      VERSION="$arg"
      ;;
  esac
done

if [[ -z "$VERSION" ]]; then
  echo "Error: falta la versión X.Y.Z." >&2
  uso >&2
  exit 2
fi

if [[ ! "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "Error: versión inválida '$VERSION' (usá el formato X.Y.Z sin prefijo 'v')." >&2
  exit 2
fi

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TAG="v$VERSION"
PKG="$ROOT/app/package.json"

if [[ ! -f "$PKG" ]]; then
  echo "Error: no existe $PKG." >&2
  exit 1
fi

ACTUAL="$(node -p 'JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8")).version' "$PKG")"
RAMA="$(git -C "$ROOT" rev-parse --abbrev-ref HEAD)"
SUCIO="$(git -C "$ROOT" status --porcelain)"
TAG_EXISTE=0
if git -C "$ROOT" rev-parse -q --verify "refs/tags/$TAG" >/dev/null 2>&1; then
  TAG_EXISTE=1
fi

chequear() {
  local ok=1
  if [[ "$RAMA" != "main" ]]; then
    if [[ "$DRY_RUN" -eq 1 ]]; then
      echo "[dry-run] aviso: estás en la rama '$RAMA' (sin --dry-run exige 'main')."
    else
      echo "Error: estás en la rama '$RAMA'; pasá a 'main' antes de publicar." >&2
      ok=0
    fi
  fi
  if [[ -n "$SUCIO" ]]; then
    if [[ "$DRY_RUN" -eq 1 ]]; then
      echo "[dry-run] aviso: el árbol tiene cambios sin commitear (sin --dry-run exige árbol limpio)."
    else
      echo "Error: el árbol no está limpio; commiteá o descartá tus cambios primero." >&2
      ok=0
    fi
  fi
  if [[ "$TAG_EXISTE" -eq 1 ]]; then
    if [[ "$DRY_RUN" -eq 1 ]]; then
      echo "[dry-run] aviso: el tag '$TAG' ya existe (sin --dry-run abortaría)."
    else
      echo "Error: el tag '$TAG' ya existe." >&2
      ok=0
    fi
  fi
  if [[ "$ACTUAL" == "$VERSION" ]]; then
    if [[ "$DRY_RUN" -eq 1 ]]; then
      echo "[dry-run] aviso: app/package.json ya está en '$VERSION' (sin --dry-run abortaría)."
    else
      echo "Error: app/package.json ya está en la versión '$VERSION'." >&2
      ok=0
    fi
  fi
  [[ "$ok" -eq 1 ]]
}

chequear

# Renombra `## Sin publicar` / `## Unreleased` → `## X.Y.Z` (mismo formato que todas las versiones
# anteriores y el que espera .github/workflows/windows-exe.yml). Si un rebase con union dejó más de
# un encabezado repetido, los junta bajo la misma sección. Imprime los archivos modificados (o que
# se modificarían en --dry-run), uno por línea.
procesar_changelogs() {
  local modo="$1"
  node - "$ROOT" "$VERSION" "$modo" <<'NODE'
const fs = require("node:fs");
const path = require("node:path");

const [root, version, modo] = process.argv.slice(2);
const escribir = modo === "escribir";
const objetivos = [
  { archivo: "CHANGELOG.md", encabezado: /^##\s+Sin publicar\s*$/ },
  { archivo: "CHANGELOG.en.md", encabezado: /^##\s+Unreleased\s*$/ },
];

for (const { archivo, encabezado } of objetivos) {
  const ruta = path.join(root, archivo);
  if (!fs.existsSync(ruta)) continue;
  const orig = fs.readFileSync(ruta, "utf8");
  const lineas = orig.split("\n");
  let encontrados = 0;
  const salida = [];
  for (let i = 0; i < lineas.length; i++) {
    if (encabezado.test(lineas[i])) {
      encontrados++;
      if (encontrados === 1) {
        salida.push(`## ${version}`);
      } else {
        // Quita el encabezado duplicado y una línea en blanco sobrante pegada a él.
        if (salida.length && salida[salida.length - 1] === "" && lineas[i + 1] === "") i++;
      }
    } else {
      salida.push(lineas[i]);
    }
  }
  if (encontrados === 0) continue;
  if (escribir) fs.writeFileSync(ruta, salida.join("\n"), "utf8");
  process.stdout.write(`${archivo}\t${encontrados}\n`);
}
NODE
}

if [[ "$DRY_RUN" -eq 1 ]]; then
  echo "[dry-run] Versión: $ACTUAL -> $VERSION (tag $TAG)"
  echo "[dry-run] 1. (cd app && npm version $VERSION --no-git-tag-version)"
  CAMBIADOS="$(procesar_changelogs inspeccionar)"
  if [[ -n "$CAMBIADOS" ]]; then
    while IFS=$'\t' read -r archivo n; do
      extra=""
      if [[ "$n" -gt 1 ]]; then extra=" (juntando $n encabezados repetidos)"; fi
      echo "[dry-run] 2. $archivo: renombraría sección pendiente a «## $VERSION»$extra"
    done <<< "$CAMBIADOS"
  else
    echo "[dry-run] 2. CHANGELOG.md / CHANGELOG.en.md: sin sección «Sin publicar» / «Unreleased» (no se tocarían)"
  fi
  STAGED="app/package.json app/package-lock.json"
  if [[ -n "$CAMBIADOS" ]]; then
    while IFS=$'\t' read -r archivo _; do
      STAGED="$STAGED $archivo"
    done <<< "$CAMBIADOS"
  fi
  echo "[dry-run] 3. git add $STAGED"
  echo "[dry-run] 4. git commit -m \"Versión $VERSION\""
  echo "[dry-run] 5. git tag $TAG"
  echo "[dry-run] 6. Comandos de push que imprimiría (no se ejecutan):"
  echo "  git push forgejo main $TAG"
  echo "  git push origin main $TAG"
  exit 0
fi

(cd "$ROOT/app" && npm version "$VERSION" --no-git-tag-version >/dev/null)

FILES=(app/package.json app/package-lock.json)
CAMBIADOS="$(procesar_changelogs escribir)"
if [[ -n "$CAMBIADOS" ]]; then
  while IFS=$'\t' read -r archivo _; do
    FILES+=("$archivo")
  done <<< "$CAMBIADOS"
fi

git -C "$ROOT" add -- "${FILES[@]}"
git -C "$ROOT" commit -m "Versión $VERSION"
git -C "$ROOT" tag "$TAG"

echo
echo "Listo: commit «Versión $VERSION» y tag $TAG creados (sin empujar)."
echo "Para publicar:"
echo "  git push forgejo main $TAG"
echo "  git push origin main $TAG"
echo "Primero empujá sólo main; el tag va recién cuando el CI de ese commit esté en verde en Linux y Windows."
