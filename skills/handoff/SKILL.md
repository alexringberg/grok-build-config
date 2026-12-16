---
name: handoff
description: Before starting a fresh chat, write the current session's state (progress, dead ends, next step) into the ticket's plan file and print a one-line resume prompt, so the next chat continues without re-reading this one.
disable-model-invocation: true
argument-hint: "[ADO_ID] [why: context | 2-strike | break | phase]"
---

# Session Handoff

Use at any New-Chat trigger (context past ~50–60%, two failed fixes in a row, a long break, Build → Review). The next chat reads one file instead of this whole conversation, so write for a reader with zero context. Do not commit, stash, or change code here.

## 1. Find the Plan File
- Ticket ID: from the argument, else the branch name (`AB-1234`, `AB1234`, `1234-...`), else the `.grok/plans/AB<id>.md` this chat has been using.
- File: `.grok/plans/AB<id>.md`. No ticket → `.grok/plans/handoff-<branch-name-with-slashes-as-dashes>.md`.
- Run `git check-ignore -q .grok/plans/`; if it is not ignored, warn the user before writing (re-running `init-repo` fixes it).

## 2. Collect Facts From Git, Not Memory
- `git branch --show-current`, `git log --oneline origin/main..HEAD`, `git status --short`, `git diff --stat` (unstaged) and `git diff --stat origin/main...HEAD`.
- Tests and builds: report only commands **actually run in this chat**, with their last result. Anything not run is "not run", never "passing".

## 3. Write the `## Handoff` Section
Replace any existing `## Handoff` section at the end of the plan file (keep the plan above it intact, including its `**Status:**` line), and tick items in the plan's **Build Slices** section that are truly done. Keep it under ~50 lines; point at `file:line` instead of pasting code.

```markdown
## Handoff (YYYY-MM-DD HH:MM, <model>, reason: <context | 2-strike | break | phase>)
**Branch:** <branch> (<n> commits ahead of origin/main) · **Uncommitted:** <files, or "none">

### Done
- <plan step or AC> — <where: file:line> — verified by `<command>` (<result>)

### In Progress
- <what is half-done, and the exact state it is in>

### Next Step
1. <the single concrete next action, specific enough to start without questions>
2. <then…>

### Dead Ends (Do Not Retry)
- Tried <approach> → <exact error / why it failed>. Ruled out because <evidence>.

### Decisions Made While Building
- <decision that differs from or adds to the plan> — <why> (update the plan above if it changes the approach)

### Gotchas
- <env quirks, slow/flaky tests, commands that hang, required local setup>

### Open Questions
- <anything only the user or PO can answer>
```

- **2-strike handoffs:** put the exact failing command and error text first under *In Progress*, and list every hypothesis already ruled out under *Dead Ends*. Suggest the next chat use the other model family (or `Opus 5.5`) and start from the error, not from this chat's theory.
- Leave out sections that would be empty, except *Next Step*.

## 4. Print the Resume Prompt
End with exactly one copy-paste line for the new chat, plus the suggested model:
> Read `.grok/plans/AB<id>.md` (start with **Handoff**), then run `git status` and `git diff --stat origin/main...HEAD`. Continue with Next Step 1.

If the reason was a 2-strike loop or tool/workflow friction, offer to append a one-line note to `.grok/retros/inbox.md` for `/sprint-retro`.
