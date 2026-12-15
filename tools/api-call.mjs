#!/usr/bin/env node
/**
 * Secret-safe local REST & GraphQL API runner for Grok Build (Desktop & CLI).
 *
 * Security controls:
 * 1. Reads Postman Environment JSON ({ values: [{ key, value, enabled }] }),
 *    plain JSON ({ key: value }), or .env files locally and substitutes {{var}}
 *    placeholders in-memory so secrets never enter the LLM context.
 * 2. Strict host allowlist: uses ALLOWED_HOSTS from your local Postman env file
 *    (supports *.sub.domain.com with >= 2 domain labels) or defaults to
 *    localhost / 127.0.0.1 / ::1 ONLY when ALLOWED_HOSTS is not set.
 *    Blocks loopback Chrome DevTools port 9222.
 * 3. Blocks interpolating secret variables into URL protocol/hostname so error
 *    messages cannot exfiltrate secrets without even making a network call.
 * 4. Blocks reading sensitive files via --body-file, --graphql-file, --vars @file,
 *    or --env-file pointing outside Postman/API env locations.
 * 5. Disables automatic HTTP redirects (redirect: "manual").
 * 6. Redacts raw, case-insensitive, JSON-escaped, URL-encoded, and Base64-encoded
 *    secret values from all stdout/stderr output. A variable is secret if Postman
 *    marks it `"type": "secret"`, it is listed in SECRET_VARS, its name contains a
 *    whole secret word (token, password, apiKey, ...; authUrl and basePath are not),
 *    or its value looks like a credential (Bearer/Basic, JWT, private key).
 *    PUBLIC_VARS (comma-separated, in the env file) overrides false positives.
 *    Env-file parse errors never echo file contents.
 * 7. Blocks mutating requests (POST/PUT/PATCH/DELETE) against normalized prod-like
 *    URLs unless --allow-prod-write is explicitly passed (and approved by hook).
 * 8. Streams response body up to --max-bytes UTF-8 bytes to prevent OOM/token bloat.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const args = process.argv.slice(2);
const opts = {
  method: null,
  url: "",
  headers: [],
  body: null,
  bodyFile: null,
  graphql: null,
  graphqlFile: null,
  vars: null,
  envFile: null,
  listVars: false,
  allowProdWrite: false,
  timeoutMs: 30000,
  maxBytes: 16000,
};

function parsePositiveInt(flag, rawVal) {
  const n = Number(rawVal);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n <= 0) {
    throw new Error(`Invalid value for ${flag}: expected a positive integer.`);
  }
  return n;
}

for (let i = 0; i < args.length; i++) {
  const a = args[i];
  const next = () => {
    if (i + 1 >= args.length) throw new Error(`Missing value for ${a}`);
    return args[++i];
  };
  if (a === "--method" || a === "-X") opts.method = next().toUpperCase();
  else if (a === "--url" || a === "-u") opts.url = next();
  else if (a === "--header" || a === "-H") opts.headers.push(next());
  else if (a === "--body" || a === "-d") opts.body = next();
  else if (a === "--body-file") opts.bodyFile = next();
  else if (a === "--graphql") opts.graphql = next();
  else if (a === "--graphql-file") opts.graphqlFile = next();
  else if (a === "--vars") opts.vars = next();
  else if (a === "--env-file") opts.envFile = next();
  else if (a === "--timeout-ms") opts.timeoutMs = parsePositiveInt(a, next());
  else if (a === "--max-bytes") opts.maxBytes = parsePositiveInt(a, next());
  else if (a === "--list-vars") opts.listVars = true;
  else if (a === "--allow-prod-write") opts.allowProdWrite = true;
  else throw new Error(`Unknown argument: ${a}`);
}

const sensitivePathPatterns = [
  /(^|\/)\.env($|\.(?!example$|sample$|template$))/i,
  /(^|\/)\.(cursor|grok)\/local(\/|$)/i,
  /postman.*env.*\.json$/i,
  /appsettings\.Production\.json$/i,
  /\.(pem|key|pfx|p12)$/i,
  /(^|\/)\.aws\/credentials$/i,
  /(^|\/)\.ssh\/(id_[^/]+|authorized_keys|config)$/i,
];

function canonicalizePath(filePath) {
  const resolved = path.resolve(filePath);
  let real = resolved;
  try {
    real = fs.realpathSync(resolved);
  } catch {
    // File may not exist yet; fall back to resolved path
  }
  return {
    resolved: resolved.replace(/\\/g, "/"),
    real: real.replace(/\\/g, "/"),
  };
}

function assertSafeInputFile(filePath, flagName) {
  const { resolved, real } = canonicalizePath(filePath);
  if (sensitivePathPatterns.some((re) => re.test(resolved) || re.test(real))) {
    throw new Error(`Blocked: ${flagName} cannot read sensitive secret/env files.`);
  }
}

function assertAllowedEnvFile(filePath) {
  const { resolved, real } = canonicalizePath(filePath);
  const allowed = (p) =>
    /(^|\/)\.(cursor|grok)\/local\/[^/]+$/i.test(p) ||
    /(^|\/)postman.*env.*\.json$/i.test(p) ||
    /(^|\/)api\.env$/i.test(p);
  if (!allowed(resolved) || !allowed(real)) {
    throw new Error(
      "Blocked: --env-file must point to a Postman/API env file inside .cursor/local/, .grok/local/, or matching *postman*env*.json / api.env."
    );
  }
}

function resolveEnvPath() {
  if (opts.envFile) {
    assertAllowedEnvFile(opts.envFile);
    return opts.envFile;
  }
  const candidates = [
    path.resolve(process.cwd(), ".cursor/local/postman.env.json"),
    path.resolve(process.cwd(), ".cursor/local/api.env"),
    path.resolve(process.cwd(), ".grok/local/postman.env.json"),
    path.resolve(process.cwd(), ".grok/local/api.env"),
    path.join(os.homedir(), ".cursor/local/postman.env.json"),
    path.join(os.homedir(), ".cursor/local/api.env"),
    path.join(os.homedir(), ".grok/local/postman.env.json"),
    path.join(os.homedir(), ".grok/local/api.env"),
  ];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

function loadVars(envPath) {
  const map = new Map();
  const postmanSecretKeys = new Set();
  let explicitAllowedHosts = [];
  if (!envPath) return { map, explicitAllowedHosts, postmanSecretKeys };

  const raw = fs.readFileSync(envPath, "utf8").replace(/^\uFEFF/, "").trim();
  if (!raw) return { map, explicitAllowedHosts, postmanSecretKeys };

  if (envPath.endsWith(".json") || raw.startsWith("{")) {
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      // Never surface the parser's message: modern V8 quotes a snippet of the input, which may be a token.
      throw new Error(
        `${path.basename(envPath)} is not valid JSON. Fix it in an editor (look for an unquoted value or a missing comma); its contents are not shown so secrets stay out of the chat.`
      );
    }
    if (Array.isArray(parsed.allowedHosts)) {
      explicitAllowedHosts = parsed.allowedHosts.map((h) => String(h).trim().toLowerCase()).filter(Boolean);
    } else if (typeof parsed.allowedHosts === "string") {
      explicitAllowedHosts = parsed.allowedHosts
        .split(",")
        .map((h) => h.trim().toLowerCase())
        .filter(Boolean);
    }
    if (Array.isArray(parsed.values)) {
      // Native Postman Environment JSON export
      for (const item of parsed.values) {
        if (item && item.key && item.enabled !== false && item.value !== undefined) {
          map.set(String(item.key), String(item.value));
          if (item.type === "secret") postmanSecretKeys.add(String(item.key));
        }
      }
    } else {
      for (const [k, v] of Object.entries(parsed)) {
        if (k === "allowedHosts") continue;
        if (v !== undefined && v !== null) map.set(String(k), String(v));
      }
    }
  } else {
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const idx = trimmed.indexOf("=");
      if (idx === -1) continue;
      const key = trimmed.slice(0, idx).trim();
      let val = trimmed.slice(idx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      map.set(key, val);
    }
  }

  const varHosts = map.get("ALLOWED_HOSTS") || map.get("allowedHosts");
  if (varHosts) {
    const parsedList = varHosts
      .split(",")
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean);
    explicitAllowedHosts = [...explicitAllowedHosts, ...parsedList];
  }

  return { map, explicitAllowedHosts, postmanSecretKeys };
}

function buildAllowlist(explicitHosts) {
  if (explicitHosts.length > 0) {
    return Array.from(new Set(explicitHosts));
  }
  return ["localhost", "127.0.0.1", "::1"];
}

function isLoopbackHost(hostname) {
  const host = String(hostname || "").toLowerCase().replace(/^\[|\]$/g, "");
  return host === "localhost" || host === "127.0.0.1" || host === "::1";
}

function isHostAllowed(hostname, allowlist) {
  const host = String(hostname || "").toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return false;
  for (const pattern of allowlist) {
    if (pattern === "*" || pattern === "*.") continue; // Never allow wildcard-all
    if (pattern.startsWith("*.")) {
      const baseDomain = pattern.slice(2);
      // Require at least 2 domain labels after *. (blocks overly broad *.com / *.net)
      if (!baseDomain || baseDomain.split(".").filter(Boolean).length < 2) continue;
      const suffix = "." + baseDomain;
      if (host.endsWith(suffix) && host.length > suffix.length) return true;
    } else if (host === pattern) {
      return true;
    }
  }
  return false;
}

// Names are split into words (camelCase, snake_case, kebab-case, dots) and matched whole, so
// authUrl, basePath, patientId, or shippingApiUrl are not mistaken for secrets.
const SECRET_WORDS = new Set([
  "token", "tokens", "secret", "secrets", "key", "keys", "apikey", "password", "passwd", "pass",
  "pwd", "passphrase", "auth", "authorization", "cookie", "cookies", "jwt", "bearer", "cred",
  "creds", "credential", "credentials", "session", "sid", "csrf", "xsrf", "hmac", "pat", "sas",
  "sig", "signature", "otp", "totp", "mfa", "pin", "dsn", "conn", "connstr", "cert", "certificate",
]);
// A name ending in one of these describes where/what, not the credential itself (authUrl, tokenEndpoint, keyName).
const PUBLIC_LAST_WORDS = new Set([
  "url", "uri", "host", "hostname", "endpoint", "path", "domain", "server", "port", "region", "name",
  "version", "scope", "scopes", "audience", "issuer", "realm", "type", "mode", "timeout", "ttl",
  "expiry", "expires", "enabled", "count", "length", "duration", "format",
]);
// Run-together lowercase names such as accesstoken, clientsecret, or db_connectionstring.
const SECRET_SUFFIXES = [
  "token", "secret", "apikey", "accesskey", "secretkey", "privatekey", "password", "passwd",
  "passphrase", "cookie", "jwt", "credentials", "signature", "connectionstring",
];
const CONFIG_VARS = new Set(["ALLOWED_HOSTS", "allowedHosts", "SECRET_VARS", "PUBLIC_VARS"]);
const NON_SECRET_VALUES = /^(?:true|false|null|undefined|yes|no|on|off)$/i;

function splitWords(name) {
  return String(name)
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((w) => w.toLowerCase());
}

function looksLikeSecretName(name) {
  const words = splitWords(name);
  if (words.length === 0) return false;
  if (PUBLIC_LAST_WORDS.has(words[words.length - 1])) return false;
  if (words.some((w) => SECRET_WORDS.has(w))) return true;
  const compact = words.join("");
  return SECRET_SUFFIXES.some((s) => compact.endsWith(s)) || compact.includes("connectionstring");
}

function looksLikeSecretValue(value) {
  const v = String(value || "").trim();
  return (
    /^(?:Bearer|Basic|Token)\s+\S{4,}/i.test(v) ||
    /^eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\./.test(v) ||
    /-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(v)
  );
}

let secretPolicy = { postmanSecret: new Set(), forcedSecret: new Set(), forcedPublic: new Set() };

function isSecretVar(name, value) {
  const key = String(name);
  if (CONFIG_VARS.has(key) || secretPolicy.forcedPublic.has(key)) return false;
  if (secretPolicy.forcedSecret.has(key) || secretPolicy.postmanSecret.has(key)) return true;
  return looksLikeSecretName(key) || looksLikeSecretValue(value);
}

function listVar(map, key) {
  return String(map.get(key) || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildRedactor(envVars) {
  const rawSecrets = new Set();
  for (const [k, v] of envVars.entries()) {
    if (v.length >= 4 && !NON_SECRET_VALUES.test(v.trim()) && isSecretVar(k, v)) {
      rawSecrets.add(v);
      const authMatch = /^(?:Bearer|Basic|Token)\s+(.+)$/i.exec(v.trim());
      if (authMatch && authMatch[1].length >= 4) {
        rawSecrets.add(authMatch[1]);
      }
    }
  }

  const exactVariants = new Set();
  const ciVariants = new Set();
  for (const s of rawSecrets) {
    exactVariants.add(s);
    const jsonEscaped = JSON.stringify(s).slice(1, -1);
    if (jsonEscaped && jsonEscaped !== s) exactVariants.add(jsonEscaped);
    const urlEncoded = encodeURIComponent(s);
    if (urlEncoded && urlEncoded !== s) exactVariants.add(urlEncoded);
    if (s.length >= 6) {
      const b64 = Buffer.from(s, "utf8").toString("base64");
      if (b64.length >= 8) exactVariants.add(b64);
    }
    if (s.length >= 8) {
      ciVariants.add(s);
      if (jsonEscaped.length >= 8) ciVariants.add(jsonEscaped);
    }
  }

  const sortedExact = Array.from(exactVariants).sort((a, b) => b.length - a.length);
  const sortedCiRegexes = Array.from(ciVariants)
    .sort((a, b) => b.length - a.length)
    .map((v) => new RegExp(escapeRegExp(v), "gi"));

  return function redact(text) {
    let out = String(text);
    for (const s of sortedExact) {
      out = out.split(s).join("[REDACTED]");
    }
    for (const re of sortedCiRegexes) {
      out = out.replace(re, "[REDACTED]");
    }
    return out;
  };
}

let envVars = new Map();
let explicitAllowedHosts = [];
let envPath = null;
let redact = (t) => String(t);

try {
  envPath = resolveEnvPath();
  const loaded = loadVars(envPath);
  envVars = loaded.map;
  explicitAllowedHosts = loaded.explicitAllowedHosts;
  secretPolicy = {
    postmanSecret: loaded.postmanSecretKeys,
    forcedSecret: new Set(listVar(envVars, "SECRET_VARS")),
    forcedPublic: new Set(listVar(envVars, "PUBLIC_VARS")),
  };
  redact = buildRedactor(envVars);
} catch (err) {
  console.error(`Error loading environment file: ${err.message}`);
  process.exit(2);
}

const allowlist = buildAllowlist(explicitAllowedHosts);

if (opts.listVars) {
  console.log(
    JSON.stringify(
      {
        envFileFound: Boolean(envPath),
        allowedHosts: allowlist,
        variables: Array.from(envVars.keys()).sort(),
        treatedAsSecret: Array.from(envVars.entries())
          .filter(([k, v]) => isSecretVar(k, v))
          .map(([k]) => k)
          .sort(),
      },
      null,
      2
    )
  );
  process.exit(0);
}

if (!opts.url) {
  console.error("Error: --url is required (or pass --list-vars to inspect available placeholder names).");
  process.exit(1);
}

function interpolate(str) {
  return String(str).replace(/\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}/g, (_, key) => {
    if (!envVars.has(key)) {
      throw new Error(`Missing Postman variable: {{${key}}}. Run --list-vars to see populated keys.`);
    }
    return envVars.get(key);
  });
}

function assertNoSecretInUrlOrigin(rawUrlTemplate) {
  // Split template into origin-like prefix (scheme + authority) vs path/query
  const schemeIdx = rawUrlTemplate.indexOf("://");
  let originPart = rawUrlTemplate;
  if (schemeIdx !== -1) {
    const pathIdx = rawUrlTemplate.indexOf("/", schemeIdx + 3);
    originPart = pathIdx === -1 ? rawUrlTemplate : rawUrlTemplate.slice(0, pathIdx);
  } else {
    const slashIdx = rawUrlTemplate.indexOf("/");
    originPart = slashIdx === -1 ? rawUrlTemplate : rawUrlTemplate.slice(0, slashIdx);
  }

  for (const match of originPart.matchAll(/\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}/g)) {
    const key = match[1];
    if (isSecretVar(key, envVars.get(key))) {
      throw new Error(
        `Blocked: secret variable {{${key}}} cannot be interpolated into URL protocol or hostname. Pass secrets in headers or request body instead.`
      );
    }
  }
}

async function readBodyCapped(res, maxBytes) {
  if (!res.body || typeof res.body.getReader !== "function") {
    const full = await res.text();
    const buf = Buffer.from(full, "utf8");
    if (buf.byteLength > maxBytes) {
      return { text: buf.subarray(0, maxBytes).toString("utf8") + "\n... [TRUNCATED]", truncated: true };
    }
    return { text: full, truncated: false };
  }

  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  let truncated = false;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
      if (total + chunk.byteLength > maxBytes) {
        const remaining = maxBytes - total;
        if (remaining > 0) chunks.push(chunk.subarray(0, remaining));
        truncated = true;
        await reader.cancel();
        break;
      }
      chunks.push(chunk);
      total += chunk.byteLength;
    }
  } finally {
    reader.releaseLock();
  }

  const text = Buffer.concat(chunks).toString("utf8");
  return { text: truncated ? text + "\n... [TRUNCATED]" : text, truncated };
}

try {
  assertNoSecretInUrlOrigin(opts.url);
  const urlStr = interpolate(opts.url);

  let parsedUrl;
  try {
    parsedUrl = new URL(urlStr);
  } catch {
    console.error("Blocked: invalid URL.");
    process.exit(2);
  }

  if (!["http:", "https:"].includes(parsedUrl.protocol)) {
    console.error(redact(`Blocked: unsupported protocol "${parsedUrl.protocol}". Only http/https allowed.`));
    process.exit(2);
  }

  if (!isHostAllowed(parsedUrl.hostname, allowlist)) {
    console.error(
      redact(
        `Blocked: host "${parsedUrl.hostname}" is not in ALLOWED_HOSTS (${allowlist.join(", ")}). ` +
          `Add your dev/staging domain to ALLOWED_HOSTS inside your local postman.env.json to permit requests.`
      )
    );
    process.exit(2);
  }

  if (isLoopbackHost(parsedUrl.hostname) && parsedUrl.port === "9222") {
    console.error("Blocked: direct HTTP calls to Chrome remote-debugging port 9222 are not allowed via api-call.mjs.");
    process.exit(2);
  }

  const isGraphQL = Boolean(opts.graphql || opts.graphqlFile);
  const method = opts.method || (isGraphQL ? "POST" : "GET");

  // Inspect post-normalization hostname & pathname to defeat percent-encoding bypasses (e.g., %70rod)
  const isMutating = !["GET", "HEAD", "OPTIONS"].includes(method);
  const prodPattern = /(^|[.\-_/])(prod\d*|prd\d*|production|live)([.\-_/]|$)/i;
  const normalizedTarget = `${parsedUrl.hostname}${parsedUrl.pathname}`;
  if (isMutating && prodPattern.test(normalizedTarget) && !opts.allowProdWrite) {
    console.error(
      "Blocked: mutating request against a production-like URL. Re-run with --allow-prod-write only if explicitly approved."
    );
    process.exit(2);
  }

  const headers = {};
  for (const rawHeader of opts.headers) {
    const idx = rawHeader.indexOf(":");
    if (idx === -1) throw new Error("Invalid header format (expected 'Name: Value').");
    const name = rawHeader.slice(0, idx).trim();
    const val = interpolate(rawHeader.slice(idx + 1).trim());
    headers[name] = val;
  }

  let bodyPayload = undefined;
  if (isGraphQL) {
    let query;
    if (opts.graphqlFile) {
      assertSafeInputFile(opts.graphqlFile, "--graphql-file");
      query = fs.readFileSync(opts.graphqlFile, "utf8");
    } else {
      query = opts.graphql;
    }
    let variables = undefined;
    if (opts.vars) {
      let varsRaw;
      if (opts.vars.startsWith("@")) {
        const varsPath = opts.vars.slice(1);
        assertSafeInputFile(varsPath, "--vars");
        varsRaw = fs.readFileSync(varsPath, "utf8");
      } else {
        varsRaw = opts.vars;
      }
      try {
        variables = JSON.parse(interpolate(varsRaw));
      } catch {
        throw new Error("Invalid JSON provided to --vars.");
      }
    }
    bodyPayload = JSON.stringify({ query: interpolate(query), ...(variables ? { variables } : {}) });
    if (!Object.keys(headers).some((h) => h.toLowerCase() === "content-type")) {
      headers["Content-Type"] = "application/json";
    }
  } else if (opts.bodyFile) {
    assertSafeInputFile(opts.bodyFile, "--body-file");
    bodyPayload = interpolate(fs.readFileSync(opts.bodyFile, "utf8"));
  } else if (opts.body !== null) {
    bodyPayload = interpolate(opts.body);
  }

  if (bodyPayload && !Object.keys(headers).some((h) => h.toLowerCase() === "content-type")) {
    const trimmed = bodyPayload.trim();
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      headers["Content-Type"] = "application/json";
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs);
  const started = Date.now();

  const res = await fetch(parsedUrl.toString(), {
    method,
    headers,
    body: bodyPayload,
    redirect: "manual",
    signal: controller.signal,
  });
  clearTimeout(timer);

  const elapsedMs = Date.now() - started;
  const contentType = res.headers.get("content-type") || "";
  const location = res.headers.get("location");
  const { text, truncated } = await readBodyCapped(res, opts.maxBytes);

  let parsedBody = text;
  if (!truncated && contentType.includes("json")) {
    try {
      parsedBody = JSON.parse(text);
    } catch {
      // keep raw text
    }
  }

  const output = {
    status: res.status,
    ok: res.ok,
    elapsedMs,
    contentType,
    ...(location ? { redirectLocation: location } : {}),
    truncated,
    body: parsedBody,
  };

  console.log(redact(JSON.stringify(output, null, 2)));
  process.exit(res.ok ? 0 : 1);
} catch (err) {
  console.error(redact(`API call failed: ${err.message}`));
  process.exit(1);
}
