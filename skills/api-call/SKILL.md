---
name: api-call
description: Execute REST, GraphQL, or gRPC API calls safely via the local Ricochet CLI (`rico`) when installed (saved requests or ad-hoc calls), falling back to api-call.mjs with blind {{placeholder}} substitution and strict host allowlisting.
disable-model-invocation: true
argument-hint: "<SAVED_REQUEST_OR_ENDPOINT_DESCRIPTION>"
---

# Secret-Safe API, GraphQL & gRPC Caller

## Security Rules (Mandatory)
- **Never read `.cursor/local/postman.env.json`, `.grok/local/postman.env.json`, `.env`, `environments/local.yaml`, or Ricochet's local config/personal directories** (`~/.ricochet/`, `.ricochet/`, `%APPDATA%/dev.ricochet.app`, `Library/Application Support/dev.ricochet.app`, `~/.config/dev.ricochet.app`).
- Always reference secrets strictly by `{{variableName}}` or `{{secret:NAME}}` placeholders. Never run `rico curl --include-secrets` or any command that prints/exports secret values.
- Always pass `--safe` with `rico run` / `rico send` (disables automatic redirects, blocks prod writes, caps body size at 16 KB, enforces `ALLOWED_HOSTS` if defined, and redacts all resolved secrets from output).
- For any mutating call (`POST`/`PUT`/`PATCH`/`DELETE`) outside localhost/dev, confirm with the user before running. Never pass `--allow-prod-write` unless the user explicitly approves mutating a production-like target.

## 1. Detect Runner (Prefer Ricochet CLI `rico` When Installed)
Run:
```bash
rico --version
```
- **If `rico` succeeds:** use **Path A (`rico` CLI)** below.
- **If `rico` is not installed:** use **Path B (`api-call.mjs` fallback)** below.

## Path A: Ricochet CLI (`rico`) (Preferred)

### A1. Discover Workspaces, Environments, Variables & Saved Requests (Safe — Names Only)
When run outside a Ricochet workspace repo, `rico` automatically discovers your active Ricochet desktop workspace (or set `-w <path>` / `RICOCHET_WORKSPACE`):
```bash
rico workspaces --json
rico list --json
rico vars --env <env-id> --json
```
*(Add `-c <collection>` for multi-collection workspaces, or `--search <term>` on `rico list` to filter requests.)*

### A2. Execute a Saved Request (When a Matching Request Exists)
Prefer running an existing saved Ricochet request (HTTP, GraphQL, or gRPC) so its auth, headers, and body stay in sync:
```bash
rico run <request-id-or-path> --env <env-id> --safe --json
```
Override non-secret variables inline if needed:
```bash
rico run <request-id-or-path> --env <env-id> --var orderId=123 --safe --json
```

### A3. Execute an Ad-Hoc REST or GraphQL Request (Inheriting Ricochet Environments & Auth)
- **REST example:**
  ```bash
  rico send --env <env-id> --method GET --url "{{baseUrl}}/api/orders" --header "X-Tenant-Id: {{tenantId}}" --safe --json
  ```
- **GraphQL example:**
  ```bash
  rico send --env <env-id> --url "{{graphqlUrl}}" --graphql 'query($id: ID!) { order(id: $id) { id status } }' --vars '{"id":"123"}' --safe --json
  ```

## Path B: `api-call.mjs` Fallback (When `rico` Is Not Installed)

### B1. Discover Available Placeholders & Allowed Hosts (Safe)
Run (use `.cursor/tools/api-call.mjs`, or `~/.cursor/tools/api-call.mjs` if not initialized in the repo):
```bash
node .cursor/tools/api-call.mjs --list-vars
```

### B2. Execute the Request
- **REST example:**
  ```bash
  node .cursor/tools/api-call.mjs --method GET --url "{{baseUrl}}/api/orders" --header "Authorization: Bearer {{bearerToken}}" --header "X-Tenant-Id: {{tenantId}}"
  ```
- **GraphQL example:**
  ```bash
  node .cursor/tools/api-call.mjs --url "{{graphqlUrl}}" --header "Authorization: Bearer {{bearerToken}}" --graphql 'query($id: ID!) { order(id: $id) { id status } }' --vars '{"id":"123"}'
  ```

## 3. Summarize Results
Report the runner used (`rico` or `api-call.mjs`), HTTP/gRPC status, latency (`timings.totalMs` / `elapsedMs`), GraphQL `errors` (if any), and how the response verifies (or contradicts) the expected .NET controller / GraphQL resolver behavior.
