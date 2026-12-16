# AGENTS.md

<!-- Keep this file short (< 80 lines). Put language/framework details in glob-scoped .cursor/rules/*.mdc files. -->

## Tech Stack
- **Backend:** .NET (C# / ASP.NET Core)
- **Frontend:** TypeScript + React + AG Grid
- **Cloud / IaC:** AWS
- **Observability:** Datadog (APM, Logs, Metrics, Monitors)
- **Workflow:** GitHub (code/PRs via `gh` CLI) + Azure DevOps (tickets via scoped `ado` MCP)

## Verification Commands (Customize for This Repo)
- **Backend build & test:** `dotnet build --no-restore` / `dotnet test`
- **Frontend typecheck & lint:** `npm run typecheck` / `npm run lint`
- **Frontend test:** `npm test`
- **IaC diff (read-only):** `npx cdk diff` or `terraform plan`

## Gold-Standard Reference Examples (Fill In 2–3 Paths)
<!-- Point agents at your cleanest recent code so they mirror modern patterns, e.g.:
- Modern REST slice: `src/.../ExampleController.cs` → `ExampleService.cs` → `ExampleRepository.cs`
- Modern GraphQL slice: `src/.../ExampleQueries.cs` / `ExampleMutations.cs` → `ExampleService.cs` → `ExampleRepository.cs`
- Modern React + AG Grid slice: `web/src/.../ExampleGrid.tsx`
-->

## Deprecation Syntax (Paste One Real Example From This Repo)
<!-- e.g. C#: [Obsolete("Use OrderQueryService.GetOrdersAsync instead. Expires 2027-06-30.")]
     TS:  /** @deprecated Use useOrdersQuery instead. Expires 2027-06-30. */ -->

## Database Migrations (Fill In; used by /migration-check)
<!-- - Engine: SQL Server | Azure SQL | PostgreSQL | Aurora …
     - Migrations run: before the app rollout | after it | at app startup (Database.Migrate())
     - How: EF migration bundle | idempotent script in the pipeline | …
     - Large / hot tables: dbo.Orders (~40M rows, constant writes), … -->

## Domain Glossary
- Business terms live in `GLOSSARY.md` (repo root). Read it before naming new domain concepts; `/grill` proposes additions.

## Repo-Wide Invariants
- Never commit secrets, `.env*` files, AWS keys, or Datadog API/App keys.
- Never run destructive cloud commands (`cdk destroy`, `terraform destroy`, `aws ... delete-*`).
- Always include `AB#<work-item-id>` in GitHub PR descriptions (`Related to AB#<id>` or `Resolves AB#<id>`).
- Never claim a task is complete until relevant builds, typechecks, and tests have actually run and passed.
