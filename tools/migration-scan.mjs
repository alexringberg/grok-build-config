#!/usr/bin/env node
/**
 * Flags database migration operations that are unsafe during a rolling (zero-downtime) deploy.
 * Zero dependencies, read-only. Scans:
 *   EF Core migrations   Migrations/*.cs  (only Up(); *.Designer.cs and *ModelSnapshot.cs are skipped)
 *   SQL scripts          *.sql under migrations/, db/, database/, schema/, sql/, scripts/ (any .sql when passed explicitly),
 *                        including `dotnet ef migrations script` output
 *
 * Usage:
 *   node .cursor/tools/migration-scan.mjs                      # migrations changed vs origin/main (committed, staged, unstaged, untracked)
 *   node .cursor/tools/migration-scan.mjs --base develop       # ...vs another base
 *   node .cursor/tools/migration-scan.mjs --all                # every migration in the repo
 *   node .cursor/tools/migration-scan.mjs path/to/Migrations path/to/script.sql
 *   node .cursor/tools/migration-scan.mjs --json               # machine-readable, for /migration-check
 *   node .cursor/tools/migration-scan.mjs --fail-on high       # exit 1 on any high finding (CI gate); or --fail-on medium
 * Options: --root <dir>  --limit <per section, default 50>
 */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const SKIP_DIRS = new Set([".git", "node_modules", "bin", "obj", "dist", "build", "out", ".cursor", ".grok", "TestResults"]);
const SQL_DIR = /(^|\/)(migrations?|db|database|schema|sql|scripts?)(\/|$)/i;

function fail(msg) {
  process.stderr.write(`migration-scan: ${msg}\n`);
  process.exit(2);
}

function parseArgs(argv) {
  const opts = { root: process.cwd(), base: "origin/main", all: false, json: false, failOn: null, limit: 50, paths: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const [flag, inline] = a.startsWith("--") && a.includes("=") ? [a.slice(0, a.indexOf("=")), a.slice(a.indexOf("=") + 1)] : [a, null];
    const value = () => inline ?? argv[++i] ?? fail(`${flag} needs a value`);
    switch (flag) {
      case "--root": opts.root = value(); break;
      case "--base": opts.base = value(); break;
      case "--all": opts.all = true; break;
      case "--json": opts.json = true; break;
      case "--fail-on": opts.failOn = value(); break;
      case "--limit": opts.limit = Number(value()); break;
      case "-h": case "--help":
        process.stdout.write("Usage: migration-scan.mjs [paths...] [--all | --base <ref>] [--json] [--fail-on high|medium] [--root dir] [--limit 50]\n");
        process.exit(0);
      default:
        if (a.startsWith("-")) fail(`unknown option ${a}`);
        opts.paths.push(a);
    }
  }
  if (opts.failOn && !["high", "medium"].includes(opts.failOn)) fail("--fail-on must be high or medium");
  if (!Number.isFinite(opts.limit) || opts.limit < 1) fail("--limit must be a positive number");
  opts.root = path.resolve(opts.root);
  return opts;
}

const toPosix = (p) => p.split(path.sep).join("/");
const isMigrationCs = (rel) =>
  /\.cs$/i.test(rel) && /(^|\/)Migrations\//i.test(rel) && !/\.Designer\.cs$/i.test(rel) && !/ModelSnapshot\.cs$/i.test(rel);
const isSkipped = (rel) => rel.split("/").slice(0, -1).some((seg) => SKIP_DIRS.has(seg));
const isTarget = (rel, explicit) => !isSkipped(rel) && (isMigrationCs(rel) || (/\.sql$/i.test(rel) && (explicit || SQL_DIR.test(rel))));

function walk(dir, root, out, explicit) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) walk(full, root, out, explicit);
    } else if (e.isFile()) {
      const rel = toPosix(path.relative(root, full));
      if (isTarget(rel, explicit)) out.push(rel);
    }
  }
}

function git(root, args) {
  const r = spawnSync("git", ["-C", root, ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return r.status === 0 ? r.stdout : null;
}

function listTargets(root, opts) {
  if (opts.paths.length) {
    const files = [];
    for (const p of opts.paths) {
      const rel = toPosix(path.relative(root, path.resolve(root, p)));
      if (rel.startsWith("..") || path.isAbsolute(rel)) fail(`path is outside --root: ${p}`);
      const full = path.join(root, rel);
      if (!fs.existsSync(full)) fail(`no such file or folder: ${p}`);
      if (fs.statSync(full).isFile()) {
        if (isMigrationCs(rel) || /\.sql$/i.test(rel)) files.push(rel);
      } else walk(full, root, files, true);
    }
    return { mode: "paths", files };
  }
  if (opts.all) {
    const listed = git(root, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"]);
    if (listed !== null) return { mode: "all", files: listed.split("\0").filter((f) => f && isTarget(f, false)) };
    const files = [];
    walk(root, root, files, false);
    return { mode: "all", files };
  }
  // Default: what this branch adds or changes, including work not committed yet.
  const committed = git(root, ["diff", "--name-only", "--diff-filter=AMR", `${opts.base}...HEAD`]);
  if (committed === null) {
    fail(`could not diff against ${opts.base}. Pass --base <ref>, --all, or explicit paths.`);
  }
  const extra = [
    git(root, ["diff", "--name-only", "--diff-filter=AMR"]),
    git(root, ["diff", "--name-only", "--cached", "--diff-filter=AMR"]),
    git(root, ["ls-files", "--others", "--exclude-standard"]),
  ];
  const names = new Set([committed, ...extra].filter(Boolean).flatMap((s) => s.split(/\r?\n/)).filter(Boolean));
  const files = [...names].filter((f) => isTarget(f, false) && fs.existsSync(path.join(root, f))).sort();
  // A migration that already exists on the base branch has probably been applied somewhere.
  const edited = files.filter((f) => spawnSync("git", ["-C", root, "cat-file", "-e", `${opts.base}:${f}`]).status === 0);
  return { mode: "changed", base: opts.base, files, edited };
}

// ---------- Advice (shared by C# and SQL findings) ----------
const ADVICE = {
  "drop-table": "Older app instances still use it during the deploy. Stop using it in code first (mark it [Obsolete] with an expiry), ship that, then drop it in a later release after a backup.",
  "drop-column": "Older app instances still read/write it during the deploy (and EF selects every mapped column). Remove it from the model and code first, ship, then drop it in a later release.",
  rename: "A rename breaks the running app mid-deploy. Expand/contract instead: add the new name, dual-write + backfill, switch reads, and drop the old name in a later release.",
  "not-null-no-default": "Fails on existing rows. Add it nullable (or with a real default), backfill in batches, then make it NOT NULL in a later release.",
  "placeholder-default": "EF added a placeholder default (\"\", 0, false, MinValue, empty Guid): every existing row gets it, and older app instances will insert it too. Use a meaningful default or backfill real values.",
  "make-not-null": "Fails if any NULLs exist, and older app instances may still insert NULL. Ship code that always sets it and backfill first; tighten to NOT NULL in a later release.",
  narrowing: "Narrowing can fail or truncate existing data. Check the longest existing value first.",
  "type-change": "Changing a column type can rewrite and lock the whole table. Check the row count and that every existing value converts.",
  "index-locks": "Building an index can block writes on a large table. SQL Server: .IsCreatedOnline() (Enterprise/Azure SQL) or schedule off-hours. PostgreSQL: CREATE INDEX CONCURRENTLY via migrationBuilder.Sql, outside a transaction.",
  "unique-index": "A unique index fails if duplicates already exist. Query for duplicates first.",
  "fk-validation": "Adding a foreign key checks every existing row, can lock both tables, and fails on orphans. Query for orphans first.",
  "pk-change": "Changing a primary key rebuilds the table and its indexes; expect long locks.",
  "unbounded-dml": "Updates/deletes every row in one transaction: long locks and log growth. Confirm it's intended and batch it on large tables.",
  truncate: "Removes all rows irreversibly.",
  "drop-index": "Queries that relied on this index may slow down.",
  "drop-fk": "Removes referential protection; make sure nothing relies on it.",
  "raw-sql": "Raw SQL: review it by hand (this scanner only checks common patterns).",
  "edited-applied": "This migration already exists on the base branch, so it has probably been applied in dev/non-prod. Environments that already ran it won't see the edit: revert it and add a new migration instead.",
};

// ---------- C# (EF Core) parsing ----------

/** Index just past the `;` that ends the statement starting at `start`, skipping strings and nested parens. */
function statementEnd(text, start) {
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      const verbatim = text[i - 1] === "@" || (text[i - 1] === "$" && text[i - 2] === "@") || (text[i - 1] === "@" && text[i - 2] === "$");
      for (i++; i < text.length; i++) {
        if (verbatim && text[i] === '"' && text[i + 1] === '"') i++;
        else if (!verbatim && text[i] === "\\") i++;
        else if (text[i] === '"') break;
      }
    } else if (ch === "(" || ch === "{" || ch === "[") depth++;
    else if (ch === ")" || ch === "}" || ch === "]") depth--;
    else if (ch === ";" && depth <= 0) return i + 1;
  }
  return text.length;
}

function arg(stmt, key) {
  const m = new RegExp(`\\b${key}\\s*:\\s*(@?"(?:[^"\\\\]|\\\\.|"")*"|new\\s+[^,)]+\\([^)]*\\)|[^,)\\n]+)`).exec(stmt);
  if (!m) return null;
  return m[1].trim().replace(/^@?"|"$/g, "");
}

const PLACEHOLDER_DEFAULT = /^(?:""|0[mMlLdDfF]?|0\.0[mMdDfF]?|false|new DateTime\(1, 1, 1[^)]*\)|new DateTimeOffset\(new DateTime\(1, 1, 1[^)]*\)[^)]*\)|new Guid\("0{8}-0{4}-0{4}-0{4}-0{12}"\)|TimeSpan\.Zero|new TimeSpan\(0[^)]*\))$/;

function rawDefault(stmt) {
  const m = /\bdefaultValue\s*:\s*(""|"(?:[^"\\]|\\.)*"|new\s+\w+\((?:[^()]|\([^()]*\))*\)|[^,)\n]+)/.exec(stmt);
  return m ? m[1].trim() : null;
}

/** Length from `nvarchar(200)` / `varchar(max)` (Infinity), or a maxLength argument; null if unknown. */
function lengthOf(type, maxLength) {
  if (maxLength && /^\d+$/.test(maxLength)) return Number(maxLength);
  const m = /\((max|\d+)/i.exec(type || "");
  return m ? (m[1].toLowerCase() === "max" ? Infinity : Number(m[1])) : null;
}

function csharpFindings(rel, text) {
  const downAt = text.search(/\bvoid\s+Down\s*\(/);
  const up = downAt >= 0 ? text.slice(0, downAt) : text;
  const findings = [];
  const re = /\bmigrationBuilder\s*\.\s*(\w+)\s*(?:<[^>]*>)?\s*\(/g;
  let m;
  while ((m = re.exec(up))) {
    const op = m[1];
    const end = statementEnd(up, m.index);
    const stmt = up.slice(m.index, end);
    re.lastIndex = end;
    const line = up.slice(0, m.index).split("\n").length;
    const table = arg(stmt, "table");
    const name = arg(stmt, "name");
    const col = table && name ? `${table}.${name}` : name || table;
    const add = (severity, rule, target, extra) =>
      findings.push({ file: rel, line, severity, rule, op, target: target ?? null, message: [ADVICE[rule], extra].filter(Boolean).join(" "), snippet: stmt.replace(/\s+/g, " ").slice(0, 200) });

    switch (op) {
      case "DropTable": add("high", "drop-table", name); break;
      case "DropColumn": add("high", "drop-column", col); break;
      case "RenameColumn": add("high", "rename", `${col} -> ${arg(stmt, "newName")}`); break;
      case "RenameTable": add("high", "rename", `${name} -> ${arg(stmt, "newName")}`); break;
      case "DropSchema": case "DropSequence": add("high", "drop-table", name); break;
      case "AddColumn": {
        if (arg(stmt, "nullable") !== "false") break;
        if (arg(stmt, "defaultValueSql") || arg(stmt, "computedColumnSql")) break;
        const def = rawDefault(stmt);
        if (def === null) add("high", "not-null-no-default", col);
        else if (PLACEHOLDER_DEFAULT.test(def)) add("medium", "placeholder-default", col, `(defaultValue: ${def})`);
        break;
      }
      case "AlterColumn": {
        if (arg(stmt, "nullable") === "false" && arg(stmt, "oldNullable") === "true") add("high", "make-not-null", col);
        const type = arg(stmt, "type");
        const oldType = arg(stmt, "oldType");
        const len = lengthOf(type, arg(stmt, "maxLength"));
        const oldLen = lengthOf(oldType, arg(stmt, "oldMaxLength"));
        if (len !== null && oldLen !== null && len < oldLen) add("high", "narrowing", col, `(${oldLen === Infinity ? "max" : oldLen} -> ${len})`);
        else if (type && oldType && type.replace(/\(.*\)/, "").toLowerCase() !== oldType.replace(/\(.*\)/, "").toLowerCase()) {
          add("medium", "type-change", col, `(${oldType} -> ${type})`);
        }
        break;
      }
      case "CreateIndex": {
        const online = /SqlServer:Online"\s*,\s*true/.test(stmt);
        const unique = arg(stmt, "unique") === "true";
        if (!online) add("medium", "index-locks", col, unique ? ADVICE["unique-index"] : "");
        else if (unique) add("medium", "unique-index", col);
        break;
      }
      case "AddForeignKey": add("medium", "fk-validation", `${table ?? "?"} (${name ?? "?"})`); break;
      case "AddPrimaryKey": case "DropPrimaryKey": add("medium", "pk-change", table || name); break;
      case "DropIndex": add("info", "drop-index", col); break;
      case "DropForeignKey": add("info", "drop-fk", col); break;
      case "Sql": {
        const literals = [...stmt.matchAll(/@?\$?"((?:[^"\\]|\\.|"")*)"/g)].map((x) => x[1].replace(/""/g, '"')).join("\n");
        const inner = sqlFindings(rel, literals, line, "Sql");
        if (inner.length) findings.push(...inner);
        else add("info", "raw-sql", null);
        break;
      }
    }
  }
  return findings;
}

// ---------- SQL parsing ----------

function stripSqlComments(s) {
  return s.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " ")).replace(/--[^\n]*/g, "");
}

function sqlFindings(rel, rawText, baseLine = 1, op = "sql") {
  const text = stripSqlComments(rawText);
  const findings = [];
  // Split into statements on `;` and on `GO` batch separators, remembering where each starts.
  const parts = [];
  let start = 0;
  const sep = /;|^\s*GO\s*$/gim;
  let m;
  while ((m = sep.exec(text))) {
    parts.push([start, text.slice(start, m.index)]);
    start = m.index + m[0].length;
  }
  parts.push([start, text.slice(start)]);

  for (const [offset, s] of parts) {
    if (!s.trim()) continue;
    // Report the line of the offending keyword, not the start of a wrapper like EF's `IF NOT EXISTS (...) BEGIN`.
    const add = (severity, rule, at, extra) =>
      findings.push({
        file: rel,
        line: baseLine + text.slice(0, offset + at).split("\n").length - 1,
        severity,
        rule,
        op,
        target: null,
        message: [ADVICE[rule], extra].filter(Boolean).join(" "),
        snippet: s.slice(at).trim().replace(/\s+/g, " ").slice(0, 200),
      });
    const find = (re) => re.exec(s);
    let m;

    if ((m = find(/\bDROP\s+(?:TABLE|SCHEMA|DATABASE)\b/i))) add("high", "drop-table", m.index);
    else if ((m = find(/\bALTER\s+TABLE\b(?=[\s\S]*\bDROP\s+COLUMN\b)/i))) add("high", "drop-column", m.index);
    if ((m = find(/\bsp_rename\b|\bRENAME\s+(?:COLUMN\b|TO\b)/i))) add("high", "rename", m.index);
    if ((m = find(/\bTRUNCATE\s+TABLE\b/i))) add("high", "truncate", m.index);

    if ((m = find(/\bALTER\s+TABLE\b(?=[\s\S]*\bALTER\s+COLUMN\b[\s\S]*\b(?:SET\s+)?NOT\s+NULL\b)/i))) add("high", "make-not-null", m.index);
    else if (!/\bDROP\s+DEFAULT|SET\s+DEFAULT/i.test(s) && (m = find(/\bALTER\s+TABLE\b(?=[\s\S]*\bALTER\s+COLUMN\s+\S+\s+(?:TYPE\b|\w+))/i))) {
      add("medium", "type-change", m.index);
    }

    m = find(/\bALTER\s+TABLE\b[\s\S]*?\bADD\b/i);
    if (m && !/\bADD\s+(?:CONSTRAINT|PRIMARY|FOREIGN|UNIQUE|CHECK|INDEX)\b/i.test(s) && /\bNOT\s+NULL\b/i.test(s.slice(m.index)) && !/\bDEFAULT\b/i.test(s.slice(m.index))) {
      add("high", "not-null-no-default", m.index);
    }

    if ((m = find(/\bCREATE\s+(?:UNIQUE\s+)?(?:CLUSTERED\s+|NONCLUSTERED\s+)?INDEX\b/i)) && !/\bONLINE\s*=\s*ON\b|\bCONCURRENTLY\b/i.test(s)) {
      add("medium", "index-locks", m.index, /\bUNIQUE\b/i.test(m[0]) ? ADVICE["unique-index"] : "");
    }
    if ((m = find(/\bALTER\s+TABLE\b(?=[\s\S]*\bADD\b[\s\S]*\bFOREIGN\s+KEY\b)/i)) && !/\bNOCHECK\b|\bNOT\s+VALID\b/i.test(s)) add("medium", "fk-validation", m.index);
    if ((m = find(/\b(?:ADD|DROP)\s+(?:CONSTRAINT\s+\S+\s+)?PRIMARY\s+KEY\b/i)) && !/\bCREATE\s+TABLE\b/i.test(s)) add("medium", "pk-change", m.index);

    m = find(/\bUPDATE\s+[\w.[\]"`]+\s+SET\b|\bDELETE\s+FROM\b/i);
    if (m && !/\bWHERE\b/i.test(s.slice(m.index))) add("high", "unbounded-dml", m.index);
  }
  return findings;
}

// ---------- Report ----------

function printText(report, limit) {
  const { findings, files, summary } = report;
  const scope = report.mode === "changed" ? `changed vs ${report.base}` : report.mode;
  const out = [`Migration scan (${scope}): ${files.length} file(s), ${summary.high} high, ${summary.medium} medium, ${summary.info} info`];
  if (!files.length) out.push("", "No migration files in scope. Use --all or pass paths to scan more.");
  for (const sev of ["high", "medium", "info"]) {
    const items = findings.filter((f) => f.severity === sev);
    if (!items.length) continue;
    out.push("", `${sev.toUpperCase()} (${items.length}):`);
    for (const f of items.slice(0, limit)) {
      out.push(`  ${f.file}:${f.line}  ${f.rule}${f.target ? `  ${f.target}` : ""}`);
      out.push(`      ${f.message}`);
    }
    if (items.length > limit) out.push(`  ... and ${items.length - limit} more (use --json or --limit)`);
  }
  process.stdout.write(out.join("\n") + "\n");
}

const opts = parseArgs(process.argv.slice(2));
if (!fs.existsSync(opts.root) || !fs.statSync(opts.root).isDirectory()) fail(`--root is not a directory: ${opts.root}`);
const target = listTargets(opts.root, opts);
const findings = [];
for (const rel of target.edited ?? []) {
  findings.push({ file: rel, line: 1, severity: "high", rule: "edited-applied", op: "edit", target: null, message: ADVICE["edited-applied"], snippet: "" });
}
for (const rel of target.files) {
  const text = fs.readFileSync(path.join(opts.root, rel), "utf8").replace(/\r\n/g, "\n");
  findings.push(...(/\.sql$/i.test(rel) ? sqlFindings(rel, text) : csharpFindings(rel, text)));
}
const order = { high: 0, medium: 1, info: 2 };
findings.sort((a, b) => order[a.severity] - order[b.severity] || a.file.localeCompare(b.file) || a.line - b.line);
const summary = { high: 0, medium: 0, info: 0 };
for (const f of findings) summary[f.severity]++;
const report = { mode: target.mode, ...(target.base ? { base: target.base } : {}), files: target.files, summary, findings };

if (opts.json) process.stdout.write(JSON.stringify(report, null, 2) + "\n");
else printText(report, opts.limit);
const failing = opts.failOn === "high" ? summary.high : opts.failOn === "medium" ? summary.high + summary.medium : 0;
process.exit(failing > 0 ? 1 : 0);
