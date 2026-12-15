#!/usr/bin/env node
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

// 1. Block reading OR editing sensitive secret/prod/local Postman files
const targetPath = String(input.file_path || input.path || input.TargetFile || "").replace(/\\/g, "/");
if (targetPath) {
  const blockedFiles = [
    /(^|\/)\.env($|\.(?!example|sample|template))/i,
    /(^|\/)\.grok\/local\//i,
    /postman.*env.*\.json$/i,
    /appsettings\.Production\.json$/i,
    /\.pem$|\.key$|\.pfx$/i,
  ];
  if (blockedFiles.some((re) => re.test(targetPath))) {
    deny(`Blocked direct AI access to sensitive file: ${targetPath}. Use .grok/tools/api-call.mjs with {{placeholders}} instead.`);
  }
}

// 2. Block destructive shell / Git / AWS / IaC commands AND shell reads of local Postman secrets
const cmd = String(input.command || input.CommandLine || "");
if (cmd) {
  const blockedCommands = [
    { re: /\bgit\s+push\b.*(--force|-f\b)/i, msg: "Force-pushing is blocked by project safety policy." },
    { re: /\bgit\s+reset\s+--hard\b/i, msg: "git reset --hard is blocked by project safety policy." },
    { re: /\brm\s+-[a-z]*r[a-z]*f\b|\bRemove-Item\b.*-Recurse.*-Force/i, msg: "Recursive force-delete is blocked by project safety policy." },
    { re: /\b(cdk|terraform|tofu)\s+destroy\b/i, msg: "Destructive IaC destroy commands are blocked." },
    { re: /\baws\s+\S+\s+delete-[a-z0-9-]+\b/i, msg: "Destructive AWS CLI delete commands are blocked." },
    { re: /\baws\s+s3\s+(rb|rm)\b/i, msg: "Destructive AWS S3 removal commands are blocked." },
    { re: /\b(cat|type|Get-Content|more|less|head|tail|gc)\b.*(\.grok[\\/]+local|postman.*env.*\.json|\.env\b(?!\.example))/i, msg: "Reading local secret/Postman files into shell stdout is blocked. Use node .grok/tools/api-call.mjs --list-vars or {{placeholders}}." },
  ];

  for (const rule of blockedCommands) {
    if (rule.re.test(cmd)) {
      deny(`${rule.msg} Command: ${cmd}`);
    }
  }
}

process.exit(0);
