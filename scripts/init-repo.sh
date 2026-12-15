#!/usr/bin/env bash
# Installs project-scoped rules, safety hooks, API runner, Bugbot rules, .cursorignore,
# and AGENTS.md into a target repository for BOTH Grok Build Desktop (.cursor/) and grok CLI (.grok/).
# Automatically updates .gitignore (and .git/info/exclude) so local secrets cannot be committed.
#
# Usage:
#   ./scripts/init-repo.sh /path/to/my-dotnet-repo
#   ./scripts/init-repo.sh /path/to/my-react-repo --include-chrome-mcp
#   ./scripts/init-repo.sh /path/to/my-work-repo --force
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET_REPO=""
INCLUDE_CHROME_MCP=false
FORCE=false

for arg in "$@"; do
  case "$arg" in
    --include-chrome-mcp) INCLUDE_CHROME_MCP=true ;;
    --force) FORCE=true ;;
    -h|--help)
      echo "Usage: $0 <target-repo-path> [--include-chrome-mcp] [--force]"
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
  echo "Usage: $0 <target-repo-path> [--include-chrome-mcp] [--force]"
  exit 1
fi

strip_frontmatter_to_md() {
  local src="$1"
  local dst="$2"
  awk 'NR==1 && /^---$/ { in_fm=1; next } in_fm && /^---$/ { in_fm=0; next } !in_fm { print }' "$src" > "$dst"
}

ensure_ignore_entries() {
  local file_path="$1"
  shift
  local added=()
  mkdir -p "$(dirname "$file_path")"
  touch "$file_path"
  for entry in "$@"; do
    if ! grep -qxF "$entry" "$file_path"; then
      added+=("$entry")
    fi
  done
  if [ "${#added[@]}" -gt 0 ]; then
    {
      echo ""
      echo "# Grok Build / Cursor local secrets & retro inbox"
      for entry in "${added[@]}"; do
        echo "$entry"
      done
    } >> "$file_path"
    echo "[OK] Added ignore entries to $file_path: ${added[*]}"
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
  "$TARGET_CURSOR/rules" "$TARGET_CURSOR/hooks" "$TARGET_CURSOR/tools" "$TARGET_CURSOR/local" \
  "$TARGET_GROK/rules" "$TARGET_GROK/hooks" "$TARGET_GROK/tools" "$TARGET_GROK/local" "$TARGET_GROK/retros"

# 1. Grok Build Desktop (.cursor/): all 7 glob-scoped .mdc rules + hooks + api-call tool
cp "$REPO_ROOT"/rules/*.mdc "$TARGET_CURSOR/rules/"
cp "$REPO_ROOT/hooks/hooks.json" "$TARGET_CURSOR/hooks.json"
cp "$REPO_ROOT/hooks/safety-guard.mjs" "$TARGET_CURSOR/hooks/safety-guard.mjs"
cp "$REPO_ROOT/tools/api-call.mjs" "$TARGET_CURSOR/tools/api-call.mjs"
echo "[OK] Installed Desktop App rules (.mdc), safety hook, and api-call.mjs -> $TARGET_CURSOR"

# 2. grok CLI (.grok/): plain .md core rules (frontmatter stripped) + hooks + api-call tool
for core_file in "00-workflow-core.mdc" "05-coding-standards.mdc"; do
  strip_frontmatter_to_md "$REPO_ROOT/rules/$core_file" "$TARGET_GROK/rules/${core_file%.mdc}.md"
done
sed 's|\.cursor/hooks/safety-guard.mjs|.grok/hooks/safety-guard.mjs|g' "$REPO_ROOT/hooks/hooks.json" > "$TARGET_GROK/hooks.json"
cp "$REPO_ROOT/hooks/safety-guard.mjs" "$TARGET_GROK/hooks/safety-guard.mjs"
cp "$REPO_ROOT/tools/api-call.mjs" "$TARGET_GROK/tools/api-call.mjs"
echo "[OK] Installed grok CLI core rules (.md), safety hook, and api-call.mjs -> $TARGET_GROK"

# 3. Preserve existing repo-specific templates unless --force is passed
copy_template_safe "templates/AGENTS.md" "$TARGET_REPO/AGENTS.md"
copy_template_safe "templates/.cursorignore" "$TARGET_REPO/.cursorignore"
copy_template_safe "templates/BUGBOT.md" "$TARGET_CURSOR/BUGBOT.md"
copy_template_safe "templates/api-vars.example.json" "$TARGET_CURSOR/api-vars.example.json"
copy_template_safe "templates/retro-inbox.md" "$TARGET_GROK/retros/inbox.md"

if [ "$INCLUDE_CHROME_MCP" = true ]; then
  copy_template_safe "templates/frontend-mcp.json" "$TARGET_CURSOR/mcp.json"
  copy_template_safe "templates/frontend-config.toml" "$TARGET_GROK/config.toml"
fi

# 4. Automatically protect local secrets from ever being committed to Git
ensure_ignore_entries "$TARGET_REPO/.gitignore" ".cursor/local/" ".grok/local/" ".grok/retros/inbox.md"
if [ -d "$TARGET_REPO/.git" ]; then
  ensure_ignore_entries "$TARGET_REPO/.git/info/exclude" ".cursor/local/" ".grok/local/" ".grok/retros/inbox.md"
fi

echo ""
echo "[Next Steps]"
echo "1. Drop your Postman Environment export at $TARGET_REPO/.cursor/local/postman.env.json and set ALLOWED_HOSTS inside it."
echo "2. Customize AGENTS.md and add gold-standard paths + deprecation syntax to .cursor/rules/05-coding-standards.mdc."
if [ "$INCLUDE_CHROME_MCP" = true ]; then
  echo "3. In Chrome (v144+), enable chrome://inspect/#remote-debugging so /ui-review can attach to your signed-in tab."
fi
