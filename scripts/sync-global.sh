#!/usr/bin/env bash
# Syncs personal Grok Build skills, model-pinned read-only subagents, and tools into
# ~/.cursor/ (Grok Build Desktop App) on macOS/Linux.
# Pass --include-legacy-grok-cli only if you also use the standalone legacy `grok` TUI (~/.grok/).
#
# Each target root keeps a manifest (.grok-build-config.manifest) of what this script installed,
# so anything later renamed or deleted in this repo is removed on the next run. Items you created
# yourself are never touched, and folders not synced on a run (e.g. rules without --include-rules)
# keep their entries. Written for macOS's stock bash 3.2 (no associative arrays or mapfile).
set -euo pipefail

REPO_ROOT="$(CDPATH= cd -- "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CURSOR_HOME="${CURSOR_HOME:-$HOME/.cursor}"
GROK_HOME="${GROK_HOME:-$HOME/.grok}"
MANIFEST_NAME=".grok-build-config.manifest"
MODE="symlink"
INCLUDE_RULES=false
INCLUDE_LEGACY_GROK_CLI=false
DRY_RUN=false

for arg in "$@"; do
  case "$arg" in
    --copy) MODE="copy" ;;
    --symlink) MODE="symlink" ;;
    --include-rules) INCLUDE_RULES=true ;;
    --include-legacy-grok-cli) INCLUDE_LEGACY_GROK_CLI=true ;;
    --dry-run) DRY_RUN=true ;;
    -h|--help)
      echo "Usage: $0 [--symlink|--copy] [--include-rules] [--include-legacy-grok-cli] [--dry-run]"
      exit 0
      ;;
    *) echo "Unknown option: $arg (use --symlink, --copy, --include-rules, --include-legacy-grok-cli, --dry-run)"; exit 1 ;;
  esac
done

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT
# Per-root scratch lists for this run: items installed, and folders synced.
CURSOR_NEW="$WORK_DIR/cursor.items"; CURSOR_DIRS="$WORK_DIR/cursor.dirs"
GROK_NEW="$WORK_DIR/grok.items"; GROK_DIRS="$WORK_DIR/grok.dirs"
: > "$CURSOR_NEW"; : > "$CURSOR_DIRS"; : > "$GROK_NEW"; : > "$GROK_DIRS"

# sync_dir <source-dir> <target-root> <subfolder> <items-list> <dirs-list>
sync_dir() {
  local src="$1" root="$2" sub="$3" items_list="$4" dirs_list="$5"
  local dst="$root/$sub"
  echo "$sub" >> "$dirs_list"
  if [ "$DRY_RUN" = true ]; then
    echo "[DryRun] Would $MODE $sub: $src -> $dst"
  else
    mkdir -p "$dst"
  fi
  local item name target
  for item in "$src"/*; do
    [ -e "$item" ] || continue
    name="$(basename "$item")"
    target="$dst/$name"
    echo "$sub/$name" >> "$items_list"
    [ "$DRY_RUN" = true ] && continue
    if [ "$MODE" = "symlink" ]; then
      # Replace an existing real directory so BSD/GNU `ln -sfn` does not nest a symlink inside it
      if [ -d "$target" ] && [ ! -L "$target" ]; then
        rm -rf "$target"
      fi
      ln -sfn "$item" "$target"
    else
      # Remove an existing symlink or directory so `cp -R` neither fails ("are identical") nor nests dir/dir
      if [ -L "$target" ] || [ -e "$target" ]; then
        rm -rf "$target"
      fi
      cp -R "$item" "$target"
    fi
  done
  if [ "$DRY_RUN" != true ]; then
    if [ "$MODE" = "symlink" ]; then echo "[OK] Symlinked $sub -> $dst"; else echo "[OK] Copied $sub -> $dst"; fi
  fi
}

# prune_and_save <target-root> <items-list> <dirs-list>
# Removes items the previous run installed that this repo no longer has, then rewrites the manifest.
prune_and_save() {
  local root="$1" items_list="$2" dirs_list="$3"
  local manifest="$root/$MANIFEST_NAME"
  local keep_list="$WORK_DIR/keep.$(basename "$items_list")"
  cp "$items_list" "$keep_list"
  if [ -f "$manifest" ]; then
    local rel dir target
    while IFS= read -r rel || [ -n "$rel" ]; do
      rel="${rel%$'\r'}"
      [ -n "$rel" ] || continue
      # Only ever touch plain <folder>/<item> entries inside the folders this script manages.
      if ! printf '%s\n' "$rel" | grep -Eq '^(skills|agents|tools|rules)/[^/]+$'; then continue; fi
      case "$rel" in *..*) continue ;; esac
      dir="${rel%%/*}"
      if ! grep -qxF "$dir" "$dirs_list"; then
        echo "$rel" >> "$keep_list"   # folder not synced on this run: keep its entries
        continue
      fi
      if grep -qxF "$rel" "$items_list"; then continue; fi
      target="$root/$rel"
      if [ -L "$target" ] || [ -e "$target" ]; then
        if [ "$DRY_RUN" = true ]; then
          echo "[DryRun] Would remove stale $target"
        else
          rm -rf "$target"
          echo "[OK] Removed stale $target (no longer in grok-build-config)"
        fi
      fi
    done < "$manifest"
  fi
  if [ "$DRY_RUN" != true ]; then
    mkdir -p "$root"
    sort -u "$keep_list" > "$manifest"
  fi
}

strip_frontmatter_to_md() {
  local src="$1"
  local dst="$2"
  awk '
    { sub(/\r$/, "") }
    NR==1 && /^---$/ { in_fm=1; next }
    in_fm && /^---$/ { in_fm=0; next }
    !in_fm {
      if (!started && /^[[:space:]]*$/) next
      started=1
      print
    }
  ' "$src" > "$dst"
}

sync_dir "$REPO_ROOT/skills" "$CURSOR_HOME" "skills" "$CURSOR_NEW" "$CURSOR_DIRS"
sync_dir "$REPO_ROOT/agents" "$CURSOR_HOME" "agents" "$CURSOR_NEW" "$CURSOR_DIRS"
sync_dir "$REPO_ROOT/tools" "$CURSOR_HOME" "tools" "$CURSOR_NEW" "$CURSOR_DIRS"

if [ "$INCLUDE_LEGACY_GROK_CLI" = true ]; then
  sync_dir "$REPO_ROOT/skills" "$GROK_HOME" "skills" "$GROK_NEW" "$GROK_DIRS"
  sync_dir "$REPO_ROOT/agents" "$GROK_HOME" "agents" "$GROK_NEW" "$GROK_DIRS"
  sync_dir "$REPO_ROOT/tools" "$GROK_HOME" "tools" "$GROK_NEW" "$GROK_DIRS"
fi

if [ "$INCLUDE_RULES" = true ]; then
  sync_dir "$REPO_ROOT/rules" "$CURSOR_HOME" "rules" "$CURSOR_NEW" "$CURSOR_DIRS"
  if [ "$INCLUDE_LEGACY_GROK_CLI" = true ]; then
    echo "rules" >> "$GROK_DIRS"
    for core_file in "00-workflow-core.mdc" "05-coding-standards.mdc"; do
      echo "rules/${core_file%.mdc}.md" >> "$GROK_NEW"
    done
    if [ "$DRY_RUN" = true ]; then
      echo "[DryRun] Would convert core rules (.md) -> $GROK_HOME/rules"
    else
      mkdir -p "$GROK_HOME/rules"
      for core_file in "00-workflow-core.mdc" "05-coding-standards.mdc"; do
        strip_frontmatter_to_md "$REPO_ROOT/rules/$core_file" "$GROK_HOME/rules/${core_file%.mdc}.md"
      done
      echo "[OK] Synced core legacy CLI rules (.md) -> $GROK_HOME/rules"
    fi
  fi
fi

prune_and_save "$CURSOR_HOME" "$CURSOR_NEW" "$CURSOR_DIRS"
if [ "$INCLUDE_LEGACY_GROK_CLI" = true ]; then
  prune_and_save "$GROK_HOME" "$GROK_NEW" "$GROK_DIRS"
fi

if [ ! -f "$CURSOR_HOME/mcp.json" ]; then
  echo ""
  echo "[Next Step - Desktop App] Copy $REPO_ROOT/mcp.json.example to $CURSOR_HOME/mcp.json and set YOUR_ADO_ORG_NAME."
fi
if [ "$INCLUDE_LEGACY_GROK_CLI" = true ] && [ ! -f "$GROK_HOME/config.toml" ]; then
  echo ""
  echo "[Next Step - Legacy grok CLI] Copy $REPO_ROOT/config.toml.example to $GROK_HOME/config.toml and set YOUR_ADO_ORG_NAME."
fi
