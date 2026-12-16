// Smoke tests for sync-global and init-repo in throwaway folders.
// macOS/Linux run the .sh scripts (CI's macOS runner uses the stock /bin/bash 3.2, like a work MacBook);
// Windows runs the .ps1 scripts in Windows PowerShell 5.1.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const REPO = fileURLToPath(new URL("..", import.meta.url));
const IS_WINDOWS = process.platform === "win32";
const BASH = process.platform === "darwin" ? "/bin/bash" : "bash";

const repoItems = (dir) => fs.readdirSync(path.join(REPO, dir)).map((n) => `${dir}/${n}`);

let tmp;
before(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "install-scripts-test-"));
});
after(() => {
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
});

function runScript(name, args, env) {
  const res = IS_WINDOWS
    ? spawnSync(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", path.join(REPO, "scripts", `${name}.ps1`), ...args],
        { encoding: "utf8", env: { ...process.env, ...env }, timeout: 120000 }
      )
    : spawnSync(BASH, [path.join(REPO, "scripts", `${name}.sh`), ...args], {
        encoding: "utf8",
        env: { ...process.env, ...env },
        timeout: 120000,
      });
  assert.equal(res.status, 0, `${name} failed:\n${res.stdout}\n${res.stderr}`);
  return res.stdout;
}

function sync(home, extraArgs = []) {
  const cursorHome = path.join(home, ".cursor");
  const grokHome = path.join(home, ".grok");
  const args = IS_WINDOWS
    ? extraArgs.map((a) => ({ "--include-rules": "-IncludeRules", "--include-legacy-grok-cli": "-IncludeLegacyGrokCli", "--dry-run": "-DryRun" })[a] || a)
    : ["--copy", ...extraArgs];
  const out = runScript("sync-global", args, { USERPROFILE: home, HOME: home, CURSOR_HOME: cursorHome, GROK_HOME: grokHome });
  return { out, cursorHome, grokHome };
}

const readManifest = (root) =>
  fs.readFileSync(path.join(root, ".grok-build-config.manifest"), "utf8").split(/\r?\n/).filter(Boolean);

test("sync-global installs everything and records it in the manifest", () => {
  const home = path.join(tmp, "home1");
  fs.mkdirSync(home);
  const { cursorHome } = sync(home);
  const manifest = readManifest(cursorHome);
  for (const item of [...repoItems("skills"), ...repoItems("agents"), ...repoItems("tools")]) {
    assert.ok(manifest.includes(item), `manifest missing ${item}`);
    assert.ok(fs.existsSync(path.join(cursorHome, item)), `${item} was not installed`);
  }
  assert.ok(!manifest.some((l) => l.startsWith("rules/")), "rules are only synced with --include-rules");
});

test("sync-global prunes stale items it installed, and nothing else", () => {
  const home = path.join(tmp, "home2");
  fs.mkdirSync(home);
  const { cursorHome } = sync(home, ["--include-rules"]);

  // A skill this repo used to ship, one the user made, and entries that must never be followed.
  fs.mkdirSync(path.join(cursorHome, "skills", "old-skill"), { recursive: true });
  fs.mkdirSync(path.join(cursorHome, "skills", "my-own-skill"), { recursive: true });
  fs.writeFileSync(path.join(home, "outside.txt"), "keep me");
  fs.appendFileSync(
    path.join(cursorHome, ".grok-build-config.manifest"),
    "skills/old-skill\n../outside.txt\nskills/../../outside.txt\n"
  );

  const dry = sync(home, ["--dry-run"]);
  assert.match(dry.out, /Would remove stale .*old-skill/);
  assert.ok(fs.existsSync(path.join(cursorHome, "skills", "old-skill")), "dry run must not delete");

  // Without --include-rules, the rules entries are carried over rather than pruned.
  sync(home);
  assert.ok(!fs.existsSync(path.join(cursorHome, "skills", "old-skill")), "stale skill was not removed");
  assert.ok(fs.existsSync(path.join(cursorHome, "skills", "my-own-skill")), "user's own skill was removed");
  assert.ok(fs.existsSync(path.join(home, "outside.txt")), "a ../ manifest entry was followed");
  assert.ok(fs.existsSync(path.join(cursorHome, "rules", "00-workflow-core.mdc")), "rules were pruned on a run without rules");
  const manifest = readManifest(cursorHome);
  assert.ok(manifest.includes("rules/00-workflow-core.mdc"));
  assert.ok(!manifest.some((l) => l.includes("..") || l === "skills/old-skill"));
});

test("sync-global legacy mode mirrors only the two core rules as .md into ~/.grok", () => {
  const home = path.join(tmp, "home3");
  fs.mkdirSync(home);
  const { grokHome } = sync(home, ["--include-rules", "--include-legacy-grok-cli"]);
  assert.deepEqual(fs.readdirSync(path.join(grokHome, "rules")).sort(), ["00-workflow-core.md", "05-coding-standards.md"]);
  const core = fs.readFileSync(path.join(grokHome, "rules", "00-workflow-core.md"), "utf8");
  assert.ok(!core.startsWith("---"), "frontmatter should be stripped for the TUI");
  assert.ok(readManifest(grokHome).includes("rules/05-coding-standards.md"));
});

test("init-repo sets up a repo, ignores local files, and is safe to re-run", () => {
  const target = path.join(tmp, "work-repo");
  fs.mkdirSync(target);
  assert.equal(spawnSync("git", ["init", "-q", target]).status, 0, "git init failed");
  const args = IS_WINDOWS ? ["-TargetRepo", target, "-IncludeLegacyGrokCli"] : [target, "--include-legacy-grok-cli"];
  runScript("init-repo", args, {});
  runScript("init-repo", args, {});

  for (const agent of repoItems("agents")) {
    assert.ok(fs.existsSync(path.join(target, ".cursor", agent)), `missing .cursor/${agent}`);
  }
  assert.ok(fs.existsSync(path.join(target, ".cursor", "hooks.json")));
  for (const tool of repoItems("tools")) {
    assert.ok(fs.existsSync(path.join(target, ".cursor", tool)), `missing .cursor/${tool}`);
  }
  assert.ok(!fs.existsSync(path.join(target, ".grok", "hooks.json")), "the TUI never reads .grok/hooks.json");

  const gitignore = fs.readFileSync(path.join(target, ".gitignore"), "utf8").split(/\r?\n/);
  for (const entry of [".cursor/local/", ".grok/local/", ".grok/plans/", ".grok/retros/inbox.md"]) {
    assert.equal(gitignore.filter((l) => l === entry).length, 1, `${entry} should appear exactly once in .gitignore`);
  }
  const ignored = spawnSync("git", ["-C", target, "check-ignore", "-q", ".grok/plans/AB1.md"]);
  assert.equal(ignored.status, 0, "plans are not git-ignored");

  const agentsMd = fs.readFileSync(path.join(target, "AGENTS.md"), "utf8");
  assert.match(agentsMd, /Gold-Standard Reference Examples/);
  assert.match(agentsMd, /Deprecation Syntax/);
  assert.match(agentsMd, /GLOSSARY\.md/);
  assert.match(fs.readFileSync(path.join(target, "GLOSSARY.md"), "utf8"), /# Domain Glossary/);
});

test("init-repo never overwrites a curated glossary, not even with --force", () => {
  const target = path.join(tmp, "glossary-repo");
  fs.mkdirSync(path.join(target, "docs"), { recursive: true });
  const force = IS_WINDOWS ? ["-TargetRepo", target, "-Force"] : [target, "--force"];

  fs.writeFileSync(path.join(target, "GLOSSARY.md"), "**Settlement**: ours\n");
  runScript("init-repo", force, {});
  assert.equal(fs.readFileSync(path.join(target, "GLOSSARY.md"), "utf8"), "**Settlement**: ours\n");

  // A repo that keeps its glossary under docs/ does not get a second one at the root.
  fs.rmSync(path.join(target, "GLOSSARY.md"));
  fs.writeFileSync(path.join(target, "docs", "GLOSSARY.md"), "**Trade**: ours\n");
  runScript("init-repo", force, {});
  assert.ok(!fs.existsSync(path.join(target, "GLOSSARY.md")), "created a duplicate root GLOSSARY.md");
});

test("both adversarial reviewers share an identical body", () => {
  const body = (name) =>
    fs
      .readFileSync(path.join(REPO, "agents", `${name}.md`), "utf8")
      .replace(/\r\n/g, "\n")
      .split("-->")
      .slice(1)
      .join("-->")
      .trim();
  assert.equal(body("adversarial-reviewer"), body("adversarial-reviewer-claude"));
});
