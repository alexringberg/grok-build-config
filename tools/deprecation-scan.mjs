#!/usr/bin/env node
/**
 * Finds deprecated code and checks it against its expiration date (05-coding-standards §4).
 * Zero dependencies, read-only. Recognizes:
 *   C#       [Obsolete("Use X instead. Expires 2027-06-30.")], [GraphQLDeprecated("...")], .Deprecated("...")
 *   TS/JS    /** @deprecated Use X instead. Expires 2027-06-30. *\/  (date may be on a later line of the comment)
 *   GraphQL  field: Type @deprecated(reason: "Use x. Expires 2027-06-30")
 *
 * Usage:
 *   node .cursor/tools/deprecation-scan.mjs                     # whole repo (git ls-files when available)
 *   node .cursor/tools/deprecation-scan.mjs src/Orders web/src  # only these files/folders
 *   node .cursor/tools/deprecation-scan.mjs --json              # machine-readable, for /deprecation-scan
 *   node .cursor/tools/deprecation-scan.mjs --fail-on-expired   # exit 1 if anything is expired (CI gate)
 * Options: --root <dir>  --soon <days, default 30>  --today <YYYY-MM-DD>  --limit <per section, default 50>
 */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const SOURCE_EXT = new Set([".cs", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".mts", ".cts", ".graphql", ".gql"]);
const SKIP_DIRS = new Set([".git", "node_modules", "bin", "obj", "dist", "build", "out", "coverage", ".next", ".cursor", ".grok", "TestResults"]);
const MAX_FILE_BYTES = 1_000_000;

function fail(msg) {
  process.stderr.write(`deprecation-scan: ${msg}\n`);
  process.exit(2);
}

function parseArgs(argv) {
  const opts = { root: process.cwd(), soon: 30, today: null, limit: 50, json: false, failOnExpired: false, paths: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const [flag, inline] = a.startsWith("--") && a.includes("=") ? [a.slice(0, a.indexOf("=")), a.slice(a.indexOf("=") + 1)] : [a, null];
    const value = () => (inline ?? argv[++i] ?? fail(`${flag} needs a value`));
    switch (flag) {
      case "--root": opts.root = value(); break;
      case "--soon": opts.soon = Number(value()); break;
      case "--today": opts.today = value(); break;
      case "--limit": opts.limit = Number(value()); break;
      case "--json": opts.json = true; break;
      case "--fail-on-expired": opts.failOnExpired = true; break;
      case "-h": case "--help":
        process.stdout.write("Usage: deprecation-scan.mjs [paths...] [--json] [--fail-on-expired] [--soon 30] [--today YYYY-MM-DD] [--root dir] [--limit 50]\n");
        process.exit(0);
      default:
        if (a.startsWith("-")) fail(`unknown option ${a}`);
        opts.paths.push(a);
    }
  }
  if (!Number.isFinite(opts.soon) || opts.soon < 0) fail("--soon must be a non-negative number of days");
  if (!Number.isFinite(opts.limit) || opts.limit < 1) fail("--limit must be a positive number");
  if (opts.today && !toDate(opts.today)) fail("--today must be a real date in YYYY-MM-DD form");
  opts.root = path.resolve(opts.root);
  return opts;
}

function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Returns a UTC Date for a real YYYY-MM-DD, or null (rejects 2027-02-30). */
function toDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? d : null;
}

const daysBetween = (fromIso, toIso) => Math.round((toDate(toIso) - toDate(fromIso)) / 86_400_000);

function isScannable(rel) {
  if (!SOURCE_EXT.has(path.extname(rel).toLowerCase())) return false;
  if (/\.d\.ts$/i.test(rel) || /\.min\.js$/i.test(rel)) return false;
  return !rel.split(/[\\/]/).slice(0, -1).some((seg) => SKIP_DIRS.has(seg));
}

function walk(dir, root, out) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) walk(full, root, out);
    } else if (e.isFile()) {
      const rel = path.relative(root, full).split(path.sep).join("/");
      if (isScannable(rel)) out.push(rel);
    }
  }
}

function listFiles(root, paths) {
  const inside = (rel) => !rel.startsWith("..") && !path.isAbsolute(rel);
  const scopes = paths.map((p) => path.relative(root, path.resolve(root, p)).split(path.sep).join("/"));
  for (const s of scopes) if (!inside(s)) fail(`path is outside --root: ${s}`);

  // Prefer git: it respects .gitignore and skips generated files. Fall back to walking the tree.
  const git = spawnSync("git", ["-C", root, "ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", ...(scopes.length ? scopes : ["."])], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (git.status === 0) {
    return { mode: "git", files: git.stdout.split("\0").filter((f) => f && isScannable(f)) };
  }
  const files = [];
  if (!scopes.length) walk(root, root, files);
  for (const s of scopes) {
    const full = path.join(root, s);
    if (fs.existsSync(full) && fs.statSync(full).isFile()) {
      if (isScannable(s)) files.push(s);
    } else {
      walk(full, root, files);
    }
  }
  return { mode: "walk", files };
}

// Each marker kind: how to spot it, and how far its text may run (so the date can sit on a later line).
const MARKERS = [
  { kind: "csharp-obsolete", ext: /\.cs$/i, re: /\[\s*(?:System\.)?Obsolete(?:Attribute)?\b/, end: /\)\s*\]|\]\s*$/, maxLines: 6 },
  { kind: "graphql-deprecated", ext: /\.cs$/i, re: /\[\s*GraphQLDeprecated\b|\.Deprecated\s*\(/, end: /\)/, maxLines: 6 },
  { kind: "jsdoc-deprecated", ext: /\.[cm]?[jt]sx?$/i, re: /(?:\/\*\*?|^\s*\*|\/\/)\s*@deprecated\b/, end: /\*\//, maxLines: 15 },
  { kind: "graphql-deprecated", ext: /\.(graphql|gql)$/i, re: /@deprecated\b/, end: /\)|^[^(]*$/, maxLines: 6 },
];

const DATE_NEAR_KEYWORD = /(?:expir(?:es|ed|y|ation)|remov(?:e|ed|al)|sunset|delete[sd]?|until|by|after)\W{0,20}?(20\d\d-\d\d-\d\d)\b/i;
const ANY_DATE = /\b(20\d\d-\d\d-\d\d)\b/g;

function pickDate(text) {
  const near = DATE_NEAR_KEYWORD.exec(text);
  if (near && toDate(near[1])) return near[1];
  const all = [...new Set([...text.matchAll(ANY_DATE)].map((m) => m[1]).filter(toDate))];
  return all.length === 1 ? all[0] : null;
}

const REPLACEMENT = /\b(?:use|replac(?:e|ed|ement)|instead|see|migrate|prefer|superseded)\b|\{@link\b/i;

const MODIFIERS = /^(?:(?:export|default|declare|public|private|protected|internal|static|async|virtual|override|abstract|sealed|readonly|partial|new|get|set)\s+)+/;

/** Name declared on a C#/TS line: `public Task<Order> GetOrders(` → GetOrders, `export const x =` → x, `Name { get; }` → Name. */
function declaredName(line) {
  const s = line.trim().replace(MODIFIERS, "");
  const m =
    /\b(?:class|interface|record|struct|enum|function|type|namespace|const|let|var)\s+(\w+)/.exec(s) ||
    /(\w+)\s*(?:<[^>()]*>)?\s*\(/.exec(s) ||
    /(\w+)\s*\??\s*(?:[:=]|\{)/.exec(s);
  return m ? m[1] : null;
}

/** Best-effort name of the deprecated symbol, so call sites can be searched. */
function findSymbol(kind, rel, lines, start, end) {
  if (kind === "graphql-deprecated" && /\.(graphql|gql)$/i.test(rel)) {
    const m = /^\s*(\w+)\s*(?:\([^)]*\))?\s*:/.exec(lines[start]) || /^\s*(\w+)\s+@deprecated/.exec(lines[start]);
    return m ? m[1] : null;
  }
  if (kind === "graphql-deprecated" && /\.Deprecated\s*\(/.test(lines[start])) {
    const m = /Field\s*\(\s*(?:\w+\s*=>\s*\w+\.)?["']?(\w+)/.exec(lines[start]);
    return m ? m[1] : null;
  }
  for (let i = end + 1; i < Math.min(lines.length, end + 6); i++) {
    const line = lines[i].trim();
    if (!line || /^(?:\[|@|\/\/|\*)/.test(line)) continue;
    return declaredName(line);
  }
  return null;
}

/**
 * Finds where a C# attribute that opens on line `start` closes, by balancing [ ] outside string literals.
 * Returns { end, closeCol }: the closing line and the column of its `]` (-1 if it never closes).
 */
function csharpAttributeEnd(lines, start, maxLines) {
  let depth = 0;
  let inString = false;
  const open = lines[start].search(/\[\s*(?:System\.)?(?:Obsolete|GraphQLDeprecated)/);
  for (let ln = start; ln < Math.min(lines.length, start + maxLines); ln++) {
    const s = lines[ln];
    for (let c = ln === start ? open : 0; c < s.length; c++) {
      const ch = s[c];
      if (inString) {
        if (ch === "\\") c++;
        else if (ch === '"') inString = false;
      } else if (ch === '"') inString = true;
      else if (ch === "[") depth++;
      else if (ch === "]" && --depth === 0) return { end: ln, closeCol: c };
    }
  }
  return { end: Math.min(lines.length - 1, start + maxLines - 1), closeCol: -1 };
}

function scanFile(root, rel, today, soon) {
  const full = path.join(root, rel);
  let stat;
  try {
    stat = fs.statSync(full);
  } catch {
    return [];
  }
  if (stat.size > MAX_FILE_BYTES) return [];
  const text = fs.readFileSync(full, "utf8");
  if (!/Obsolete|[Dd]eprecated/.test(text)) return [];
  const lines = text.split(/\r?\n/);
  const findings = [];
  for (let i = 0; i < lines.length; i++) {
    const marker = MARKERS.find((m) => m.ext.test(rel) && m.re.test(lines[i]));
    if (!marker) continue;
    let end = i;
    let closeCol = -1;
    if (/\.cs$/i.test(rel) && /\[\s*(?:System\.)?(?:Obsolete|GraphQLDeprecated)/.test(lines[i])) {
      ({ end, closeCol } = csharpAttributeEnd(lines, i, marker.maxLines));
    } else if (/^\s*\/\/\s*@deprecated/.test(lines[i])) {
      // A `//` comment ends at the first line that is not a `//` comment, so code below can't lend it a date.
      while (end < lines.length - 1 && end - i < marker.maxLines - 1 && /^\s*\/\//.test(lines[end + 1])) end++;
    } else {
      while (end < lines.length - 1 && end - i < marker.maxLines - 1 && !marker.end.test(lines[end])) end++;
    }
    // For a C# attribute, only the attribute itself counts: code after `]` must not lend it a date.
    const blockLines = lines.slice(i, end + 1);
    let tail = "";
    if (closeCol >= 0) {
      tail = lines[end].slice(closeCol + 1).trim();
      blockLines[blockLines.length - 1] = lines[end].slice(0, closeCol + 1);
    }
    const block = blockLines.join("\n");
    const expires = pickDate(block);
    const entry = {
      file: rel,
      line: i + 1,
      kind: marker.kind,
      symbol: tail && !/^(?:\[|\/\/)/.test(tail) ? declaredName(tail) : findSymbol(marker.kind, rel, lines, i, end),
      expires,
      hasReplacement: REPLACEMENT.test(block),
      snippet: block.split("\n").map((l) => l.trim()).join(" ").slice(0, 200),
    };
    if (!expires) entry.status = "undated";
    else {
      entry.daysLeft = daysBetween(today, expires);
      entry.status = entry.daysLeft < 0 ? "expired" : entry.daysLeft <= soon ? "expiring" : "ok";
    }
    findings.push(entry);
    i = end;
  }
  return findings;
}

function printText(report, limit) {
  const { today, soon, files, findings } = report;
  const by = (s) => findings.filter((f) => f.status === s);
  const expired = by("expired").sort((a, b) => a.daysLeft - b.daysLeft);
  const expiring = by("expiring").sort((a, b) => a.daysLeft - b.daysLeft);
  const undated = by("undated");
  const ok = by("ok");
  const out = [`Deprecation scan (today ${today}, expiring = within ${soon} days): ${findings.length} markers in ${files} files`];
  const section = (title, items, describe) => {
    if (!items.length) return;
    out.push("", `${title} (${items.length}):`);
    for (const f of items.slice(0, limit)) {
      out.push(`  ${f.file}:${f.line}  ${f.symbol ?? "(symbol?)"}  ${describe(f)}${f.hasReplacement ? "" : "  [no replacement named]"}`);
      out.push(`      ${f.snippet}`);
    }
    if (items.length > limit) out.push(`  ... and ${items.length - limit} more (use --json or --limit)`);
  };
  section("EXPIRED", expired, (f) => `expired ${f.expires} (${-f.daysLeft} days ago)`);
  section("EXPIRING SOON", expiring, (f) => `expires ${f.expires} (in ${f.daysLeft} days)`);
  section("NO EXPIRATION DATE", undated, () => "add an expiration date and replacement");
  out.push("", `OK: ${ok.length} with a future expiration date.`);
  process.stdout.write(out.join("\n") + "\n");
}

const opts = parseArgs(process.argv.slice(2));
if (!fs.existsSync(opts.root) || !fs.statSync(opts.root).isDirectory()) fail(`--root is not a directory: ${opts.root}`);
const today = opts.today || localToday();
const { mode, files } = listFiles(opts.root, opts.paths);
const findings = files.flatMap((rel) => scanFile(opts.root, rel, today, opts.soon));
const summary = { expired: 0, expiring: 0, undated: 0, ok: 0 };
for (const f of findings) summary[f.status]++;
const report = { today, soon: opts.soon, mode, files: files.length, summary, findings };

if (opts.json) process.stdout.write(JSON.stringify(report, null, 2) + "\n");
else printText(report, opts.limit);
process.exit(opts.failOnExpired && summary.expired > 0 ? 1 : 0);
