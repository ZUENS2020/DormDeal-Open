---
name: dormdeal-release-staging
description: Deploy or validate DormDeal staging, miniapp experience builds, CloudBase functions, migrations, smoke tests, or release readiness.
---

# DormDeal staging/release adapter

Follow:

`../../../docs/agent-workflows/release-staging.md`

Also read `../../../docs/runbooks/deploy.md` and the nearest `AGENTS.md` for changed components.

Never use blanket `tcb deploy`. Build first, deploy only affected functions, run required migrations and smoke checks, record versions/evidence, and keep rollback/recovery readiness visible.
