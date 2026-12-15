---
name: debug-datadog
description: Investigate a production error, latency spike, or alert using Datadog MCP (logs, APM traces, monitors) and trace it directly to .NET, AWS, or React/AG Grid code.
disable-model-invocation: true
argument-hint: "<SERVICE_OR_ERROR_OR_ADO_ID>"
---

# Production & Datadog Root-Cause Investigation

## 1. Pull Live Evidence (Datadog MCP + ADO MCP)
- If an ADO bug ID is provided, fetch its description, repro steps, and timestamps via `ado` MCP.
- Query Datadog MCP (using enabled logs/traces/monitors toolsets):
  - Recent error logs matching the service, env, endpoint, or exception message.
  - Representative slow or failed APM traces (capture span breakdown: .NET handler → EF Core/SQL → AWS SDK/DynamoDB/SQS/HTTP).
  - Triggered or related Datadog monitor alerts and recent deployment markers (`version` tag).

## 2. Correlate Directly to Codebase (Read-Only)
- Map the exact exception class, stack frame, SQL query, AWS resource, or frontend RUM error to files in this repo.
- Check recent commits touching those files (`git log -n 10 --oneline -- <path>`) to spot regressions.

## 3. Produce Root-Cause Brief
Output:
1. **Observed Symptoms & Scope:** Affected service/env, error rate/latency impact, start time, and sample trace/log IDs.
2. **Root Cause Hypothesis (with `file:line` evidence):** Explain the exact failure mechanism clearly.
3. **Recommended Fix & Regression Test:** Minimal, safe fix + test that reproduces the exact bug.
4. **Observability Follow-Up:** Any missing structured log field, span error tag, or monitor improvement (respecting Datadog low-cardinality metric rules).

Ask the user whether to turn this brief into a full ticket plan (via `/ticket-plan`, saved to `.grok/plans/AB<id>.md`) and implement the fix.
