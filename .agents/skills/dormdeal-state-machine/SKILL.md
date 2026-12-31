---
name: dormdeal-state-machine
description: Design or change DormDeal Listing, Wanted, Offer, Deal, moderation, or appeal state transitions. Use when commands mutate lifecycle state or concurrent actors can race.
---

# DormDeal state machine adapter

Follow:

`../../../docs/agent-workflows/state-machine.md`

For persistent transitions also follow `../../../docs/agent-workflows/db-change.md`.

Before implementation, identify actor, current state, preconditions, next state, side effects, domain events, idempotency behavior, and concurrent conflict behavior. Business state changes must have one authoritative write path.
