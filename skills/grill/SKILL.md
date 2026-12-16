---
name: grill
description: Interview the user one question at a time until a plan, ticket, or design has no open decisions left, and keep the repo's GLOSSARY.md honest along the way. Use before planning or implementing when acceptance criteria, edge cases, or domain terms are unclear, inside /ticket-plan, or when the user asks to be grilled or to "poke holes" in an idea.
argument-hint: "[ADO_ID, plan file, or the idea to pressure-test]"
---

# Grill: Resolve Every Open Decision Before Code

Goal: reach shared understanding cheaply, before any code exists. Never edit production code while grilling.

## 1. Load Context First (Answer What You Can Yourself)
- Read `GLOSSARY.md` (repo root, or the path `AGENTS.md` names) and, if given, the ADO work item via `ado` MCP or the `.grok/plans/AB<id>.md` file.
- Look in the code, tests, and ADO comments before asking. Only ask what the user (or their PO) actually has to decide.
- Build a private list of open decisions, ordered so that answers others depend on come first (scope → behavior → edge cases → data/contracts → rollout).

## 2. Ask One Question per Message
- One question, then stop and wait. Never batch questions.
- Make it answerable fast: offer 2–4 concrete options when you can, and **always state your recommended answer and why** in one line, so "yes" is a valid reply.
- Quote the ticket or code that raised the question (`file:line` or the acceptance-criterion text).
- If an answer opens new branches, add them to the list; follow the deepest unresolved branch before moving on.
- Prioritize by impact. Stop when what's left wouldn't change the design (log those as assumptions), when the user says "enough", or after ~15 questions; then ask whether to continue.

## 3. Challenge Domain Language as You Go
- When the ticket, the user, or the code uses a business term, check it against `GLOSSARY.md`:
  - **Listed under another name** (an *Avoid* synonym): point it out and use the canonical term from then on.
  - **Same word, different meaning** than the glossary or the code: ask which meaning is meant; that's usually a real requirement bug.
  - **New term:** propose a one-line definition, its *Avoid* synonyms, and the code name it should map to.
- Use glossary terms in every question and in the final summary.

## 4. Close With a Decision Record
Output, then wait for approval:
1. **Decisions:** each resolved question → the answer, one line each.
2. **Assumptions:** low-impact items you decided without asking (the user can veto).
3. **Still open:** anything only someone else (PO, another team) can answer, with who to ask.
4. **Proposed `GLOSSARY.md` changes:** the exact lines to add or edit.

Apply the glossary edit only after the user approves it. If a calling skill (e.g. `/ticket-plan`) is running, hand the decision record back to it instead of starting implementation.
