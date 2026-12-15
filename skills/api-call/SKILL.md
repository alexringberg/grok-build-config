---
name: api-call
description: Execute REST or GraphQL API calls safely using local Postman environment variables via blind {{placeholder}} substitution (secrets never enter chat context).
disable-model-invocation: true
argument-hint: "<ENDPOINT_OR_GRAPHQL_QUERY_DESCRIPTION>"
---

# Secret-Safe API & GraphQL Caller

## Security Rules (Mandatory)
- **Never read `.grok/local/postman.env.json` or `.grok/local/api.env`** directly.
- Always reference variables strictly by `{{variableName}}` placeholders.

## 1. Discover Available Placeholders (Safe)
Run:
```bash
node .grok/tools/api-call.mjs --list-vars
```
*(Or read `.grok/api-vars.example.json` if present.)*

## 2. Execute the Request
- **REST example:**
  ```bash
  node .grok/tools/api-call.mjs --method GET --url "{{baseUrl}}/api/orders" --header "Authorization: Bearer {{bearerToken}}" --header "X-Tenant-Id: {{tenantId}}"
  ```
- **GraphQL example:**
  ```bash
  node .grok/tools/api-call.mjs --url "{{graphqlUrl}}" --header "Authorization: Bearer {{bearerToken}}" --graphql 'query($id: ID!) { order(id: $id) { id status } }' --vars '{"id":"123"}'
  ```
- Keep payloads concise (`--max-bytes 16000` is enforced by default to avoid token bloat).
- For any mutating call (`POST`/`PUT`/`PATCH`/`DELETE`) outside localhost/dev, confirm with the user before running.

## 3. Summarize Results
Report HTTP status, latency (`elapsedMs`), GraphQL `errors` (if any), and how the response verifies (or contradicts) the expected .NET controller / GraphQL resolver behavior.
