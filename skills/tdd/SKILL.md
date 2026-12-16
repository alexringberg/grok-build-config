---
name: tdd
description: Red-green-refactor discipline for .NET and TypeScript/React changes, one behavior at a time, using the repo's existing test frameworks. Use when implementing a feature or bug fix that can be covered by an automated test, inside /implement, or when the user asks for test-first work.
---

# Test-Driven Development (One Behavior at a Time)

## The Loop
1. **Red:** write one test for one behavior, through the code's public interface (a service method, an endpoint, a hook, what the user sees). Run it and **watch it fail for the expected reason**: a failed assertion, not a typo. In C#, add a minimal stub first so the failure is an assertion rather than a compile error.
2. **Green:** write the smallest production change that passes it. No extra parameters, branches, or "while I'm here" features.
3. **Refactor (only while green):** tidy names (use `GLOSSARY.md` terms), layering (`Controller / Query-Mutation → Service → Repository`), and duplication. Re-run the tests after every refactor.
4. Repeat for the next behavior (edge case, error path, next acceptance criterion).

**Bug fixes:** first write a test that reproduces the bug and fails, then fix it. That test is the regression test.

## Use What the Repo Already Has
- Match the existing test project, framework, and helpers: xUnit/NUnit/MSTest, FluentAssertions, the existing fixture or `WebApplicationFactory` setup, Vitest or Jest, React Testing Library, MSW. **Never add a new test framework or mocking library** without asking.
- Mirror the newest well-written test file near the code (check `git log -1 --format=%cs -- <file>`), not the oldest.
- Run only what you touched while looping, then widen:
  - .NET: `dotnet test <TestProject> --filter "FullyQualifiedName~<ClassOrMethod>"`
  - Frontend: `npx vitest run <path>` or `npm test -- <path>` (whatever `package.json` uses)

## What Good Tests Look Like Here
- **Behavior over implementation:** assert on returned values, persisted state, HTTP status and ProblemDetails, rendered text and roles. Avoid asserting that a mock was called unless the call *is* the behavior (an email sent, a message published).
- **Services:** fake the repository boundary, or use the repo's real-database integration setup if one exists. Never mock the class under test.
- **Endpoints / GraphQL:** cover auth and tenant checks and the validation failure path, not just the happy path.
- **React:** query like a user (`getByRole`, `getByLabelText`); test hooks through a component unless the repo already tests hooks directly.
- **AG Grid:** unit-test `valueGetter` / `valueFormatter` / `comparator` functions as plain functions; test grid interaction only if the repo already has a grid test setup.
- One behavior per test, named for it in domain terms (`Settlement_is_rejected_when_trade_is_cancelled`).

## Where TDD Doesn't Fit
Say so, and use the right check instead of writing a hollow test: layout and visual polish (`/ui-review`), IaC (`cdk diff` / `terraform plan`), EF migrations (generate and read the SQL script), config and wiring (run the app or an existing smoke test).

## Never
- Weaken, skip, or delete a failing test to get green, or update snapshots without reading the diff.
- Write the production code first and the test after, then call it TDD.
- Keep going after the same test fails twice for reasons you can't explain: stop and report (the 2-strike rule).
