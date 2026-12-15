---
name: api-call
description: Execute REST or GraphQL API calls safely using local Postman environment variables via blind {{placeholder}} substitution and strict host allowlisting.
disable-model-invocation: true
argument-hint: "<ENDPOINT_OR_GRAPHQL_QUERY_DESCRIPTION>"
---

# Secret-Safe API & GraphQL Caller

## Security Rules (Mandatory)
- **Never read `.cursor/local/postman.env.json`, `.grok/local/postman.env.json`, or `.env`** directly.
- Always reference variables strictly by `{{variableName}}` placeholders.
- `api-call.mjs` enforces an `ALLOWED_HOSTS` allowlist (defaulting to `localhost`/`127.0.0.1`/`::1` only) and disables automatic redirects so tokens cannot leak to external domains.

## 1. Discover Available Placeholders & Allowed Hosts (Safe)
Run (use `.cursor/tools/api-call.mjs`, or `~/.cursor/tools/api-call.mjs` if not initialized in the repo):
```bash
node .cursor/tools/api-call.mjs --list-vars
```

## 2. Execute the Request
- **REST example:**
  ```bash
  node .cursor/tools/api-call.mjs --method GET --url "{{baseUrl}}/api/orders" --header "Authorization: Bearer {{bearerToken}}" --header "X-Tenant-Id: {{tenantId}}"
  ```
- **GraphQL example:**
  ```bash
  node .cursor/tools/api-call.mjs --url "{{graphqlUrl}}" --header "Authorization: Bearer {{bearerToken}}" --graphql 'query($id: ID!) { order(id: $id) { id status } }' --vars '{"id":"123"}'
  ```
- Keep payloads concise (`--max-bytes 16000` is enforced by default to avoid token bloat).
- For any mutating call (`POST`/`PUT`/`PATCH`/`DELETE`) outside localhost/dev, confirm with the user before running.

## 3. Summarize Results
Report HTTP status, latency (`elapsedMs`), GraphQL `errors` (if any), and how the response verifies (or contradicts) the expected .NET controller / GraphQL resolver behavior.
