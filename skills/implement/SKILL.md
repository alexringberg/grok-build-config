---
name: implement
description: Build an approved ticket plan one vertical slice at a time, test-first, verifying and ticking off each slice in the plan file, and stopping at scope, legacy, or deprecation gates and after two failed fixes.
disable-model-invocation: true
argument-hint: "<ADO_ID or path to .grok/plans/AB<id>.md>"
---

# Implement an Approved Plan

Chat 2 of the ticket flow (`Sonnet 5.5`, or `Composer 2.5` for chores). Start in a fresh chat.

## 1. Load and Check
- Read `.grok/plans/AB<id>.md` (ID from the argument or the branch name). No file: stop and suggest `/ticket-plan`.
- Check its `**Status:**` line. `Approved YYYY-MM-DD`: go on. `Draft`: stop; the user approves it in the `/ticket-plan` chat, or edits the line themselves. No `**Status:**` line (a plan written before the template): ask once whether it is approved, and on a yes add `**Status:** Approved YYYY-MM-DD` under the title.
- If it has a `## Handoff` section, resume from its **Next Step**, and treat **Dead Ends** as off-limits unless you have new evidence.
- Read `AGENTS.md` (verification commands, gold-standard paths) and `GLOSSARY.md`.
- Branch: if you're on `main`/`master`, propose `<type>/<id>-<short-slug>` (for example `feat/<id>-<short-slug>` or `fix/<id>-<short-slug>`) and create it only after a yes. Uncommitted changes that the handoff doesn't explain: stop and ask.
- Ask once: **commit after each green slice?** (default yes, `AB#<id>: <slice>` messages; never push, since `/create-pr` does that). That answer covers every slice in this chat.

## 2. Confirm the Build Slices
- Use the plan's **Build Slices** section. If the plan only has a file-by-file map, turn it into slices first and add them to the plan as a checklist.
- A slice is one thin end-to-end behavior, usually one acceptance criterion: test → repository → service → controller/resolver → UI. Order them so each builds on the last and the riskiest unknown comes first.
- Show the slice list (one line each, plus the AC it covers) and get one approval before writing code.

## 3. Build Each Slice
For each unchecked slice:
1. Follow the `tdd` skill: failing test (seen failing), smallest change to pass, refactor while green.
2. Run the slice's targeted tests, then the build and typecheck for the touched side (backend and/or frontend) from `AGENTS.md`.
3. If the slice adds or edits an EF migration, run `migration-check` before ticking it. A 🔴 verdict means the slice needs splitting: stop and re-plan with the user.
4. Tick the slice in the plan file, and commit if agreed.
5. Report in one or two lines: the slice, files touched, the commands run and their results, then move on.

Batch questions for the end where you can; only stop mid-slice for the gates below.

## 4. Stop and Ask When
- The slice needs a change the plan doesn't cover (a new endpoint, migration, IaC, or dependency): **scope gate**.
- The only reference pattern is more than a year old, or the work would grow a god-file: **legacy gate** (05-coding-standards §3).
- The code would call something deprecated, or something past its expiration: **deprecation gate** (§4).
- A needed business term is missing from `GLOSSARY.md`: propose the entry.
- **The same failure survives two fix attempts:** stop. Report the exact command and error and what you ruled out, and suggest `/handoff` (reason: 2-strike) and a fresh chat, possibly on the other model family.
- The chat is getting long: finish the current slice, then suggest `/handoff`.

Record any decision that changes the plan in the plan's **Decisions & Assumptions** section, not just in chat. If an older plan lacks a section this skill names, add it with the heading from `/ticket-plan`'s `plan-template.md`.

## 5. Finish
- Run the full verification from `AGENTS.md` and the *Automated* part of the plan's **Verification & Test Plan** section: build, typecheck, lint, all tests, and the IaC diff if infra changed. Report the exact commands and results. Anything not run is "not run".
- Tick the acceptance criteria in the plan's **Ticket Summary & Acceptance Criteria** section that a passing test now proves.
- Show a table mapping each acceptance criterion to the test(s) that prove it, plus any deviations from the plan.
- Next: `/self-review AB<id>`, then `/ui-review` (frontend) or `/api-call` (API), then `/create-pr AB<id>`.
