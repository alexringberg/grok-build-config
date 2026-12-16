// Runs tools/migration-scan.mjs against throwaway EF Core migrations and SQL scripts.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const TOOL = fileURLToPath(new URL("../tools/migration-scan.mjs", import.meta.url));

let tmp;
before(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "migration-scan-test-"));
});
after(() => {
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
});

function write(root, files) {
  for (const [rel, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), content);
  }
  return root;
}

function scan(root, args = []) {
  const res = spawnSync(process.execPath, [TOOL, "--root", root, ...args], { encoding: "utf8" });
  return { status: res.status, stdout: res.stdout, stderr: res.stderr };
}

function scanJson(root, args = []) {
  const res = scan(root, ["--json", ...args]);
  assert.equal(res.status, 0, res.stderr);
  return JSON.parse(res.stdout);
}

const rules = (report) => report.findings.map((f) => `${f.severity}:${f.rule}:${f.target ?? ""}`);

const MIGRATION = `using Microsoft.EntityFrameworkCore.Migrations;

namespace Orders.Data.Migrations
{
    public partial class SettlementChanges : Migration
    {
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "LegacyCode",
                table: "Orders");

            migrationBuilder.RenameColumn(
                name: "CloseOutDate",
                table: "Orders",
                newName: "SettlementDate");

            migrationBuilder.AddColumn<int>(
                name: "Priority",
                table: "Orders",
                type: "int",
                nullable: false);

            migrationBuilder.AddColumn<string>(
                name: "Status",
                table: "Orders",
                type: "nvarchar(max)",
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "Region",
                table: "Orders",
                type: "nvarchar(20)",
                nullable: false,
                defaultValue: "EMEA");

            migrationBuilder.AddColumn<DateTime>(
                name: "SettledAt",
                table: "Orders",
                type: "datetime2",
                nullable: false,
                defaultValue: new DateTime(1, 1, 1, 0, 0, 0, 0, DateTimeKind.Unspecified));

            migrationBuilder.AddColumn<string>(
                name: "Notes",
                table: "Orders",
                type: "nvarchar(500)",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "CreatedAt",
                table: "Orders",
                type: "datetime2",
                nullable: false,
                defaultValueSql: "GETUTCDATE()");

            migrationBuilder.AlterColumn<string>(
                name: "Reference",
                table: "Orders",
                type: "nvarchar(50)",
                nullable: false,
                oldClrType: typeof(string),
                oldType: "nvarchar(200)",
                oldNullable: true);

            migrationBuilder.AlterColumn<decimal>(
                name: "Amount",
                table: "Orders",
                type: "decimal(18,4)",
                nullable: false,
                oldClrType: typeof(int),
                oldType: "int");

            migrationBuilder.CreateIndex(
                name: "IX_Orders_CustomerId",
                table: "Orders",
                column: "CustomerId");

            migrationBuilder.CreateIndex(
                name: "IX_Orders_Reference",
                table: "Orders",
                column: "Reference",
                unique: true)
                .Annotation("SqlServer:Online", true);

            migrationBuilder.AddForeignKey(
                name: "FK_Orders_Customers_CustomerId",
                table: "Orders",
                column: "CustomerId",
                principalTable: "Customers",
                principalColumn: "Id",
                onDelete: ReferentialAction.Cascade);

            migrationBuilder.Sql(@"UPDATE Orders SET Status = 'Open'; -- backfill");

            migrationBuilder.Sql("EXEC dbo.RefreshStats");

            migrationBuilder.CreateTable(
                name: "Settlements",
                columns: table => new
                {
                    Id = table.Column<int>(type: "int", nullable: false),
                    Total = table.Column<decimal>(type: "decimal(18,2)", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Settlements", x => x.Id);
                });
        }

        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(name: "Settlements");
            migrationBuilder.DropColumn(name: "Priority", table: "Orders");
        }
    }
}
`;

test("flags risky EF Core operations in Up() and ignores Down()", () => {
  const root = write(path.join(tmp, "ef"), { "src/Orders.Data/Migrations/20261201_SettlementChanges.cs": MIGRATION });
  const report = scanJson(root, ["--all"]);
  assert.deepEqual(rules(report), [
    "high:drop-column:Orders.LegacyCode",
    "high:rename:Orders.CloseOutDate -> SettlementDate",
    "high:not-null-no-default:Orders.Priority",
    "high:make-not-null:Orders.Reference",
    "high:narrowing:Orders.Reference",
    "high:unbounded-dml:",
    "medium:placeholder-default:Orders.Status",
    "medium:placeholder-default:Orders.SettledAt",
    "medium:type-change:Orders.Amount",
    "medium:index-locks:Orders.IX_Orders_CustomerId",
    "medium:unique-index:Orders.IX_Orders_Reference",
    "medium:fk-validation:Orders (FK_Orders_Customers_CustomerId)",
    "info:raw-sql:",
  ]);
  const drop = report.findings.find((f) => f.rule === "drop-column");
  assert.equal(drop.line, 9);
  assert.equal(drop.op, "DropColumn");
  assert.match(drop.message, /later release/);
  assert.equal(report.findings.find((f) => f.rule === "unbounded-dml").op, "Sql");
  assert.match(report.findings.find((f) => f.rule === "narrowing").message, /200 -> 50/);
});

test("skips Designer.cs, ModelSnapshot.cs, and non-migration code", () => {
  const root = write(path.join(tmp, "skips"), {
    "src/Data/Migrations/20261201_X.Designer.cs": 'migrationBuilder.DropTable(name: "A");',
    "src/Data/Migrations/AppDbContextModelSnapshot.cs": 'migrationBuilder.DropTable(name: "A");',
    "src/Services/Cleanup.cs": 'migrationBuilder.DropTable(name: "A");',
    "src/Data/bin/Debug/Migrations/Old.cs": 'migrationBuilder.DropTable(name: "A");',
  });
  assert.deepEqual(scanJson(root, ["--all"]).files, []);
});

const SCRIPT = `IF OBJECT_ID(N'[__EFMigrationsHistory]') IS NULL
BEGIN
    CREATE TABLE [__EFMigrationsHistory] ([MigrationId] nvarchar(150) NOT NULL, CONSTRAINT [PK___EFMigrationsHistory] PRIMARY KEY ([MigrationId]));
END;
GO

IF NOT EXISTS (SELECT * FROM [__EFMigrationsHistory] WHERE [MigrationId] = N'20261201_SettlementChanges')
BEGIN
    ALTER TABLE [Orders] ADD [Priority] int NOT NULL;
END;
GO

ALTER TABLE [Orders] ADD [Status] nvarchar(max) NOT NULL DEFAULT N'';
GO

CREATE NONCLUSTERED INDEX [IX_Orders_CustomerId] ON [Orders] ([CustomerId]);
CREATE UNIQUE INDEX [IX_Orders_Reference] ON [Orders] ([Reference]) WITH (ONLINE = ON);
CREATE INDEX CONCURRENTLY ix_orders_region ON orders (region);

ALTER TABLE [Orders] ADD CONSTRAINT [FK_Orders_Customers] FOREIGN KEY ([CustomerId]) REFERENCES [Customers] ([Id]) ON DELETE CASCADE;
ALTER TABLE orders ADD CONSTRAINT fk_orders_region FOREIGN KEY (region_id) REFERENCES regions (id) NOT VALID;

EXEC sp_rename N'[Orders].[CloseOutDate]', N'SettlementDate', 'COLUMN';
ALTER TABLE [Orders] ALTER COLUMN [Reference] nvarchar(50) NOT NULL;
ALTER TABLE [Orders] DROP COLUMN [LegacyCode];
-- DROP TABLE [Commented];
DELETE FROM [Orders] WHERE [Id] = 1;
UPDATE [Orders] SET [Status] = N'Open';
DROP TABLE [OrdersArchive];
`;

test("flags risky statements in SQL scripts, including EF's generated script shape", () => {
  const root = write(path.join(tmp, "sql"), { "db/migrations/20261201_settlement.sql": SCRIPT });
  const report = scanJson(root, ["--all"]);
  const got = report.findings.map((f) => `${f.line}:${f.severity}:${f.rule}`);
  assert.deepEqual(got, [
    "9:high:not-null-no-default",
    "23:high:rename",
    "24:high:make-not-null",
    "25:high:drop-column",
    "28:high:unbounded-dml",
    "29:high:drop-table",
    "16:medium:index-locks",
    "20:medium:fk-validation",
  ]);
});

test("by default scans only migrations changed vs the base, including uncommitted ones", () => {
  const root = write(path.join(tmp, "changed"), {
    "src/Data/Migrations/20250101_Old.cs": 'protected override void Up(MigrationBuilder migrationBuilder) { migrationBuilder.DropTable(name: "Old"); }',
    "src/Data/Migrations/20250102_Edited.cs": "protected override void Up(MigrationBuilder migrationBuilder) { }",
  });
  const git = (...args) => assert.equal(spawnSync("git", ["-C", root, ...args]).status, 0, `git ${args.join(" ")}`);
  git("init", "-q");
  git("add", ".");
  git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "-m", "init");
  write(root, {
    "src/Data/Migrations/20261201_New.cs": 'protected override void Up(MigrationBuilder migrationBuilder) { migrationBuilder.DropColumn(name: "A", table: "T"); }',
    "src/Data/Migrations/20250102_Edited.cs": 'protected override void Up(MigrationBuilder migrationBuilder) { migrationBuilder.RenameTable(name: "B", newName: "C"); }',
  });
  const report = scanJson(root, ["--base", "HEAD"]);
  assert.equal(report.mode, "changed");
  assert.deepEqual(report.files, ["src/Data/Migrations/20250102_Edited.cs", "src/Data/Migrations/20261201_New.cs"]);
  assert.deepEqual(rules(report), ["high:edited-applied:", "high:rename:B -> C", "high:drop-column:T.A"]);
  assert.equal(report.findings[0].file, "src/Data/Migrations/20250102_Edited.cs", "editing a migration already on the base is flagged");

  const noBase = scan(root, ["--base", "no-such-branch"]);
  assert.equal(noBase.status, 2);
  assert.match(noBase.stderr, /--base <ref>, --all, or explicit paths/);
});

test("explicit paths scan any .sql, and --fail-on sets the exit code", () => {
  const root = write(path.join(tmp, "explicit"), {
    "artifacts/script.sql": "CREATE INDEX IX_A ON A (B);\n",
    "artifacts/safe.sql": "CREATE INDEX IX_A ON A (B) WITH (ONLINE = ON);\n",
  });
  const text = scan(root, ["artifacts/script.sql"]);
  assert.equal(text.status, 0);
  assert.match(text.stdout, /0 high, 1 medium/);
  assert.match(text.stdout, /artifacts\/script\.sql:1 {2}index-locks/);
  assert.equal(scan(root, ["artifacts/script.sql", "--fail-on", "high"]).status, 0);
  assert.equal(scan(root, ["artifacts/script.sql", "--fail-on", "medium"]).status, 1);
  assert.equal(scan(root, ["artifacts/safe.sql", "--fail-on", "medium"]).status, 0);
  assert.equal(scan(root, ["artifacts/missing.sql"]).status, 2);
  assert.equal(scan(root, ["--fail-on", "low", "--all"]).status, 2);
});
