// Runs hooks/safety-guard.mjs the way Grok Build does (JSON on stdin) and checks each decision.
// Add a case here whenever you change a rule: `node --test` from the repo root.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HOOK = fileURLToPath(new URL("../hooks/safety-guard.mjs", import.meta.url));

function runHook(stdin) {
  const res = spawnSync(process.execPath, [HOOK], { input: stdin, encoding: "utf8", timeout: 10000 });
  assert.equal(res.status, 0, `hook should always exit 0 (stderr: ${res.stderr})`);
  return JSON.parse(res.stdout.trim());
}

const shell = (command) => JSON.stringify({ tool_name: "Shell", tool_input: { command } });
const file = (tool, filePath) => JSON.stringify({ tool_name: tool, tool_input: { file_path: filePath } });
const grep = (p) => JSON.stringify({ tool_name: "Grep", tool_input: { pattern: "token", path: p } });

const API = "node .cursor/tools/api-call.mjs";

const cases = [
  // Fail closed on malformed input
  ["empty payload", "", "deny"],
  ["invalid JSON", "{not json", "deny"],

  // File tools: secrets
  ["Read Postman env (Windows path)", file("Read", "C:\\repo\\.cursor\\local\\postman.env.json"), "deny"],
  ["Read .env", file("Read", "src/.env"), "deny"],
  ["Read .env.local", file("Read", ".env.local"), "deny"],
  ["Read .env.example", file("Read", ".env.example"), "allow"],
  ["Read private key", file("Read", "certs/server.pem"), "deny"],
  ["Read ~/.aws/credentials", file("Read", "/Users/me/.aws/credentials"), "deny"],
  ["Grep inside .cursor/local", grep(".cursor/local"), "deny"],
  ["Grep inside .grok/local", grep(".grok/local/"), "deny"],
  ["Grep src", grep("src/"), "allow"],

  // File tools: guardrails
  ["Edit .cursor/hooks.json", file("Edit", ".cursor/hooks.json"), "deny"],
  ["Write safety-guard.mjs", file("Write", ".cursor/hooks/safety-guard.mjs"), "deny"],
  ["Edit api-call.mjs", file("Edit", ".cursor/tools/api-call.mjs"), "deny"],
  ["Read .cursor/hooks.json", file("Read", ".cursor/hooks.json"), "allow"],
  ["Edit source file", file("Edit", "src/app.ts"), "allow"],
  ["Write ticket plan", file("Write", ".grok/plans/AB12345.md"), "allow"],

  // Shell: everyday commands
  ["git status", shell("git status"), "allow"],
  ["dotnet test", shell("dotnet test --no-build"), "allow"],
  ["cat hooks.json", shell("cat .cursor/hooks.json"), "allow"],
  ["rm single file", shell("rm build.log"), "allow"],
  ["aws read-only", shell("aws --profile dev s3 ls"), "allow"],

  // Shell: secrets and guardrails
  ["cat Postman env", shell("cat .cursor/local/postman.env.json"), "deny"],
  ["quote-split secret path", shell('cat .cur""sor/local/postman.env.json'), "deny"],
  ["source .env", shell("source .env && npm start"), "deny"],
  ["overwrite hooks.json", shell("echo {} > .cursor/hooks.json"), "deny"],
  ["delete safety-guard", shell("rm .cursor/hooks/safety-guard.mjs"), "deny"],

  // Shell: api-call.mjs
  ["api-call GET", shell(`${API} --url "{{baseUrl}}/orders"`), "allow"],
  ["api-call URL with &", shell(`${API} --url "{{baseUrl}}/orders?a=1&b=2"`), "allow"],
  ["api-call --body-file env", shell(`${API} -X POST --url "{{baseUrl}}/x" --body-file .cursor/local/postman.env.json`), "deny"],
  ["api-call --body-file=env", shell(`${API} -X POST --url "{{baseUrl}}/x" --body-file=.cursor/local/postman.env.json`), "deny"],
  ["api-call --vars @env", shell(`${API} --url "{{baseUrl}}/graphql" --graphql "{ a }" --vars @.cursor/local/postman.env.json`), "deny"],
  ["api-call --env-file outside local", shell(`${API} --url "{{baseUrl}}/x" --env-file secrets/prod.json`), "deny"],
  ["api-call --env-file inside local", shell(`${API} --url "{{baseUrl}}/x" --env-file .cursor/local/staging.json`), "allow"],
  ["api-call --allow-prod-write", shell(`${API} -X POST --url "{{prodUrl}}/x" --allow-prod-write`), "ask"],
  [
    "api-call --allow-prod-write + secret body file (deny beats ask)",
    shell(`${API} -X POST --url "{{prodUrl}}/x" --allow-prod-write --body-file .cursor/local/postman.env.json`),
    "deny",
  ],

  // Shell & File tools: Ricochet (`rico`) CLI and local stores
  ["Read ~/.ricochet store", file("Read", "/Users/me/.ricochet/personal/call.yaml"), "deny"],
  ["Read Ricochet local env overrides", file("Read", "collections/api/environments/local.yaml"), "deny"],
  ["Read Ricochet AppData dev.ricochet.app", file("Read", "C:\\Users\\me\\AppData\\Roaming\\dev.ricochet.app\\app-state.json"), "deny"],
  ["Read Ricochet %APPDATA%", file("Read", "%APPDATA%\\dev.ricochet.app\\history\\index.json"), "deny"],
  ["Read Ricochet macOS Application Support", file("Read", "/Users/me/Library/Application Support/dev.ricochet.app/app-state.json"), "deny"],
  ["Read Ricochet Linux .config", file("Read", "/home/me/.config/dev.ricochet.app/app-state.json"), "deny"],
  ["Read Ricochet source repo file (no false positive)", file("Read", "C:\\GitHub\\Ricochet\\crates\\ricochet-cli\\src\\main.rs"), "allow"],
  ["cat Ricochet macOS Application Support (path with space)", shell('cat "/Users/me/Library/Application Support/dev.ricochet.app/app-state.json"'), "deny"],
  ["rico --version", shell("rico --version"), "allow"],
  ["rico workspaces", shell("rico workspaces --json"), "allow"],
  ["rico list", shell("rico list --json"), "allow"],
  ["rico vars", shell("rico vars --env dev --json"), "allow"],
  ["rico secrets check", shell("rico secrets check --env dev --json"), "allow"],
  ["rico run saved request", shell("rico run orders/list.yaml --env dev --safe --json"), "allow"],
  ["rico send ad-hoc GET", shell('rico send --env dev --method GET --url "{{baseUrl}}/orders?a=1&b=2" --safe --json'), "allow"],
  ["rico curl (masked default)", shell("rico curl orders/list.yaml --env dev"), "allow"],
  ["rico --allow-prod-write", shell("rico run orders/create.yaml --env prod --safe --allow-prod-write --json"), "ask"],
  ["rico curl --include-secrets", shell("rico curl orders/list.yaml --env dev --include-secrets"), "deny"],
  ["rico secrets delete", shell("rico secrets delete API_KEY"), "deny"],
  ["rico secrets set", shell("rico secrets set API_KEY --stdin"), "deny"],
  ["rico --include-secrets + --allow-prod-write (deny beats ask)", shell("rico run orders/create.yaml --env prod --allow-prod-write --include-secrets"), "deny"],
  ["rico --body-file secret", shell('rico send --env dev -X POST --url "{{baseUrl}}/x" --body-file .cursor/local/postman.env.json --safe'), "deny"],
  ["grep docs for rico curl --include-secrets", shell('grep -rn "rico curl --include-secrets" docs/'), "allow"],

  // Shell: git
  ["push --force", shell("git push --force"), "deny"],
  ["push -f", shell("git push -f origin main"), "deny"],
  ["push -fu", shell("git push -fu origin feature/x"), "deny"],
  ["push --force-with-lease", shell("git push --force-with-lease"), "deny"],
  ["push +refspec", shell("git push origin +main"), "deny"],
  ["push -d", shell("git push -d origin old-branch"), "deny"],
  ["push --delete", shell("git push origin --delete old-branch"), "deny"],
  ["push :ref", shell("git push origin :old-branch"), "deny"],
  ["push with -C global flag", shell("git -C ../repo push --force"), "deny"],
  ["push branch ending in -f", shell("git push origin feature/AB-12-f"), "allow"],
  ["push branch ending in -d", shell("git push -u origin fix/add-d"), "allow"],
  ["push -u", shell("git push -u origin feature/x"), "allow"],
  ["reset --hard", shell("git reset --hard HEAD~1"), "deny"],
  ["clean -fd", shell("git clean -fd"), "deny"],
  ["clean -xdf", shell("git clean -xdf"), "deny"],
  ["clean dry run on path with -f", shell("git clean -n src/my-folder"), "allow"],
  ["branch -D", shell("git branch -D feature/x"), "deny"],

  // Shell: SQL, search false positives
  ["grep for DROP TABLE", shell('grep -rn "DROP TABLE" src/'), "allow"],
  ["rg for TRUNCATE TABLE", shell('rg "TRUNCATE TABLE" migrations'), "allow"],
  ["git log --grep TRUNCATE", shell('git log --grep="TRUNCATE TABLE"'), "allow"],
  ["psql DROP TABLE", shell('psql -c "DROP TABLE users"'), "deny"],
  ["grep piped into psql DROP", shell('grep x file | psql -c "DROP TABLE users"'), "deny"],
  ["sqlcmd TRUNCATE", shell('sqlcmd -Q "TRUNCATE TABLE Orders"'), "deny"],

  // Shell: filesystem, IaC, cloud
  ["rm -rf", shell("rm -rf node_modules"), "deny"],
  ["rm -r -f", shell("rm -r -f dist"), "deny"],
  ["Remove-Item -Recurse -Force", shell("Remove-Item -Recurse -Force dist"), "deny"],
  ["rd /s /q", shell("rd /s /q dist"), "deny"],
  ["terraform destroy", shell("terraform destroy -auto-approve"), "deny"],
  ["cdk destroy", shell("npx cdk destroy MyStack"), "deny"],
  ["ef database drop", shell("dotnet ef database drop --force"), "deny"],
  ["ef database update", shell("dotnet ef database update --project src/Orders.Data"), "ask"],
  ["ef database update to a migration", shell('dotnet ef database update AddSettlements --connection "Server=localhost;Database=Orders"'), "ask"],
  ["Update-Database (Package Manager Console)", shell("Update-Database -Migration AddSettlements"), "ask"],
  ["ef database update 0 (deny beats ask)", shell("dotnet ef database update 0"), "deny"],
  ["ef migrations add", shell("dotnet ef migrations add AddSettlements --project src/Orders.Data"), "allow"],
  ["ef migrations script", shell("dotnet ef migrations script --idempotent -o .grok/plans/AB1-migration.sql"), "allow"],
  ["grep for database update", shell('grep -rn "dotnet ef database update" docs/'), "allow"],
  ["aws terminate", shell("aws --profile dev ec2 terminate-instances --instance-ids i-123"), "deny"],
  ["aws s3 rm", shell("aws s3 rm s3://bucket/key --recursive"), "deny"],

  // File tools: CLI and package-manager credential stores
  ["Read gh token (macOS/Linux)", file("Read", "/Users/me/.config/gh/hosts.yml"), "deny"],
  ["Read gh token (Windows)", file("Read", "C:\\Users\\me\\AppData\\Roaming\\GitHub CLI\\hosts.yml"), "deny"],
  ["Read Azure CLI token cache", file("Read", "C:\\Users\\me\\.azure\\msal_token_cache.json"), "deny"],
  ["Read Azure CLI config", file("Read", "/home/me/.azure/config"), "allow"],
  ["Grep AWS SSO cache", grep("/Users/me/.aws/sso/cache"), "deny"],
  ["Read .NET user secrets (Windows)", file("Read", "%APPDATA%\\Microsoft\\UserSecrets\\abc-123\\secrets.json"), "deny"],
  ["Read .NET user secrets (macOS)", file("Read", "/Users/me/.microsoft/usersecrets/abc-123/secrets.json"), "deny"],
  ["Read .npmrc", file("Read", "web/.npmrc"), "deny"],
  ["Read user NuGet.Config", file("Read", "C:\\Users\\me\\AppData\\Roaming\\NuGet\\NuGet.Config"), "deny"],
  ["Read repo nuget.config", file("Read", "nuget.config"), "allow"],
  ["Read Docker config", file("Read", "/home/me/.docker/config.json"), "deny"],
  ["Read .git-credentials", file("Read", "/home/me/.git-credentials"), "deny"],

  // Shell: credential stores and commands that print secrets
  ["cat gh token", shell("cat ~/.config/gh/hosts.yml"), "deny"],
  ["Get-Content gh token (path with space)", shell('Get-Content "$env:APPDATA\\GitHub CLI\\hosts.yml"'), "deny"],
  ["type .NET user secrets", shell("type %APPDATA%\\Microsoft\\UserSecrets\\abc\\secrets.json"), "deny"],
  ["cat /proc/self/environ", shell("cat /proc/self/environ"), "deny"],
  ["gh auth token", shell("gh auth token"), "deny"],
  ["gh auth status --show-token", shell("gh auth status --show-token"), "deny"],
  ["gh auth status", shell("gh auth status"), "allow"],
  ["az get-access-token", shell("az account get-access-token --resource https://management.azure.com"), "deny"],
  ["az keyvault secret show", shell("az keyvault secret show --vault-name kv --name db"), "deny"],
  ["az keyvault secret list", shell("az keyvault secret list --vault-name kv"), "allow"],
  ["aws get-secret-value", shell("aws --profile dev secretsmanager get-secret-value --secret-id db"), "deny"],
  ["aws ssm --with-decryption", shell("aws ssm get-parameter --name /app/db --with-decryption"), "deny"],
  ["aws ssm without decryption", shell("aws ssm get-parameter --name /app/region"), "allow"],
  ["aws configure get secret", shell("aws configure get aws_secret_access_key"), "deny"],
  ["aws configure get region", shell("aws configure get region"), "allow"],
  ["dotnet user-secrets list", shell("dotnet user-secrets list --project src/Api"), "deny"],
  ["dotnet user-secrets set", shell('dotnet user-secrets set "Feature:On" true'), "allow"],
  ["git credential fill", shell("git credential fill"), "deny"],
  ["grep docs for gh auth token", shell('grep -rn "gh auth token" docs/'), "allow"],

  // Shell: environment dumps and secret variables
  ["env", shell("env"), "deny"],
  ["env | grep", shell("env | grep AWS"), "deny"],
  ["printenv", shell("printenv"), "deny"],
  ["printenv secret", shell("printenv GITHUB_TOKEN"), "deny"],
  ["printenv HOME", shell("printenv HOME"), "allow"],
  ["cmd /c set", shell("cmd /c set"), "deny"],
  ["export -p", shell("export -p"), "deny"],
  ["Get-ChildItem env:", shell("Get-ChildItem env:"), "deny"],
  ["gci env:", shell("gci env: | sort Name"), "deny"],
  ["GetEnvironmentVariables", shell("[Environment]::GetEnvironmentVariables()"), "deny"],
  ["env FOO=1 cmd", shell("env NODE_ENV=test npm test"), "allow"],
  ["set -e", shell("set -e"), "allow"],
  ["npm run env-check", shell("npm run env-check"), "allow"],
  ["echo $GITHUB_TOKEN", shell("echo $GITHUB_TOKEN"), "ask"],
  ["echo $env:ApiKey", shell("Write-Output $env:ApiKey"), "ask"],
  ["echo %DB_PASSWORD%", shell("echo %DB_PASSWORD%"), "ask"],
  ["echo $HOME", shell("echo $HOME"), "allow"],

  // Shell: GitHub / Azure DevOps
  ["push to main", shell("git push origin main"), "ask"],
  ["push -u to master", shell("git push -u origin master"), "ask"],
  ["push HEAD:main", shell("git push origin HEAD:main"), "ask"],
  ["push branch named main-fix", shell("git push origin main-fix"), "allow"],
  ["push branch feature/main", shell("git push origin feature/main"), "allow"],
  ["force push to main (deny beats ask)", shell("git push -f origin main"), "deny"],
  ["gh pr merge", shell("gh pr merge 42 --squash"), "ask"],
  ["gh pr merge --admin", shell("gh pr merge 42 --squash --admin"), "deny"],
  ["gh repo delete", shell("gh repo delete org/repo --yes"), "deny"],
  ["gh release delete", shell("gh release delete v1.2.0"), "deny"],
  ["gh secret delete", shell("gh secret delete DEPLOY_KEY"), "deny"],
  ["gh repo make public", shell("gh repo edit --visibility public --accept-visibility-change-consequences"), "deny"],
  ["gh api DELETE", shell("gh api -X DELETE repos/org/repo/branches/main/protection"), "deny"],
  ["gh api --method=DELETE", shell("gh api --method=DELETE repos/org/repo/hooks/1"), "deny"],
  ["gh api GET", shell("gh api repos/org/repo/pulls/42/comments"), "allow"],
  ["gh pr view", shell("gh pr view 42 --json title,body"), "allow"],
  ["az group delete", shell("az group delete --name rg-dev --yes"), "deny"],
  ["az boards work-item delete", shell("az boards work-item delete --id 123 --yes"), "deny"],
  ["az keyvault secret purge", shell("az keyvault secret purge --vault-name kv --name x"), "deny"],
  ["az boards work-item show", shell("az boards work-item show --id 123"), "allow"],

  // Shell: publishing packages
  ["npm publish", shell("npm publish --access public"), "deny"],
  ["pnpm -r publish", shell("pnpm -r publish"), "deny"],
  ["npm -w pkg publish", shell("npm -w packages/ui publish"), "deny"],
  ["yarn npm publish", shell("yarn npm publish"), "deny"],
  ["npm unpublish", shell("npm unpublish my-pkg@1.0.0"), "deny"],
  ["dotnet nuget push", shell("dotnet nuget push bin/Release/x.nupkg --source nuget.org"), "deny"],
  ["nuget delete", shell("nuget delete MyPkg 1.0.0"), "deny"],
  ["npm run publish-docs", shell("npm run publish-docs"), "allow"],
  ["npm pack", shell("npm pack --dry-run"), "allow"],
  ["dotnet pack", shell("dotnet pack -c Release"), "allow"],
];

for (const [name, stdin, expected] of cases) {
  test(`${expected.toUpperCase()}: ${name}`, () => {
    const out = runHook(stdin);
    assert.equal(out.permission, expected, `got ${JSON.stringify(out)}`);
    if (expected === "deny") {
      // The standalone grok TUI reads decision/reason; the desktop app reads permission/agent_message.
      assert.equal(out.decision, "deny");
      assert.ok(out.reason && out.agent_message && out.user_message);
    }
    if (expected === "ask") {
      assert.ok(out.agent_message && out.user_message);
    }
  });
}

test("ASK: WriteShellStdin cannot be inspected", () => {
  const out = runHook(JSON.stringify({ tool_name: "WriteShellStdin", tool_input: { text: "y\n" } }));
  assert.equal(out.permission, "ask");
});

test("bare `git push` asks only when the current branch is main/master", async () => {
  const fs = await import("node:fs");
  const os = await import("node:os");
  const path = await import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "guard-push-"));
  try {
    const git = (...args) => {
      const r = spawnSync("git", args, { cwd: dir, encoding: "utf8" });
      assert.equal(r.status, 0, `git ${args.join(" ")} failed: ${r.stderr}`);
    };
    git("init", "-q");
    git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "--allow-empty", "-m", "init");
    const pushIn = (command) => JSON.stringify({ tool_name: "Shell", tool_input: { command }, cwd: dir });

    git("checkout", "-q", "-B", "main");
    assert.equal(runHook(pushIn("git push")).permission, "ask");
    assert.equal(runHook(pushIn("git push origin")).permission, "ask");
    assert.equal(runHook(pushIn("git push origin HEAD")).permission, "ask");

    git("checkout", "-q", "-b", "feature/AB123");
    assert.equal(runHook(pushIn("git push")).permission, "allow");
    assert.equal(runHook(pushIn("git push -u origin HEAD")).permission, "allow");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("hooks.json matcher covers every tool the guard inspects", async () => {
  const fs = await import("node:fs");
  const config = JSON.parse(fs.readFileSync(new URL("../hooks/hooks.json", import.meta.url), "utf8"));
  const matcher = config.hooks.preToolUse[0].matcher.split("|");
  for (const tool of ["Shell", "Bash", "Read", "Write", "Edit", "Delete", "Grep", "WriteShellStdin"]) {
    assert.ok(matcher.includes(tool), `matcher is missing ${tool}`);
  }
  assert.equal(config.hooks.preToolUse[0].failClosed, true);
});
