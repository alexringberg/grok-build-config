#!/usr/bin/env bash
# Syncs personal Grok Build skills, model-pinned subagents, and tools into BOTH
# ~/.cursor/ (Grok Build Desktop App) and ~/.grok/ (grok CLI/TUI) on macOS/Linux.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CURSOR_HOME="${CURSOR_HOME:-$HOME/.cursor}"
GROK_HOME="${GROK_HOME:-$HOME/.grok}"
MODE="symlink"
INCLUDE_RULES=false
DRY_RUN=false

for arg in "$@"; do
  case "$arg" in
    --copy) MODE="copy" ;;
    --symlink) MODE="symlink" ;;
    --include-rules) INCLUDE_RULES=true ;;
    --dry-run) DRY_RUN=true ;;
    *) echo "Unknown option: $arg (use --symlink, --copy, --include-rules, --dry-run)"; exit 1 ;;
  esac
done

sync_dir() {
  local src="$1"
  local dst="$2"
  local label="$3"
  if [ "$DRY_RUN" = true ]; then
    echo "[DryRun] Would $MODE $label: $src -> $dst"
    return
  fi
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

strip_frontmatter_to_md() {
  local src="$1"
  local dst="$2"
  awk 'NR==1 && /^---$/ { in_fm=1; next } in_fm && /^---$/ { in_fm=0; next } !in_fm { print }' "$src" > "$dst"
}

for target_root in "$CURSOR_HOME" "$GROK_HOME"; do
  sync_dir "$REPO_ROOT/skills" "$target_root/skills" "skills"
  sync_dir "$REPO_ROOT/agents" "$target_root/agents" "agents"
  sync_dir "$REPO_ROOT/tools" "$target_root/tools" "tools"
done

if [ "$INCLUDE_RULES" = true ]; then
  sync_dir "$REPO_ROOT/rules" "$CURSOR_HOME/rules" "rules (.mdc)"
  if [ "$DRY_RUN" = true ]; then
    echo "[DryRun] Would convert core rules (.md) -> $GROK_HOME/rules"
  else
    mkdir -p "$GROK_HOME/rules"
    for core_file in "00-workflow-core.mdc" "05-coding-standards.mdc"; do
      strip_frontmatter_to_md "$REPO_ROOT/rules/$core_file" "$GROK_HOME/rules/${core_file%.mdc}.md"
    done
    echo "[OK] Synced core CLI rules (.md) -> $GROK_HOME/rules"
  fi
fi

if [ ! -f "$CURSOR_HOME/mcp.json" ]; then
  echo ""
  echo "[Next Step - Desktop App] Copy $REPO_ROOT/mcp.json.example to $CURSOR_HOME/mcp.json and set YOUR_ADO_ORG_NAME."
fi
if [ ! -f "$GROK_HOME/config.toml" ]; then
  echo ""
  echo "[Next Step - grok CLI] Copy $REPO_ROOT/config.toml.example to $GROK_HOME/config.toml and set YOUR_ADO_ORG_NAME."
fi
