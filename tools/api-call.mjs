#!/usr/bin/env node
/**
 * Secret-safe local REST & GraphQL API runner for Grok Build (Desktop & CLI).
 *
 * Security controls:
 * 1. Reads Postman Environment JSON ({ values: [{ key, value, enabled }] }),
 *    plain JSON ({ key: value }), or .env files locally and substitutes {{var}}
 *    placeholders in-memory so secrets never enter the LLM context.
 * 2. Strict host allowlist: defaults to localhost / 127.0.0.1 / ::1 ONLY unless
 *    you explicitly set ALLOWED_HOSTS (comma-separated, supports *.domain.com)
 *    in your local Postman env file. Prevents token exfiltration to arbitrary URLs.
 * 3. Disables automatic HTTP redirects (redirect: "manual") so a server cannot
 *    bounce Authorization headers to an off-allowlist host.
 * 4. Redacts secret variable values from all stdout/stderr output.
 * 5. Blocks mutating requests (POST/PUT/PATCH/DELETE) against prod-like URLs
 *    unless --allow-prod-write is explicitly passed.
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
  else if (a === "--timeout-ms") opts.timeoutMs = Number(next());
  else if (a === "--max-bytes") opts.maxBytes = Number(next());
  else if (a === "--list-vars") opts.listVars = true;
  else if (a === "--allow-prod-write") opts.allowProdWrite = true;
  else throw new Error(`Unknown argument: ${a}`);
}

function resolveEnvPath() {
  if (opts.envFile) return opts.envFile;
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
  let explicitAllowedHosts = [];
  if (!envPath) return { map, explicitAllowedHosts };

  const raw = fs.readFileSync(envPath, "utf8").trim();
  if (!raw) return { map, explicitAllowedHosts };

  if (envPath.endsWith(".json") || raw.startsWith("{")) {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed.allowedHosts)) {
      explicitAllowedHosts = parsed.allowedHosts.map((h) => String(h).trim().toLowerCase()).filter(Boolean);
    }
    if (Array.isArray(parsed.values)) {
      // Native Postman Environment JSON export
      for (const item of parsed.values) {
        if (item && item.key && item.enabled !== false && item.value !== undefined) {
          map.set(String(item.key), String(item.value));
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

  return { map, explicitAllowedHosts };
}

function buildAllowlist(explicitHosts) {
  const defaults = ["localhost", "127.0.0.1", "::1"];
  return Array.from(new Set([...defaults, ...explicitHosts]));
}

function isHostAllowed(hostname, allowlist) {
  const host = String(hostname || "").toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return false;
  for (const pattern of allowlist) {
    if (pattern === "*") continue; // Never allow wildcard-all
    if (pattern.startsWith("*.")) {
      const suffix = pattern.slice(1); // ".dev.example.com"
      if (host.endsWith(suffix) && host.length > suffix.length) return true;
    } else if (host === pattern) {
      return true;
    }
  }
  return false;
}

const envPath = resolveEnvPath();
const { map: envVars, explicitAllowedHosts } = loadVars(envPath);
const allowlist = buildAllowlist(explicitAllowedHosts);

if (opts.listVars) {
  console.log(
    JSON.stringify(
      {
        envFileFound: Boolean(envPath),
        allowedHosts: allowlist,
        variables: Array.from(envVars.keys()).sort(),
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

const secretValues = [];
for (const [k, v] of envVars.entries()) {
  if (v.length >= 6 && /token|secret|key|pass|auth|cookie|jwt|bearer/i.test(k)) {
    secretValues.push(v);
  }
}

function redact(text) {
  let out = String(text);
  for (const s of secretValues) {
    out = out.split(s).join("[REDACTED]");
  }
  return out;
}

function interpolate(str) {
  return String(str).replace(/\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}/g, (_, key) => {
    if (!envVars.has(key)) {
      throw new Error(`Missing Postman variable: {{${key}}}. Run --list-vars to see populated keys.`);
    }
    return envVars.get(key);
  });
}

try {
  const urlStr = interpolate(opts.url);
  let parsedUrl;
  try {
    parsedUrl = new URL(urlStr);
  } catch {
    console.error("Blocked: invalid URL.");
    process.exit(2);
  }

  if (!["http:", "https:"].includes(parsedUrl.protocol)) {
    console.error(`Blocked: unsupported protocol "${parsedUrl.protocol}". Only http/https allowed.`);
    process.exit(2);
  }

  if (!isHostAllowed(parsedUrl.hostname, allowlist)) {
    console.error(
      `Blocked: host "${parsedUrl.hostname}" is not in ALLOWED_HOSTS (${allowlist.join(", ")}). ` +
        `Add your dev/staging domain to ALLOWED_HOSTS inside your local postman.env.json to permit requests.`
    );
    process.exit(2);
  }

  const isGraphQL = Boolean(opts.graphql || opts.graphqlFile);
  const method = opts.method || (isGraphQL ? "POST" : "GET");

  const isMutating = !["GET", "HEAD", "OPTIONS"].includes(method);
  if (isMutating && /\bprod\b|\bproduction\b/i.test(urlStr) && !opts.allowProdWrite) {
    console.error("Blocked: mutating request against a production-like URL. Re-run with --allow-prod-write only if explicitly approved.");
    process.exit(2);
  }

  const headers = {};
  for (const rawHeader of opts.headers) {
    const idx = rawHeader.indexOf(":");
    if (idx === -1) throw new Error(`Invalid header format (expected 'Name: Value'): ${rawHeader}`);
    const name = rawHeader.slice(0, idx).trim();
    const val = interpolate(rawHeader.slice(idx + 1).trim());
    headers[name] = val;
  }

  let bodyPayload = undefined;
  if (isGraphQL) {
    const query = opts.graphqlFile ? fs.readFileSync(opts.graphqlFile, "utf8") : opts.graphql;
    let variables = undefined;
    if (opts.vars) {
      const varsRaw = opts.vars.startsWith("@")
        ? fs.readFileSync(opts.vars.slice(1), "utf8")
        : opts.vars;
      variables = JSON.parse(interpolate(varsRaw));
    }
    bodyPayload = JSON.stringify({ query: interpolate(query), ...(variables ? { variables } : {}) });
    if (!Object.keys(headers).some((h) => h.toLowerCase() === "content-type")) {
      headers["Content-Type"] = "application/json";
    }
  } else if (opts.bodyFile) {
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
  let text = await res.text();
  let truncated = false;
  if (Buffer.byteLength(text, "utf8") > opts.maxBytes) {
    text = text.slice(0, opts.maxBytes) + "\n... [TRUNCATED]";
    truncated = true;
  }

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
