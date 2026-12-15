#!/usr/bin/env node
/**
 * Defense-in-depth PreToolUse tripwire for Grok Build (Desktop & CLI).
 * Note: This is a guardrail, not a hard OS sandbox. Pair with api-call.mjs
 * ALLOWED_HOSTS, dev-only tokens, read-only AWS SSO, and .cursorignore.
 */
import fs from "node:fs";

const raw = fs.readFileSync(0, "utf8").trim();
if (!raw) process.exit(0);

let payload;
try {
  payload = JSON.parse(raw);
} catch {
  process.exit(0);
}

const input = payload.toolInput || payload.tool_input || {};

function deny(reason) {
  process.stdout.write(JSON.stringify({ decision: "deny", reason }) + "\n");
  process.exit(2);
}

const sensitiveFilePatterns = [
  /(^|\/)\.env($|\.(?!example|sample|template))/i,
  /(^|\/)\.(cursor|grok)\/local(\/|$)/i,
  /postman.*env.*\.json$/i,
  /appsettings\.Production\.json$/i,
  /\.pem$|\.key$|\.pfx$/i,
];

// 1. Block Read/Edit/Write tools from accessing sensitive local/prod secret files
const targetPath = String(input.file_path || input.path || input.TargetFile || "").replace(/\\/g, "/");
if (targetPath && sensitiveFilePatterns.some((re) => re.test(targetPath))) {
  deny(`Blocked direct AI access to sensitive file: ${targetPath}. Use api-call.mjs with {{placeholders}} instead.`);
}

// 2. Inspect shell commands
const cmd = String(input.command || input.CommandLine || "").trim();
if (!cmd) process.exit(0);

const normalizedCmd = cmd.replace(/\\/g, "/");

// 2a. Block ANY shell command referencing local secret/Postman files UNLESS it is a clean single invocation of api-call.mjs
const touchesSecretPath =
  /\.(cursor|grok)\/local\b/i.test(normalizedCmd) ||
  /postman.*env.*\.json/i.test(normalizedCmd) ||
  /(?:^|[\s"'=])\.env(?=$|[\s"'/]|(?:\.(?!example|sample|template)))/i.test(normalizedCmd) ||
  /appsettings\.Production\.json/i.test(normalizedCmd);

if (touchesSecretPath) {
  const hasShellMeta = /[;&|`]|\$\(/.test(cmd);
  const isCleanApiRunner = /^\s*node\s+["']?[^\s"']*api-call\.mjs["']?(\s|$)/i.test(normalizedCmd);
  if (!isCleanApiRunner || hasShellMeta) {
    deny("Blocked shell command referencing local secret/Postman/.env files. Use `node .cursor/tools/api-call.mjs` with {{placeholders}}.");
  }
}

// 2b. Block destructive Git, filesystem, DB, IaC, and AWS commands (including split flags & refspec pushes)
const isRecursiveForceRm =
  /\brm\b/i.test(cmd) &&
  /(?:^|\s)(?:-[a-zA-Z]*[rR][a-zA-Z]*|--recursive)(?:\s|$)/.test(cmd) &&
  /(?:^|\s)(?:-[a-zA-Z]*f[a-zA-Z]*|--force)(?:\s|$)/.test(cmd);

if (isRecursiveForceRm) {
  deny(`Blocked destructive rm command: ${cmd}`);
}

const isRecursiveForceRemoveItem =
  /\b(Remove-Item|ri|del|erase|rd|rmdir)\b/i.test(cmd) &&
  (/\s-Recurse\b/i.test(cmd) || /\s\/s\b/i.test(cmd)) &&
  (/\s-Force\b/i.test(cmd) || /\s\/q\b/i.test(cmd));

if (isRecursiveForceRemoveItem) {
  deny(`Blocked destructive Windows delete command: ${cmd}`);
}

const blockedCommands = [
  { re: /\bgit\s+push\b.*(--force\b|-f\b|\s\+[^\s]+)/i, msg: "Force-pushing (including +refspec) is blocked by project safety policy." },
  { re: /\bgit\s+reset\s+--hard\b/i, msg: "git reset --hard is blocked by project safety policy." },
  { re: /\bgit\s+clean\b.*(?:-[a-zA-Z]*f|--force)/i, msg: "git clean -f is blocked by project safety policy." },
  { re: /\bgit\s+branch\b.*\s-D\b/, msg: "git branch -D is blocked by project safety policy." },
  { re: /\b(cdk|terraform|tofu)\s+destroy\b/i, msg: "Destructive IaC destroy commands are blocked." },
  { re: /\bdotnet\s+ef\s+database\s+drop\b/i, msg: "Dropping databases via EF Core CLI is blocked." },
  { re: /\bDROP\s+(TABLE|DATABASE|SCHEMA)\b/i, msg: "Destructive SQL DROP commands are blocked." },
  { re: /\baws\s+\S+\s+(delete|terminate|purge|remove|deregister|destroy)-[a-z0-9-]+\b/i, msg: "Destructive AWS CLI commands are blocked." },
  { re: /\baws\s+s3\s+(rb|rm)\b/i, msg: "Destructive AWS S3 removal commands are blocked." },
];

for (const rule of blockedCommands) {
  if (rule.re.test(cmd)) {
    deny(`${rule.msg} Command: ${cmd}`);
  }
}

process.exit(0);
