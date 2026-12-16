# Bugbot PR Review Rules

Focus strictly on high-signal defects. Ignore formatting or style issues already handled by ESLint, Prettier, or `dotnet format`.

## 1. .NET / Backend & Architecture
- **Layering & God-Files:** Flag business logic or direct DB access inside REST Controllers or GraphQL Queries/Mutations (must go through Services → Repositories), and flag adding substantial new logic onto oversized legacy files instead of extracting clean classes.
- **Minimal Comments:** Flag excessive narrator comments that explain *what* the code does—recommend clearer naming/structure (or explicit tech-debt tracking if unavoidable).
- **Deprecation Hygiene:** Flag any newly added call site depending on deprecated code, any newly deprecated symbol missing an explicit expiration date and replacement pointer, and any past-expiration deprecated code touched by the PR.
- **Domain Language:** If the repo has a `GLOSSARY.md`, flag new domain names (classes, DTO/GraphQL fields, columns, UI labels) that use a term it lists under *Avoid*, or introduce a second name for a concept it already defines.
- **Async & Cancellation:** Flag blocking calls on async code (`.Result`, `.Wait()`, `.GetAwaiter().GetResult()`) and missing `CancellationToken` propagation in controllers, handlers, and repository/HTTP calls.
- **DI Lifetimes:** Flag `Scoped` services injected into `Singleton` services (captive dependency bug).
- **Data Access:** Flag N+1 queries inside loops, unbounded queries without pagination/limits, and destructive EF Core / SQL migrations (column/table drops or non-nullable columns without defaults).
- **Auth & Tenancy:** Every new endpoint or handler must enforce authentication and resource/tenant authorization checks.

## 2. TypeScript / React / AG Grid
- **Type Safety:** Flag unsafe `as any` casts or unvalidated external API payloads bypassing runtime/schema checks.
- **AG Grid Stability & Perf:** Flag unmemoized `columnDefs`, `defaultColDef`, or `getRowId` objects/functions recreated on every render, missing `getRowId` on mutable/refreshing grids, and mixing deprecated AG Grid CSS theme imports with the v33+ Theming API (`theme={...}`).
- **React Safety:** Flag missing cleanup in `useEffect` subscriptions/timers, unstable dependencies causing render loops, and unsanitized HTML (`dangerouslySetInnerHTML`) in cells or components.

## 3. AWS & IaC
- **IAM Least Privilege:** Flag wildcard permissions (`Action: "*"` or `Resource: "*"`) unless explicitly justified.
- **Stateful Safety:** Flag IaC changes that cause replacement/deletion of stateful resources (RDS, DynamoDB, S3 buckets, KMS keys) or remove encryption/public-access blocks.

## 4. Datadog & Observability
- **No PII/Secrets in Telemetry:** Flag logging of tokens, passwords, auth headers, SSNs, or raw PII payloads.
- **Metric Cardinality:** Flag high-cardinality values (`userId`, `requestId`, `email`, raw URLs with IDs) used as Datadog **metric** tags (causes custom-metric billing explosions).
- **Structured Logging:** Flag string-interpolated C# log calls (`_logger.LogInformation($"...")`) instead of structured message templates.
