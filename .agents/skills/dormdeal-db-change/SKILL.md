---
name: dormdeal-db-change
description: Change DormDeal MySQL schema, migrations, repositories, transactions, indexes, or database concurrency behavior. Use for any persistent data or transaction change.
---

# DormDeal database change adapter

Follow:

`../../../docs/agent-workflows/db-change.md`

Also read:

- `../../../cloudbase/mysql/AGENTS.md`
- `../../../packages/AGENTS.md` when domain/repository contracts change
- `../../../docs/agent-workflows/state-machine.md` when the change mutates business state

Use forward-only migrations, preserve ADMINONLY business tables, and verify concurrent correctness with real MySQL where races matter. Memory Store tests do not prove database concurrency safety.
