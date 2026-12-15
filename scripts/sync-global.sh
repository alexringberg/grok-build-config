#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
GROK_HOME="${GROK_HOME:-$HOME/.grok}"
MODE="symlink"
INCLUDE_RULES=false

for arg in "$@"; do
  case "$arg" in
    --copy) MODE="copy" ;;
    --symlink) MODE="symlink" ;;
    --include-rules) INCLUDE_RULES=true ;;
    *) echo "Unknown option: $arg (use --symlink, --copy, --include-rules)"; exit 1 ;;
  esac
done

sync_dir() {
  local src="$1"
  local dst="$2"
  local label="$3"
  mkdir -p "$dst"
  if [ "$MODE" = "symlink" ]; then
    for item in "$src"/*; do
      [ -e "$item" ] || continue
      ln -sfn "$item" "$dst/$(basename "$item")"
    done
    echo "[OK] Symlinked $label -> $dst"
  else
    cp -R "$src"/. "$dst"/
    echo "[OK] Copied $label -> $dst"
  fi
}

sync_dir "$REPO_ROOT/skills" "$GROK_HOME/skills" "skills"
sync_dir "$REPO_ROOT/agents" "$GROK_HOME/agents" "agents"
sync_dir "$REPO_ROOT/tools" "$GROK_HOME/tools" "tools"

if [ "$INCLUDE_RULES" = true ]; then
  sync_dir "$REPO_ROOT/rules" "$GROK_HOME/rules" "rules"
fi

if [ ! -f "$GROK_HOME/config.toml" ]; then
  echo ""
  echo "[Next Step] Copy $REPO_ROOT/config.toml.example to $GROK_HOME/config.toml and set YOUR_ADO_ORG_NAME."
fi
