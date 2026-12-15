// End-to-end tests for tools/api-call.mjs against a local echo server.
// Every value below is fake. HOME/USERPROFILE point at a temp folder, so your real
// ~/.cursor/local env file is never read.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const execFileAsync = promisify(execFile);
const TOOL = fileURLToPath(new URL("../tools/api-call.mjs", import.meta.url));

const FAKE = {
  bearer: "Bearer FAKE-test-token-abc123",
  opaque: "opaque-fake-value-777",
  tenant: "acme-tenant-name",
  keyId: "public-key-id-12345",
};

let server;
let baseUrl;
let workDir;
const requests = [];

function writeEnv(dir, content) {
  fs.mkdirSync(path.join(dir, ".cursor", "local"), { recursive: true });
  fs.writeFileSync(path.join(dir, ".cursor", "local", "postman.env.json"), content);
}

async function run(args, cwd = workDir) {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [TOOL, ...args], {
      cwd,
      env: { ...process.env, HOME: cwd, USERPROFILE: cwd },
      timeout: 15000,
    });
    return { code: 0, stdout, stderr };
  } catch (err) {
    if (typeof err.code !== "number") throw err;
    return { code: err.code, stdout: err.stdout, stderr: err.stderr };
  }
}

before(async () => {
  server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      requests.push({ method: req.method, url: req.url, headers: req.headers, body });
      if (req.url === "/redirect") {
        res.writeHead(302, { Location: `${baseUrl}/echo` });
        res.end();
        return;
      }
      const auth = req.headers.authorization || "";
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          method: req.method,
          url: req.url,
          headers: req.headers,
          body,
          // Encoded copies of the credential, to prove the redactor catches them too.
          authBase64: Buffer.from(auth).toString("base64"),
          authUrlEncoded: encodeURIComponent(auth),
        })
      );
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  workDir = fs.mkdtempSync(path.join(os.tmpdir(), "api-call-test-"));
  writeEnv(
    workDir,
    JSON.stringify({
      name: "Fake Dev",
      values: [
        { key: "baseUrl", value: baseUrl, enabled: true },
        { key: "authUrl", value: baseUrl, enabled: true },
        { key: "basePath", value: "/api/v2", enabled: true },
        { key: "bearerToken", value: FAKE.bearer, enabled: true },
        { key: "opaqueValue", value: FAKE.opaque, type: "secret", enabled: true },
        { key: "tenantName", value: FAKE.tenant, enabled: true },
        { key: "clientKeyId", value: FAKE.keyId, enabled: true },
        { key: "disabledThing", value: "should-not-load", enabled: false },
        { key: "ALLOWED_HOSTS", value: "127.0.0.1,api.dev.example.test,api.prod.example.test", enabled: true },
        { key: "SECRET_VARS", value: "tenantName", enabled: true },
        { key: "PUBLIC_VARS", value: "clientKeyId", enabled: true },
      ],
    })
  );
});

after(() => {
  server?.close();
  if (workDir) fs.rmSync(workDir, { recursive: true, force: true });
});

test("--list-vars shows names and the secret classification, never values", async () => {
  const { code, stdout } = await run(["--list-vars"]);
  assert.equal(code, 0);
  const info = JSON.parse(stdout);
  assert.equal(info.envFileFound, true);
  assert.ok(info.variables.includes("bearerToken"));
  assert.ok(!info.variables.includes("disabledThing"));
  assert.deepEqual(info.treatedAsSecret, ["bearerToken", "opaqueValue", "tenantName"]);
  for (const v of Object.values(FAKE)) assert.ok(!stdout.includes(v), `list-vars leaked ${v}`);
});

test("GET with {{authUrl}} host and {{basePath}}: real values sent, secrets redacted in output", async () => {
  requests.length = 0;
  const { code, stdout, stderr } = await run([
    "--url", "{{authUrl}}{{basePath}}/connect/token",
    "-H", "Authorization: {{bearerToken}}",
    "-H", "X-Opaque: {{opaqueValue}}",
    "-H", "X-Tenant: {{tenantName}}",
    "-H", "X-Key-Id: {{clientKeyId}}",
  ]);
  assert.equal(code, 0, stderr);

  // The server saw the real values...
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, "/api/v2/connect/token");
  assert.equal(requests[0].headers.authorization, FAKE.bearer);
  assert.equal(requests[0].headers["x-opaque"], FAKE.opaque);

  // ...but the output the AI reads does not contain them, in any encoding.
  const out = JSON.parse(stdout);
  assert.equal(out.status, 200);
  assert.equal(out.body.url, "/api/v2/connect/token", "basePath must not be redacted");
  assert.equal(out.body.headers.authorization, "[REDACTED]");
  assert.equal(out.body.headers["x-opaque"], "[REDACTED]", "Postman type: secret is redacted");
  assert.equal(out.body.headers["x-tenant"], "[REDACTED]", "SECRET_VARS forces redaction");
  assert.equal(out.body.headers["x-key-id"], FAKE.keyId, "PUBLIC_VARS overrides the name heuristic");
  assert.equal(out.body.authBase64, "[REDACTED]");
  assert.equal(out.body.authUrlEncoded, "[REDACTED]");
  for (const v of [FAKE.bearer, "FAKE-test-token-abc123", FAKE.opaque, FAKE.tenant]) {
    assert.ok(!stdout.includes(v), `output leaked ${v}`);
  }
});

test("redirects are reported, not followed", async () => {
  requests.length = 0;
  const { code, stdout } = await run(["--url", "{{baseUrl}}/redirect"]);
  assert.equal(code, 1);
  const out = JSON.parse(stdout);
  assert.equal(out.status, 302);
  assert.ok(out.redirectLocation.endsWith("/echo"));
  assert.equal(requests.length, 1);
});

test("hosts outside ALLOWED_HOSTS are blocked before any request", async () => {
  const { code, stderr } = await run(["--url", "https://evil.example.com/collect"]);
  assert.equal(code, 2);
  assert.match(stderr, /not in ALLOWED_HOSTS/);
});

test("secret variables cannot be placed in the URL host", async () => {
  for (const key of ["bearerToken", "opaqueValue"]) {
    const { code, stderr } = await run(["--url", `https://{{${key}}}.example.test/x`]);
    assert.notEqual(code, 0);
    assert.match(stderr, new RegExp(`secret variable \\{\\{${key}\\}\\} cannot be interpolated`));
    assert.ok(!stderr.includes(FAKE.opaque) && !stderr.includes("FAKE-test-token"));
  }
});

test("--body-file cannot send the env file", async () => {
  requests.length = 0;
  const { code, stderr } = await run([
    "-X", "POST", "--url", "{{baseUrl}}/echo", "--body-file", ".cursor/local/postman.env.json",
  ]);
  assert.notEqual(code, 0);
  assert.match(stderr, /--body-file cannot read sensitive/);
  assert.equal(requests.length, 0);
});

test("mutating a production-like URL needs --allow-prod-write", async () => {
  const { code, stderr } = await run(["-X", "POST", "--url", "https://api.prod.example.test/orders", "-d", "{}"]);
  assert.equal(code, 2);
  assert.match(stderr, /production-like URL/);
});

test("Chrome remote-debugging port 9222 is blocked", async () => {
  const { code, stderr } = await run(["--url", "http://127.0.0.1:9222/json"]);
  assert.equal(code, 2);
  assert.match(stderr, /9222/);
});

test("an unknown placeholder fails with a hint", async () => {
  const { code, stderr } = await run(["--url", "{{baseUrl}}/{{nope}}"]);
  assert.equal(code, 1);
  assert.match(stderr, /Missing Postman variable: \{\{nope\}\}/);
});

test("a malformed env file never echoes its contents", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "api-call-bad-env-"));
  try {
    writeEnv(dir, '{ "bearerToken": FAKE-LEAK-SENTINEL-999 }');
    const { code, stdout, stderr } = await run(["--list-vars"], dir);
    assert.equal(code, 2);
    assert.match(stderr, /not valid JSON/);
    assert.ok(!(stdout + stderr).includes("FAKE-LEAK-SENTINEL"), "parser error leaked file contents");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
