// Runs tools/deprecation-scan.mjs against throwaway fixture repos with a fixed --today.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const TOOL = fileURLToPath(new URL("../tools/deprecation-scan.mjs", import.meta.url));
const TODAY = "2026-12-15";

let tmp;
before(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "deprecation-scan-test-"));
});
after(() => {
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
});

function makeRepo(name, files) {
  const root = path.join(tmp, name);
  for (const [rel, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), content);
  }
  return root;
}

function scan(root, extra = []) {
  const res = spawnSync(process.execPath, [TOOL, "--root", root, "--today", TODAY, ...extra], { encoding: "utf8" });
  return { status: res.status, stdout: res.stdout, stderr: res.stderr };
}

function scanJson(root, extra = []) {
  const res = scan(root, ["--json", ...extra]);
  assert.equal(res.status, 0, res.stderr);
  return JSON.parse(res.stdout);
}

const bySymbol = (report) => Object.fromEntries(report.findings.map((f) => [f.symbol, f]));

const CSHARP = `public class OrderService
{
    [Obsolete("Use OrderQueryService.GetOrdersAsync instead. Expires 2026-06-30.")]
    public async Task<IReadOnlyList<Order>> GetOrdersLegacy(int tenantId, CancellationToken ct) { }

    [Obsolete(
        "Use Settle instead. Expires 2027-01-05.")]
    public void CloseOut() { }

    [Obsolete] public string LegacyCode { get; set; }

    [Obsolete("Use NewThing. Expires 2028-01-01.")] public int OldThing => 1;

    [System.Obsolete("Use Orders[0] lookups instead. Remove after 2026-12-01", error: false)]
    [HttpGet("legacy")]
    public IActionResult LegacyEndpoint() => Ok();
}
`;

const TYPESCRIPT = `/**
 * @deprecated Use useOrdersQuery instead.
 * Expires 2026-11-01.
 */
export function useOrdersLegacy() {}

// @deprecated no date here
const created = "2020-01-01";
export const legacyFormatter = () => created;

class Grid {
  /** @deprecated Use getRowIdV2. Expires 2027-06-30. */
  getRowId(params: Params): string { return ""; }

  /** @deprecated See {@link newColumns}. Expires 2027-13-40 (typo) */
  oldColumns?: ColDef[];
}

const note = "the @deprecated tag in a string is not a marker";
`;

const GRAPHQL = `type Order {
  legacyTotal(currency: String): Float @deprecated(reason: "Use total. Expires 2026-12-01")
  total: Money
  oldStatus: String @deprecated
}
`;

const HOTCHOCOLATE = `public class OrderType : ObjectType<Order>
{
    [GraphQLDeprecated("Use Total. Expires 2026-10-10.")]
    public decimal LegacyTotal { get; set; }

    protected override void Configure(IObjectTypeDescriptor<Order> descriptor)
    {
        descriptor.Field(o => o.Code).Deprecated("Use Reference. Expires 2027-09-01.");
    }
}
`;

test("classifies C# [Obsolete] markers, including multi-line and same-line attributes", () => {
  const report = scanJson(makeRepo("csharp", { "src/OrderService.cs": CSHARP }));
  const f = bySymbol(report);
  assert.deepEqual(
    { status: f.GetOrdersLegacy.status, expires: f.GetOrdersLegacy.expires, line: f.GetOrdersLegacy.line, days: f.GetOrdersLegacy.daysLeft },
    { status: "expired", expires: "2026-06-30", line: 3, days: -168 }
  );
  assert.equal(f.CloseOut.status, "expiring");
  assert.equal(f.CloseOut.daysLeft, 21);
  assert.match(f.CloseOut.snippet, /Settle instead/, "multi-line attribute snippet should include its message");
  // A bare [Obsolete] must not borrow the next attribute's date.
  assert.equal(f.LegacyCode.status, "undated");
  assert.equal(f.LegacyCode.hasReplacement, false);
  assert.equal(f.OldThing.status, "ok");
  // `Remove after` counts, brackets inside the string do not end the attribute, and other attributes are skipped.
  assert.equal(f.LegacyEndpoint.status, "expired");
  assert.equal(f.LegacyEndpoint.expires, "2026-12-01");
  assert.equal(report.findings.length, 5);
});

test("classifies TS/JS @deprecated in JSDoc and // comments, never in strings", () => {
  const report = scanJson(makeRepo("ts", { "web/src/orders.ts": TYPESCRIPT }));
  const f = bySymbol(report);
  assert.equal(f.useOrdersLegacy.status, "expired", "date on a later JSDoc line should be found");
  assert.equal(f.useOrdersLegacy.expires, "2026-11-01");
  // The `//` comment must not pick up 2020-01-01 from the code below it.
  assert.equal(f.created.status, "undated");
  assert.equal(f.getRowId.status, "ok");
  assert.equal(f.oldColumns.status, "undated", "an impossible date is not a date");
  assert.equal(f.oldColumns.hasReplacement, true, "{@link} names a replacement");
  assert.equal(report.findings.length, 4);
});

test("classifies GraphQL SDL and Hot Chocolate deprecations", () => {
  const report = scanJson(makeRepo("graphql", { "api/schema.graphql": GRAPHQL, "api/OrderType.cs": HOTCHOCOLATE }));
  const f = bySymbol(report);
  assert.equal(f.legacyTotal.status, "expired");
  assert.equal(f.oldStatus.status, "undated");
  assert.equal(f.LegacyTotal.status, "expired");
  assert.equal(f.LegacyTotal.kind, "graphql-deprecated");
  assert.equal(f.Code.status, "ok");
  assert.equal(report.summary.expired, 2);
});

test("skips dependencies, build output, generated .d.ts, and the installed .cursor tools", () => {
  const marker = "/** @deprecated Expires 2000-01-01 */\nexport const x = 1;\n";
  const report = scanJson(
    makeRepo("skips", {
      "node_modules/lib/index.ts": marker,
      "src/Api/bin/Debug/Gen.cs": '[Obsolete("Expires 2000-01-01")]\npublic class Gen {}\n',
      "web/dist/app.js": marker,
      "web/types/api.d.ts": marker,
      ".cursor/tools/deprecation-scan.mjs": marker,
      "README.md": marker,
      "web/src/real.ts": marker,
    })
  );
  assert.deepEqual(report.findings.map((f) => f.file), ["web/src/real.ts"]);
});

test("in a git repo, uses git ls-files so ignored files are skipped", () => {
  const root = makeRepo("git", {
    ".gitignore": "generated/\n",
    "generated/Old.cs": '[Obsolete("Expires 2000-01-01")]\npublic class Old {}\n',
    "src/Tracked.cs": '[Obsolete("Expires 2000-01-01")]\npublic class Tracked {}\n',
  });
  assert.equal(spawnSync("git", ["init", "-q", root]).status, 0);
  const report = scanJson(root);
  assert.equal(report.mode, "git");
  assert.deepEqual(report.findings.map((f) => f.symbol), ["Tracked"]);
});

test("positional paths limit the scan", () => {
  const root = makeRepo("scoped", { "src/OrderService.cs": CSHARP, "web/src/orders.ts": TYPESCRIPT });
  const report = scanJson(root, ["web/src/orders.ts"]);
  assert.ok(report.findings.length > 0);
  assert.ok(report.findings.every((f) => f.file === "web/src/orders.ts"));
  const outside = scan(root, ["../elsewhere"]);
  assert.equal(outside.status, 2);
  assert.match(outside.stderr, /outside --root/);
});

test("text output groups findings, and --fail-on-expired sets the exit code", () => {
  const root = makeRepo("text", { "src/OrderService.cs": CSHARP });
  const text = scan(root);
  assert.equal(text.status, 0, "default exit code is 0 even with expired items");
  assert.match(text.stdout, /EXPIRED \(2\):/);
  assert.match(text.stdout, /src\/OrderService\.cs:3 {2}GetOrdersLegacy {2}expired 2026-06-30 \(168 days ago\)/);
  assert.match(text.stdout, /EXPIRING SOON \(1\):/);
  assert.match(text.stdout, /NO EXPIRATION DATE \(1\):/);
  assert.match(text.stdout, /LegacyCode .*\[no replacement named\]/);
  assert.equal(scan(root, ["--fail-on-expired"]).status, 1);
  assert.equal(scan(makeRepo("clean", { "a.ts": "export const ok = 1;\n" }), ["--fail-on-expired"]).status, 0);
});

test("rejects bad options", () => {
  const root = makeRepo("opts", {});
  assert.equal(scan(root, ["--soon", "-1"]).status, 2);
  assert.equal(spawnSync(process.execPath, [TOOL, "--root", root, "--today", "2027-02-30"], { encoding: "utf8" }).status, 2);
  assert.equal(scan(root, ["--bogus"]).status, 2);
});
