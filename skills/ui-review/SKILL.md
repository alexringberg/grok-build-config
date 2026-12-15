---
name: ui-review
description: Audit a specific UI change in your real Chrome browser (preserving corporate SSO) for usability, visual clarity, AG Grid layout, and console/network errors using an isolated subagent.
disable-model-invocation: true
argument-hint: "<TARGET_URL_OR_COMPONENT_NAME>"
---

# Scoped Chrome UI Usability & Clarity Review

1. **Do NOT run heavy browser inspection tools directly inside this main coding chat.**
2. Spawn the isolated `ui-reviewer` subagent with:
   - The target URL/tab or component name provided by the user (and the list of modified frontend files from `git diff --name-only`).
   - Strict instructions to stay scoped to **that single tab/view only**.
3. The `ui-reviewer` subagent will (via `chrome-devtools` MCP attached to your running Chrome browser):
   - Select **only** the matching already-open Chrome tab (never re-authenticate or navigate away from corporate SSO).
   - Check console for errors/React warnings and network tab for failed REST (4xx/5xx) or GraphQL (`errors`) calls.
   - Capture 1–2 focused screenshots (current desktop width + narrow/interaction state if relevant) and inspect them visually for:
     - **Clarity & Hierarchy:** Is the primary action obvious? Any visual clutter, awkward alignment, or confusing copy?
     - **AG Grid Polish:** Clipped headers, horizontal overflow, right-aligned numbers, readable density, clean empty/loading states, preserved selection/focus.
     - **Usability & A11y:** Keyboard reachability, clear disabled/loading button states, readable contrast.
4. Present the concise findings grouped as **🔴 Usability / Broken**, **🟡 Visual Clarity Polish**, and **🟢 Runtime Checks (Console/Network)**, and offer to apply the exact React/CSS/AG Grid fixes.
