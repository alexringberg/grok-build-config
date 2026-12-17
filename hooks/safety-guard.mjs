#!/usr/bin/env node
/**
 * Defense-in-depth preToolUse tripwire for Grok Build (Desktop & CLI).
 * Note: This is a guardrail, not a hard OS sandbox. Pair with api-call.mjs
 * ALLOWED_HOSTS, dev-only tokens, read-only AWS SSO, and .cursorignore.
 */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

function respond(payload) {
  process.stdout.write(JSON.stringify(payload) + "\n");
  process.exit(0);
}

function allow() {
  respond({ permission: "allow" });
}

function ask(reason) {
  respond({ permission: "ask", user_message: reason, agent_message: reason });
}

function deny(reason) {
  // `permission` is the desktop app's field; `decision`/`reason` is what the standalone grok TUI documents.
  respond({ permission: "deny", user_message: reason, agent_message: reason, decision: "deny", reason });
}

let raw = "";
try {
  raw = fs.readFileSync(0, "utf8").trim();
} catch {
  deny("Blocked: safety-guard could not read hook stdin payload (fail-closed).");
}

if (!raw) {
  deny("Blocked: safety-guard received empty hook stdin payload (fail-closed).");
}

let payload;
try {
  payload = JSON.parse(raw);
} catch {
  deny("Blocked: safety-guard received invalid JSON hook payload (fail-closed).");
}

const toolName = String(payload.tool_name || payload.toolName || "");
const input = payload.tool_input || payload.toolInput || {};

if (toolName === "WriteShellStdin") {
  ask("Interactive shell stdin writes cannot be inspected by safety-guard. Approve only if you verified the target shell and input.");
}

function normalizePath(p) {
  const unix = String(p || "")
    .trim()
    .replace(/^["']+|["']+$/g, "")
    .replace(/\\/g, "/");
  if (!unix) return "";
  return path.posix.normalize(unix);
}

const sensitiveFilePatterns = [
  /(^|\/)\.env($|\.(?!example$|sample$|template$))/i,
  /(^|\/)\.(cursor|grok)\/local(\/|$)/i,
  /postman.*env.*\.json$/i,
  /appsettings\.Production\.json$/i,
  /\.(pem|key|pfx|p12)$/i,
  /(^|\/)\.aws\/credentials$/i,
  /(^|\/)\.ssh\/(id_[^/]+|authorized_keys|config)$/i,
  // Tokens written by the CLIs this setup asks everyone to sign in to (gh, az, aws sso)
  /(^|\/)(\.config\/gh|GitHub CLI)\/hosts\.ya?ml$/i,
  /(^|\/)\.azure\/(msal_token_cache[^/]*|accessTokens\.json|service_principal_entries[^/]*)$/i,
  /(^|\/)\.aws\/(sso|cli)\/cache(\/|$)/i,
  // .NET user secrets (Windows: %APPDATA%\Microsoft\UserSecrets, macOS/Linux: ~/.microsoft/usersecrets)
  /(^|\/)(Microsoft\/UserSecrets|\.microsoft\/usersecrets)(\/|$)/i,
  // Package registry, Docker and Git credential stores
  /(^|\/)\.npmrc$/i,
  /(^|\/)(AppData\/Roaming\/NuGet|\.nuget\/NuGet)\/NuGet\.Config$/i,
  /(^|\/)\.docker\/config\.json$/i,
  /(^|\/)\.git-credentials$/i,
  // Ricochet local data/credential stores (never matches a source repo like C:/GitHub/Ricochet/)
  /(^|\/)\.ricochet(\/|$)/i,
  /(^|\/)environments\/local\.ya?ml$/i,
  /(^|\/)(?:AppData\/(?:Roaming|Local)|%(?:LOCAL)?APPDATA%|\$env:(?:LOCAL)?APPDATA|Library\/Application Support|\.config|\.local\/share)\/(?:ricochet|dev\.ricochet\.app)(\/|$)/i,
  /^\/proc\/[^/]+\/environ$/i,
];

const protectedGuardrailPatterns = [
  /(^|\/)\.(cursor|grok)\/hooks\.json$/i,
  /(^|\/)\.(cursor|grok)\/hooks\/safety-guard\.mjs$/i,
  /(^|\/)\.(cursor|grok)\/tools\/api-call\.mjs$/i,
  /(^|\/)\.cursorignore$/i,
];

function isSensitivePath(p) {
  const rawUnix = String(p || "").replace(/\\/g, "/");
  const norm = normalizePath(p);
  return (
    sensitiveFilePatterns.some((re) => re.test(norm) || re.test(rawUnix))
  );
}

function isProtectedGuardrailPath(p) {
  const rawUnix = String(p || "").replace(/\\/g, "/");
  const norm = normalizePath(p);
  return protectedGuardrailPatterns.some((re) => re.test(norm) || re.test(rawUnix));
}

// 1. Inspect file tools (Read, Write, Edit, Delete, Grep, StrReplace, MultiStrReplace)
const pathCandidates = [
  input.file_path,
  input.path,
  input.TargetFile,
  input.glob,
].filter((v) => typeof v === "string" && v.trim().length > 0);

const isMutatingFileTool = /^(Write|Edit|Delete|search_replace|StrReplace|MultiStrReplace)$/i.test(toolName);

for (const candidate of pathCandidates) {
  if (isSensitivePath(candidate)) {
    deny(`Blocked direct AI access to sensitive file: ${normalizePath(candidate)}. Use api-call.mjs with {{placeholders}} instead.`);
  }
  if (isMutatingFileTool && isProtectedGuardrailPath(candidate)) {
    deny(`Blocked AI modification of safety guardrail file: ${normalizePath(candidate)}. Edit manually if policy changes are needed.`);
  }
}

// 2. Inspect shell commands
const cmd = String(input.command || input.CommandLine || "").trim();
if (!cmd) allow();

const normalizedCmd = cmd.replace(/\\/g, "/");

// Extract path-like tokens (stripping shell quotes and splitting on = and @) to defeat
// ./, ../, quote-splitting (.cur""sor), and --flag=path / --vars @path bypasses
function extractNormalizedTokens(command) {
  const rough = command.split(/\s+/).filter(Boolean);
  const tokens = [];
  for (const rawTok of rough) {
    const unquoted = rawTok.replace(/["']/g, "").replace(/\\/g, "/");
    tokens.push(unquoted);
    if (unquoted.includes("=")) {
      for (const part of unquoted.split("=")) {
        if (part) tokens.push(part);
      }
    }
    if (unquoted.startsWith("@") && unquoted.length > 1) {
      tokens.push(unquoted.slice(1));
    }
  }
  return tokens;
}

const cmdTokens = extractNormalizedTokens(cmd);

// 2a. Block shell commands modifying/deleting safety guardrail files
const touchesGuardrailPath = cmdTokens.some((tok) => isProtectedGuardrailPath(tok));
if (touchesGuardrailPath) {
  const redirectsToGuardrail =
    /(?:>>?|\btee\b)\s*(?:-a\s+)?["']?[^\s"'&|;]*(?:\.(?:cursor|grok)\/(?:hooks\.json|hooks\/safety-guard\.mjs|tools\/api-call\.mjs)|\.cursorignore)/i.test(
      normalizedCmd
    );
  const isMutatingShellOp =
    /(?:^|[\s;|&])(?:rm|del|erase|rd|rmdir|Remove-Item|ri|mv|Move-Item|cp|Copy-Item|Set-Content|Add-Content|Out-File|sed\s+-i|chmod|chown|truncate)\b/i.test(cmd);
  if (redirectsToGuardrail || isMutatingShellOp) {
    deny("Blocked shell command modifying or deleting safety guardrail files (.cursor/hooks.json, safety-guard.mjs, api-call.mjs, .cursorignore).");
  }
}

// 2b. Block shell commands referencing sensitive secret files UNLESS it is a clean single invocation of our api-call.mjs
const touchesSecretPath =
  cmdTokens.some((tok) => isSensitivePath(tok)) ||
  /\.(cursor|grok)\/local\b/i.test(normalizedCmd) ||
  /postman.*env.*\.json/i.test(normalizedCmd) ||
  /(?:^|[\s"'=/])\.env(?=$|[\s"'/]|(?:\.(?!example|sample|template)))/i.test(normalizedCmd) ||
  /appsettings\.Production\.json/i.test(normalizedCmd) ||
  // Paths with spaces (%APPDATA%\GitHub CLI\hosts.yml, macOS Library/Application Support/dev.ricochet.app) are split apart by the token scan above.
  /(?:\.config\/gh|GitHub CLI)\/hosts\.ya?ml/i.test(cmd.replace(/["']/g, "").replace(/\\/g, "/")) ||
  /Library\/Application Support\/(?:ricochet|dev\.ricochet\.app)(?=\/|$|\s)/i.test(cmd.replace(/["']/g, "").replace(/\\/g, "/")) ||
  /\.(pem|key|pfx|p12)(?=$|[\s"'/])/i.test(normalizedCmd);

const hasShellMeta = /[\r\n;&|`<>]|\$\(|\$\{/.test(cmd);
const isCleanApiRunner =
  /^\s*node(?:\.exe)?\s+["']?(?:(?:\.\/)?\.(?:cursor|grok)\/tools\/api-call\.mjs|(?:~|\$HOME|%USERPROFILE%|\$env:USERPROFILE)\/\.(?:cursor|grok)\/tools\/api-call\.mjs)["']?(?:\s|$)/i.test(
    normalizedCmd
  );

const isAllowedApiEnvPath = (p) => {
  const norm = normalizePath(p);
  return (
    /(^|\/)\.(cursor|grok)\/local\/[^/]+$/i.test(norm) ||
    /(^|\/)postman.*env.*\.json$/i.test(norm) ||
    /(^|\/)api\.env$/i.test(norm)
  );
};

// "Ask" outcomes are decided last, so a command that also trips a deny rule is refused
// outright instead of being offered to the user for approval.
let pendingAsk = null;
if (/(?:^|\s)(?:[^\s]*api-call\.mjs|rico(?:\.exe|\.cmd)?)\b/i.test(normalizedCmd) && /(?:^|\s)--allow-prod-write(?:\s|$)/i.test(cmd)) {
  pendingAsk = "API runner was invoked with --allow-prod-write. Approve only if you explicitly intend to mutate a production-like API.";
}

function finish() {
  if (pendingAsk) ask(pendingAsk);
  allow();
}

if (isCleanApiRunner && !hasShellMeta) {
  // Never allow api-call.mjs to read arbitrary secret files via --body-file, --graphql-file, --vars @file, or --env-file
  for (let i = 0; i < cmdTokens.length; i++) {
    const t = cmdTokens[i];
    if (/^(--body-file|--graphql-file|--vars)$/i.test(t) && i + 1 < cmdTokens.length) {
      const val = cmdTokens[i + 1].replace(/^@/, "");
      if (isSensitivePath(val)) {
        deny(`Blocked passing sensitive file (${val}) to api-call.mjs ${t}.`);
      }
    }
    if (/^--env-file$/i.test(t) && i + 1 < cmdTokens.length) {
      const val = cmdTokens[i + 1];
      if (!isAllowedApiEnvPath(val)) {
        deny(`Blocked passing non-Postman env file (${val}) to api-call.mjs --env-file.`);
      }
    }
  }
  finish();
}

if (touchesSecretPath) {
  deny("Blocked shell command referencing local secret/Postman/.env/key files. Use `node .cursor/tools/api-call.mjs` with {{placeholders}}.");
}

// 2c. Block destructive filesystem, Git, DB, IaC, and AWS commands (handling global flags, .exe suffixes, and PowerShell abbreviations)
const isRecursiveForceRm =
  /\brm(?:\.exe)?\b/i.test(cmd) &&
  /(?:^|\s)(?:-[a-zA-Z]*[rR][a-zA-Z]*|--recursive|-rec(?:urse)?)(?:\s|$)/i.test(cmd) &&
  /(?:^|\s)(?:-[a-zA-Z]*[fF][a-zA-Z]*|--force|-fo(?:rce)?)(?:\s|$)/i.test(cmd);

if (isRecursiveForceRm) {
  deny(`Blocked destructive rm command: ${cmd}`);
}

const isRecursiveForceWindowsDelete =
  /\b(Remove-Item|ri|del|erase|rd|rmdir)(?:\.exe)?\b/i.test(cmd) &&
  (/(?:^|\s)-r(?:ec(?:urse)?)?\b/i.test(cmd) || /(?:^|\s)\/s(?=\b|\/)/i.test(cmd) || /\/q\/s\b/i.test(cmd)) &&
  (/(?:^|\s)-fo?(?:rce)?\b/i.test(cmd) || /(?:^|\s)\/q(?=\b|\/)/i.test(cmd) || /\/s\/q\b/i.test(cmd));

if (isRecursiveForceWindowsDelete) {
  deny(`Blocked destructive Windows delete command: ${cmd}`);
}

// Read-only search commands may legitimately mention SQL keywords (grep -rn "DROP TABLE" src/).
const isSearchOnly =
  !hasShellMeta &&
  /^\s*(?:grep|egrep|fgrep|rg|ag|ack|findstr|Select-String|sls|git(?:\.exe)?\s+(?:log|grep|show|diff|blame))\b/i.test(cmd);

const gitPrefix = "\\bgit(?:\\.exe)?\\s+(?:(?:-[cC]|--git-dir|--work-tree|--namespace)\\s+\\S+\\s+|-[^\\s]+\\s+)*";
const awsPrefix = "\\baws(?:\\.exe|\\.cmd)?\\s+(?:(?:--profile|--region|--endpoint-url|--output|--color|--cli-read-timeout|--cli-connect-timeout)\\s+\\S+\\s+|-[^\\s]+\\s+)*";

const blockedCommands = [
  {
    // Short flags must stand alone (-f, -fu, -d), so branch names like feature/AB-12-f are not mistaken for -f.
    re: new RegExp(`${gitPrefix}push\\b.*(--force\\b|--force-with-lease\\b|\\s-[a-zA-Z]*[fd][a-zA-Z]*(?=\\s|$)|\\s\\+[^\\s]+|--mirror\\b|--delete\\b|\\s:[^\\s]+)`, "i"),
    msg: "Force-pushing, mirror-pushing, or deleting remote refs is blocked by project safety policy.",
  },
  {
    re: new RegExp(`${gitPrefix}reset\\b.*\\s--hard\\b`, "i"),
    msg: "git reset --hard is blocked by project safety policy.",
  },
  {
    re: new RegExp(`${gitPrefix}clean\\b.*(?:\\s-[a-zA-Z]*f[a-zA-Z]*(?=\\s|$)|\\s--force\\b)`, "i"),
    msg: "git clean -f is blocked by project safety policy.",
  },
  {
    re: new RegExp(`${gitPrefix}branch\\b.*(?:\\s-D\\b|\\s--delete\\b.*\\s--force\\b|\\s--force\\b.*\\s--delete\\b)`),
    msg: "git branch -D is blocked by project safety policy.",
  },
  {
    re: /\b(cdk|terraform|tofu)(?:\.exe|\.cmd)?\b.*\bdestroy\b/i,
    msg: "Destructive IaC destroy commands are blocked.",
  },
  {
    re: /\b(terraform|tofu)(?:\.exe|\.cmd)?\b.*\bapply\b.*\s-destroy\b/i,
    msg: "Destructive terraform/tofu apply -destroy commands are blocked.",
  },
  {
    re: /\bdotnet(?:\.exe)?\s+ef\s+database\s+(drop|update\s+0)\b/i,
    msg: "Dropping or resetting databases via EF Core CLI is blocked.",
  },
  {
    re: /\b(DROP\s+(TABLE|DATABASE|SCHEMA)|TRUNCATE\s+TABLE)\b/i,
    msg: "Destructive SQL DROP/TRUNCATE commands are blocked.",
    skipForSearch: true,
  },
  {
    re: new RegExp(`${awsPrefix}\\S+\\s+(delete|terminate|purge|remove|deregister|destroy)-[a-z0-9-]+\\b`, "i"),
    msg: "Destructive AWS CLI commands are blocked.",
  },
  {
    re: new RegExp(`${awsPrefix}s3\\s+(rb|rm)\\b`, "i"),
    msg: "Destructive AWS S3 removal commands are blocked.",
  },

  // Commands that print a credential into the chat (and the model provider's logs)
  {
    re: /\bgh(?:\.exe)?\s+auth\s+(?:token\b|status\b.*\s(?:-t|--show-token)(?=\s|$))/i,
    msg: "Printing the GitHub CLI token is blocked. gh commands authenticate on their own.",
    skipForSearch: true,
  },
  {
    re: /\baz(?:\.cmd|\.exe)?\s+(?:account\s+get-access-token|keyvault\s+secret\s+(?:show|download))\b/i,
    msg: "Printing Azure access tokens or Key Vault secret values is blocked.",
    skipForSearch: true,
  },
  {
    re: new RegExp(
      `${awsPrefix}(?:secretsmanager\\s+get-secret-value|ssm\\s+get-parameters?\\b.*--with-decryption|configure\\s+export-credentials|configure\\s+get\\s+\\S*(?:secret|token|key)|sts\\s+get-session-token)\\b`,
      "i"
    ),
    msg: "Printing AWS secrets or credentials is blocked.",
    skipForSearch: true,
  },
  {
    re: /\b(?:dotnet(?:\.exe)?\s+user-secrets\s+list|git(?:\.exe)?\s+credential(?:-\S+)?\s+(?:fill|get))\b/i,
    msg: "Printing .NET user secrets or Git credentials is blocked.",
    skipForSearch: true,
  },
  {
    re: /\brico(?:\.exe|\.cmd)?\b(?:.*\s(?:--include-secrets|--show-secrets|--reveal(?:-secrets)?|--unredacted|--dump-secrets)(?=\s|$)|\s+secrets?\s+(?:set|delete|rm)\b)/i,
    msg: "Printing, unredacting, or mutating Ricochet OS keychain secrets via rico is blocked. Use `rico vars` / `rico secrets check` and {{placeholders}}.",
    skipForSearch: true,
  },
  {
    // Bare env/printenv/set/export -p dump every variable; `env FOO=1 cmd` and `set -e` still run.
    re: /(?:^|[;&|(]\s*|\/c\s+)(?:env|printenv|set|export\s+-p|declare\s+-x)\s*(?=$|[|;&>)])/i,
    msg: "Dumping all environment variables is blocked (they often hold tokens). Ask for a specific, non-secret variable instead.",
  },
  {
    re: /\bprintenv\s+[A-Za-z0-9_]*(?:token|secret|password|passwd|api_?key|access_?key|private_?key|conn(?:ection)?_?str(?:ing)?)/i,
    msg: "Printing a secret environment variable is blocked.",
  },
  {
    re: /(?:\b(?:Get-ChildItem|gci|ls|dir|Get-Item|gi)\s+env:|\[(?:System\.)?Environment\]::GetEnvironmentVariables\s*\()/i,
    msg: "Dumping all environment variables is blocked (they often hold tokens). Ask for a specific, non-secret variable instead.",
  },

  // GitHub and Azure DevOps: irreversible or bypasses review
  {
    re: /\bgh(?:\.exe)?\s+pr\s+merge\b.*\s--admin(?=\s|$)/i,
    msg: "gh pr merge --admin bypasses branch protection and is blocked.",
    skipForSearch: true,
  },
  {
    re: /\bgh(?:\.exe)?\s+[a-z-]+\s+delete(?:-asset)?\b/i,
    msg: "Deleting GitHub repos, releases, secrets, runs, or other resources via gh is blocked.",
    skipForSearch: true,
  },
  {
    re: /\bgh(?:\.exe)?\s+repo\s+edit\b.*--visibility[\s=]+public\b/i,
    msg: "Making a repository public via gh is blocked.",
    skipForSearch: true,
  },
  {
    re: /\bgh(?:\.exe)?\s+api\b.*(?:-X|--method)[\s=]*DELETE\b/i,
    msg: "DELETE requests via gh api are blocked.",
    skipForSearch: true,
  },
  {
    re: /\baz(?:\.cmd|\.exe)?\s+(?:[a-z0-9-]+\s+){1,4}(?:delete|purge)\b/i,
    msg: "Destructive Azure CLI / Azure DevOps delete and purge commands are blocked.",
    skipForSearch: true,
  },

  // Publishing packages
  {
    // Flags (and one flag value, e.g. -w pkg) may sit between the tool and the verb; `npm run publish-docs` is fine.
    re: /\b(?:(?:npm|pnpm|yarn)(?:\.cmd|\.exe)?\s+(?:npm\s+)?(?:-\S+\s+(?:[^-\s]\S*\s+)?)*(?:publish|unpublish)|(?:dotnet(?:\.exe)?\s+)?nuget(?:\.exe)?\s+(?:push|delete))(?=\s|$)/i,
    msg: "Publishing, unpublishing, or deleting packages is blocked. Release through CI.",
    skipForSearch: true,
  },
];

// Pushing straight to the default branch skips the PR workflow, but solo repos may do it on purpose: ask.
const pushToDefaultBranch = new RegExp(
  `${gitPrefix}push\\b.*\\s(?:[^\\s:]*:)?(?:refs/heads/)?(?:main|master)(?=[\\s;&|]|$)`,
  "i"
);
const bareGitPush = /^\s*git(?:\.exe)?\s+push\b(.*)$/i.exec(cmd);
let pushTargetsDefault = pushToDefaultBranch.test(cmd);
if (!pushTargetsDefault && bareGitPush && !hasShellMeta) {
  // `git push` / `git push origin` push the current branch, so check which one that is.
  const positionals = bareGitPush[1].split(/\s+/).filter((t) => t && !t.startsWith("-"));
  if (positionals.length <= 1 || (positionals.length === 2 && positionals[1] === "HEAD")) {
    const roots = payload.workspace_roots;
    const cwd = payload.cwd || (Array.isArray(roots) && roots[0]) || process.cwd();
    const head = spawnSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd, encoding: "utf8", timeout: 2000 });
    pushTargetsDefault = head.status === 0 && /^(main|master)$/.test(head.stdout.trim());
  }
}
if (pushTargetsDefault) {
  pendingAsk ??= "This pushes straight to main/master. Approve only if this repo does not use pull requests; otherwise push a branch and run /create-pr.";
}

// Referencing a secret-named variable may echo its value into the chat.
const secretVarRef =
  /\$env:[A-Za-z0-9_]*(?:token|secret|password|passwd|api_?key|access_?key|private_?key|conn(?:ection)?_?str(?:ing)?)/i.test(cmd) ||
  /(?:\$\{?|%)[A-Z0-9_]*(?:TOKEN|SECRET|PASSWORD|PASSWD|API_?KEY|ACCESS_KEY|PRIVATE_KEY|CONNECTION_STRING)/.test(cmd);
if (secretVarRef) {
  pendingAsk ??= "This command references a secret-looking environment variable, whose value may be printed into the chat. Approve only if it is passed to a tool, not echoed.";
}

// Applying migrations changes whatever database the connection string points at, which may be shared.
// (`database update 0` and `database drop` are denied outright below.)
if (!isSearchOnly && /\bdotnet(?:\.exe)?\s+ef\s+database\s+update\b|\bUpdate-Database\b/i.test(cmd)) {
  pendingAsk ??= "This applies EF Core migrations to the database the current connection string points at. Approve only for your local database, never a shared dev, non-prod, or prod one.";
}

if (/\bgh(?:\.exe)?\s+pr\s+merge\b/i.test(cmd)) {
  pendingAsk ??= "This merges a pull request. Approve only if you meant to merge it now.";
}

for (const rule of blockedCommands) {
  if (rule.skipForSearch && isSearchOnly) continue;
  if (rule.re.test(cmd)) {
    deny(`${rule.msg} Command: ${cmd}`);
  }
}

finish();
