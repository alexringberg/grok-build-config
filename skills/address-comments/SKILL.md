---
name: address-comments
description: Work through unresolved review feedback (human reviewers and Bugbot) on your own GitHub PR. Triage every thread, fix the approved ones, verify, and draft replies, posting, pushing, or resolving nothing without approval.
disable-model-invocation: true
argument-hint: "[PR_NUMBER_OR_URL]"
---

# Address PR Review Comments

For **your own** PR. To review a teammate's PR, use `/review-pr` instead.

## 1. Preflight
- PR: from the argument, else `gh pr view --json number,url,headRefName,author,baseRefName` for the current branch.
- Stop and tell the user if:
  - the PR author is not you (`gh api user -q .login`)
  - the PR's head branch is not checked out (offer `gh pr checkout <PR>`, but only run it after a yes)
  - `git status --short` shows uncommitted changes
- `git pull --ff-only` so you build on what reviewers saw.
- Pull the `AB#<id>` from the PR body and fetch the ADO acceptance criteria via `ado` MCP. You need them to judge what is in scope.

## 2. Fetch Unresolved Feedback (One Call)
```bash
gh api graphql -F owner='{owner}' -F repo='{repo}' -F pr=<PR> -f query='
query($owner:String!,$repo:String!,$pr:Int!){repository(owner:$owner,name:$repo){pullRequest(number:$pr){
  reviewThreads(first:100){nodes{id isResolved isOutdated path line originalLine
    comments(first:20){nodes{databaseId author{login} body url}}}}
  reviews(last:30){nodes{author{login} state body}}
  comments(last:50){nodes{author{login} body url}}}}}'
```
- Keep threads with `isResolved: false`. List `isOutdated` threads separately: the code moved, but the point may still apply.
- Also read review summary bodies and top-level PR comments that ask for changes. Ignore approvals, CI bots, and your own comments.
- Note failing checks from `gh pr checks <PR>`, but keep fixing CI out of scope unless a comment is about it.

## 3. Triage, Then Get One Approval
Present a table, one row per thread: `#`, reviewer (mark bots), `path:line`, the ask in one line, and a **category** with your recommended action:
- **Fix:** a real defect or a reasonable request within the ticket. Say what you'd change.
- **Already done / outdated:** point at the commit or line that addresses it.
- **Answer only:** a question; draft the answer, no code change.
- **Push back:** you think the current code is right. Give the evidence (ticket AC, rule in `.cursor/rules/`, `GLOSSARY.md`, a test).
- **Out of scope:** valid, but outside `AB#<id>`. Propose an ADO follow-up instead of growing the PR (Scope Discipline).

Group duplicates (the same issue raised in several threads). Ask the user to approve or change the categories in one reply, since this is a checklist, not a design interview.

## 4. Apply the Approved Fixes
- One thread at a time, smallest change that satisfies it, following `.cursor/rules/` and `GLOSSARY.md` names. Note which thread each change answers.
- If a fix turns out bigger or riskier than triaged, stop and re-ask instead of expanding it.
- Then run the repo's verification commands from `AGENTS.md` (build, typecheck, lint, the affected tests) and report the exact results.
- Propose commit(s) in the form `Address review: <what>`, with new commits only: no amend, rebase, or force-push, so reviewers can see the incremental diff. Commit and push only after the user approves.

## 5. Draft Replies (Post Only After Approval)
Draft one reply per thread, short and specific:
- Fixed → `Done in <short-sha>: <what changed>.`
- Answer → the answer, with a `file:line` or link.
- Push back → the reason and the evidence, plus an offer ("happy to change it if you still prefer X").
- Out of scope → `Tracked in AB#<new-id>` once the task exists.

Show every draft, then post the approved ones as thread replies:
```bash
gh api -X POST repos/{owner}/{repo}/pulls/<PR>/comments/<databaseId>/replies -f body='<reply>'
```
Resolve threads only if the user confirms their team lets authors resolve (`resolveReviewThread` GraphQL mutation with the thread `id`). Otherwise leave resolving to the reviewer.

## 6. Close the Loop
- Offer to re-request review from the reviewers whose threads you addressed (`gh pr edit <PR> --add-reviewer <login>`).
- If an approved out-of-scope item should become a task, draft the ADO task (title, body, link to the thread) and create it via `ado` MCP only after approval.
- If the same kind of feedback keeps coming back, or a rule, hook, or `GLOSSARY.md` entry would have prevented it, offer to append a one-line note (with the PR link) to `.grok/retros/inbox.md` for `/sprint-retro`.
