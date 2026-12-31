---
name: dormdeal-quality-gate
description: Review and validate DormDeal changes before completion. Use after implementation, before handoff, merge, staging, or when asked to review code quality.
---

# DormDeal quality gate adapter

Follow:

`../../../docs/agent-workflows/quality-gate.md`

Run the checks required by the touched scope. In addition to green tests, review races, idempotency, duplicate truth sources, silent fallback, secrets, migration needs, hardcoded campus config, and regression risk.

Do not weaken tests, excludes, or security constraints merely to get green.
