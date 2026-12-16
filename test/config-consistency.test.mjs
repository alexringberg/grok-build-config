// Static checks that skills, agents, tools, and the docs stay in step with each other.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import path from "node:path";

const REPO = fileURLToPath(new URL("..", import.meta.url));
const read = (rel) => fs.readFileSync(path.join(REPO, rel), "utf8").replace(/\r\n/g, "\n");

function frontmatter(rel) {
  const m = /^---\n([\s\S]*?)\n---\n/.exec(read(rel));
  assert.ok(m, `${rel} has no YAML frontmatter`);
  return Object.fromEntries(
    m[1]
      .split("\n")
      .map((l) => /^([\w-]+):\s*(.*)$/.exec(l))
      .filter(Boolean)
      .map(([, k, v]) => [k, v.replace(/^["']|["']$/g, "").trim()])
  );
}

const skills = fs.readdirSync(path.join(REPO, "skills")).map((dir) => ({ dir, fm: frontmatter(`skills/${dir}/SKILL.md`) }));
const agents = fs.readdirSync(path.join(REPO, "agents")).map((file) => ({ file, fm: frontmatter(`agents/${file}`) }));
const README = read("README.md");
const PLAYBOOK = read("PLAYBOOK.md");

test("every skill's frontmatter names its folder and has a description", () => {
  for (const { dir, fm } of skills) {
    assert.equal(fm.name, dir, `skills/${dir}/SKILL.md name should be "${dir}"`);
    assert.ok(fm.description && fm.description.length > 30, `skills/${dir} needs a real description`);
  }
});

test("every agent is read-only, pinned to a hyphenated model slug, and named after its file", () => {
  for (const { file, fm } of agents) {
    assert.equal(fm.name, file.replace(/\.md$/, ""), `agents/${file} name mismatch`);
    assert.equal(fm.readonly, "true", `agents/${file} must be readonly`);
    assert.match(fm.model ?? "", /^[a-z0-9]+(?:[-.][a-z0-9]+)*$/, `agents/${file} needs a model slug`);
    assert.doesNotMatch(fm.model, /^claude-.*\d\.\d/, `agents/${file}: Claude slugs use hyphens (claude-opus-5-5), not dots`);
  }
});

test("README and PLAYBOOK list every skill and agent", () => {
  for (const { dir } of skills) {
    assert.ok(README.includes(`/${dir}`), `README does not mention /${dir}`);
    assert.ok(PLAYBOOK.includes(`skills/${dir}/SKILL.md`), `PLAYBOOK does not link skills/${dir}/SKILL.md`);
  }
  for (const { file } of agents) {
    assert.ok(PLAYBOOK.includes(`agents/${file}`), `PLAYBOOK does not link agents/${file}`);
  }
});

test("skill and agent counts in the README match the repo", () => {
  const slash = skills.filter(({ fm }) => fm["disable-model-invocation"] === "true").length;
  for (const [, n] of README.matchAll(/\b(\d+) skills\b/g)) assert.equal(+n, skills.length, `README says ${n} skills`);
  for (const [, n] of README.matchAll(/\b(\d+) slash commands\b/g)) assert.equal(+n, slash, `README says ${n} slash commands`);
  for (const [, n] of README.matchAll(/\b(\d+) (?:model-pinned )?read-only subagents\b/g)) assert.equal(+n, agents.length, `README says ${n} subagents`);
});

test("the plan template's sections match what the skills refer to", () => {
  const template = read("skills/ticket-plan/plan-template.md");
  assert.match(template, /^\*\*Status:\*\* Draft$/m, "plan template must start plans as **Status:** Draft");
  const headings = [...template.matchAll(/^## (.+)$/gm)].map(([, h]) => h.trim());
  assert.ok(headings.length >= 5, "plan template has too few ## sections");

  const ticketPlan = read("skills/ticket-plan/SKILL.md");
  for (const h of headings) assert.ok(ticketPlan.includes(`**${h}**`), `skills/ticket-plan/SKILL.md does not list the template section "${h}"`);

  let refs = 0;
  for (const { dir } of skills) {
    for (const [, name] of read(`skills/${dir}/SKILL.md`).matchAll(/plan's \*\*([^*]+)\*\* section/g)) {
      refs++;
      assert.ok(headings.includes(name), `skills/${dir} refers to the plan's "${name}" section, which plan-template.md does not have`);
    }
  }
  assert.ok(refs >= 3, `expected skills to refer to plan sections as "the plan's **Name** section", found ${refs}`);
});

test("tools that skills tell the agent to run exist", () => {
  for (const { dir } of skills) {
    for (const [, tool] of read(`skills/${dir}/SKILL.md`).matchAll(/\.cursor\/tools\/([\w-]+\.mjs)/g)) {
      assert.ok(fs.existsSync(path.join(REPO, "tools", tool)), `skills/${dir} references missing tools/${tool}`);
    }
  }
});
