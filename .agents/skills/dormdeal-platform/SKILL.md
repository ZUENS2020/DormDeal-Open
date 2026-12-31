---
name: dormdeal-platform
description: Change DormDeal CloudBase functions, BFF/domain runtime, MySQL, contracts, or deployment workflow. Use for backend/platform work.
---

# DormDeal platform adapter

This repository skill only routes to shared project guidance.

Read as needed:

- `../../../cloudfunctions/AGENTS.md`
- `../../../packages/AGENTS.md`
- `../../../cloudbase/mysql/AGENTS.md`
- `../../../docs/runbooks/deploy.md`
- `../../../docs/agent-workflows/feature-delivery.md`
- `../../../docs/agent-workflows/contract-change.md` for API/schema changes
- `../../../docs/agent-workflows/db-change.md` for SQL/transaction changes
- `../../../docs/agent-workflows/state-machine.md` for business state transitions
- `../../../docs/agent-workflows/quality-gate.md` before finishing

Never use `tcb deploy` for a blanket deployment. Business tables remain ADMINONLY and OpenID is not a business key.
