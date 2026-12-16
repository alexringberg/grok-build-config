#!/usr/bin/env bash
# Installs project-scoped rules, read-only subagents, safety hooks, API runner, Bugbot rules,
# .cursorignore, and AGENTS.md into a target repository for Grok Build Desktop and integrated CLI (.cursor/).
# Automatically updates .gitignore and git info/exclude (worktree-safe) so local secrets cannot be committed.
# Pass --include-legacy-grok-cli only if you also use the standalone legacy `grok` TUI.
#
# Usage:
#   ./scripts/init-repo.sh /path/to/my-dotnet-repo
#   ./scripts/init-repo.sh /path/to/my-react-repo --include-chrome-mcp
#   ./scripts/init-repo.sh /path/to/my-work-repo --force
#   ./scripts/init-repo.sh /path/to/my-work-repo --include-legacy-grok-cli
set -euo pipefail

REPO_ROOT="$(CDPATH= cd -- "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET_REPO=""
INCLUDE_CHROME_MCP=false
INCLUDE_LEGACY_GROK_CLI=false
FORCE=false

for arg in "$@"; do
  case "$arg" in
    --include-chrome-mcp) INCLUDE_CHROME_MCP=true ;;
    --include-legacy-grok-cli) INCLUDE_LEGACY_GROK_CLI=true ;;
    --force) FORCE=true ;;
    -h|--help)
      echo "Usage: $0 <target-repo-path> [--include-chrome-mcp] [--include-legacy-grok-cli] [--force]"
      exit 0
      ;;
    -*)
      echo "Unknown option: $arg"
      exit 1
      ;;
    *)
      if [ -z "$TARGET_REPO" ]; then
        TARGET_REPO="$arg"
      else
        echo "Unexpected extra argument: $arg"
        exit 1
      fi
      ;;
  esac
done

if [ -z "$TARGET_REPO" ] || [ ! -d "$TARGET_REPO" ]; then
  echo "Error: provide an existing target repository directory."
  echo "Usage: $0 <target-repo-path> [--include-chrome-mcp] [--include-legacy-grok-cli] [--force]"
  exit 1
fi

strip_frontmatter_to_md() {
  local src="$1"
  local dst="$2"
  # Strip optional trailing \r for CRLF safety, remove YAML frontmatter block, and trim leading blank lines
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

ensure_ignore_entries() {
  local file_path="$1"
  shift
  local added_block=""
  local added_list=""
  mkdir -p "$(dirname "$file_path")"
  touch "$file_path"
  for entry in "$@"; do
    if ! tr -d '\r' < "$file_path" | grep -qxF "$entry"; then
      added_block="${added_block}${entry}"$'\n'
      if [ -z "$added_list" ]; then
        added_list="$entry"
      else
        added_list="${added_list}, ${entry}"
      fi
    fi
  done
  if [ -n "$added_block" ]; then
    {
      if [ -s "$file_path" ] && [ -n "$(tail -c 1 "$file_path")" ]; then
        printf '\n'
      fi
      printf '\n# Grok Build / Cursor local secrets, ticket plans & retro inbox\n%s' "$added_block"
    } >> "$file_path"
    echo "[OK] Added ignore entries to $file_path: $added_list"
  fi
}

resolve_git_exclude_path() {
  local repo_dir="$1"
  if [ ! -e "$repo_dir/.git" ]; then
    return 0
  fi
  if command -v git >/dev/null 2>&1; then
    local resolved
    if resolved="$(git -C "$repo_dir" rev-parse --git-path info/exclude 2>/dev/null)" && [ -n "$resolved" ]; then
      case "$resolved" in
        /*) printf '%s\n' "$resolved" ;;
        *) printf '%s/%s\n' "$repo_dir" "$resolved" ;;
      esac
      return 0
    fi
  fi
  if [ -d "$repo_dir/.git" ]; then
    printf '%s/.git/info/exclude\n' "$repo_dir"
  fi
}

copy_template_safe() {
  local src="$REPO_ROOT/$1"
  local dst="$2"
  if [ -f "$dst" ] && [ "$FORCE" = false ]; then
    echo "[SKIP] Already exists (pass --force to overwrite): $dst"
  else
    cp "$src" "$dst"
    echo "[OK] Created $dst"
  fi
}

TARGET_CURSOR="$TARGET_REPO/.cursor"
TARGET_GROK="$TARGET_REPO/.grok"

mkdir -p \
  "$TARGET_CURSOR/rules" "$TARGET_CURSOR/agents" "$TARGET_CURSOR/hooks" "$TARGET_CURSOR/tools" "$TARGET_CURSOR/local" \
  "$TARGET_GROK/retros"

# 1. Grok Build Desktop & CLI (.cursor/): .mdc rules, read-only project subagents, preToolUse hook, api-call tool.
#    These are MANAGED files and are overwritten on every run. Repo-specific content belongs in AGENTS.md.
cp "$REPO_ROOT"/rules/*.mdc "$TARGET_CURSOR/rules/"
cp "$REPO_ROOT"/agents/*.md "$TARGET_CURSOR/agents/"
cp "$REPO_ROOT/hooks/hooks.json" "$TARGET_CURSOR/hooks.json"
cp "$REPO_ROOT/hooks/safety-guard.mjs" "$TARGET_CURSOR/hooks/safety-guard.mjs"
cp "$REPO_ROOT/tools/api-call.mjs" "$TARGET_CURSOR/tools/api-call.mjs"
cp "$REPO_ROOT/tools/deprecation-scan.mjs" "$TARGET_CURSOR/tools/deprecation-scan.mjs"
echo "[OK] Installed rules (.mdc), read-only subagents, safety hook, api-call.mjs, and deprecation-scan.mjs -> $TARGET_CURSOR"

# 2. Optional legacy standalone `grok` TUI mirror (.grok/rules/*.md, .grok/tools)
# Only the standalone TUI reads .grok/rules/*.md, and it loads every file in full on every session
# (it strips `globs`), so only the two core rules are mirrored, and only when opted in.
# No hook copy: the TUI already reads .cursor/hooks.json, and it never loads .grok/hooks.json.
if [ "$INCLUDE_LEGACY_GROK_CLI" = true ]; then
  mkdir -p "$TARGET_GROK/rules" "$TARGET_GROK/tools" "$TARGET_GROK/local"
  for core_file in "00-workflow-core.mdc" "05-coding-standards.mdc"; do
    strip_frontmatter_to_md "$REPO_ROOT/rules/$core_file" "$TARGET_GROK/rules/${core_file%.mdc}.md"
  done
  cp "$REPO_ROOT/tools/api-call.mjs" "$TARGET_GROK/tools/api-call.mjs"
  echo "[OK] Installed legacy grok TUI mirror (.md core rules, api-call.mjs) -> $TARGET_GROK"
fi

# 3. Preserve existing repo-specific templates unless --force is passed
copy_template_safe "templates/AGENTS.md" "$TARGET_REPO/AGENTS.md"
copy_template_safe "templates/.cursorignore" "$TARGET_REPO/.cursorignore"
copy_template_safe "templates/BUGBOT.md" "$TARGET_CURSOR/BUGBOT.md"
copy_template_safe "templates/api-vars.example.json" "$TARGET_CURSOR/api-vars.example.json"
copy_template_safe "templates/retro-inbox.md" "$TARGET_GROK/retros/inbox.md"

# The glossary is curated team knowledge: create it once, never overwrite it (not even with --force).
if [ -f "$TARGET_REPO/GLOSSARY.md" ] || [ -f "$TARGET_REPO/docs/GLOSSARY.md" ]; then
  echo "[SKIP] GLOSSARY.md already exists (never overwritten)"
else
  cp "$REPO_ROOT/templates/GLOSSARY.md" "$TARGET_REPO/GLOSSARY.md"
  echo "[OK] Created $TARGET_REPO/GLOSSARY.md"
fi

if [ "$INCLUDE_CHROME_MCP" = true ]; then
  copy_template_safe "templates/frontend-mcp.json" "$TARGET_CURSOR/mcp.json"
  if [ "$INCLUDE_LEGACY_GROK_CLI" = true ]; then
    copy_template_safe "templates/frontend-config.toml" "$TARGET_GROK/config.toml"
  fi
fi

# 4. Automatically protect local secrets, ticket plans, and the retro inbox from being committed (worktree-safe)
ensure_ignore_entries "$TARGET_REPO/.gitignore" ".cursor/local/" ".grok/local/" ".grok/plans/" ".grok/retros/inbox.md"
EXCLUDE_PATH="$(resolve_git_exclude_path "$TARGET_REPO")"
if [ -n "$EXCLUDE_PATH" ]; then
  ensure_ignore_entries "$EXCLUDE_PATH" ".cursor/local/" ".grok/local/" ".grok/plans/" ".grok/retros/inbox.md"
fi

echo ""
echo "[Next Steps]"
echo "1. Drop your Postman Environment export at $TARGET_REPO/.cursor/local/postman.env.json and set ALLOWED_HOSTS inside it."
echo "2. Customize AGENTS.md: verification commands, 2-3 gold-standard paths, and one deprecation example."
echo "   (.cursor/rules and .cursor/agents are overwritten on every run; edit them in grok-build-config instead.)"
echo "   Seed GLOSSARY.md with 5-10 core business terms (/grill adds more as tickets surface them), and commit it."
if [ "$INCLUDE_CHROME_MCP" = true ]; then
  echo "3. In Chrome (v144+), enable chrome://inspect/#remote-debugging so /ui-review can attach to your signed-in tab."
fi
if [ "$INCLUDE_LEGACY_GROK_CLI" = true ]; then
  echo "Note: in the standalone grok TUI, run /hooks-trust once in this repo, or project hooks will not run."
fi
