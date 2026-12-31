# DOR-43 Real MySQL Integration Test Design

## Goal

Provide a repeatable local and CI test harness that validates DormDeal's migrations,
repositories, database constraints, mappings, and concurrency behavior against real
MySQL. Memory stores remain useful for unit tests, but they are not acceptance
evidence for database races.

## Scope

The first suite covers these database-critical paths:

- Deal: concurrent confirmation, resource reservation, cancellation/unlock, and CAS.
- IM: `(sender_id, client_message_id)` idempotency under concurrent duplicate sends.
- Favorite/interactions: uniqueness and write consistency at the database boundary.
- Outbox: atomic claim, retry scheduling, expired-lock reclaim, and dead-letter behavior.
- Migrations: clean-database ordering and important UNIQUE, FK, CHECK, and index constraints.
- Runtime mapping: DECIMAL, JSON, DATETIME, affected rows, and row-shape normalization.

Offer acceptance is not implemented by this issue. DOR-34 and later state-machine work
must reuse this harness. DOR-44's repository-level favorite fix also remains separate;
DOR-43 proves the underlying constraint and concurrency behavior it will depend on.

## Chosen Architecture

### Database lifecycle

- Pin MySQL 8.4 for local and CI parity.
- Local developers start the service through a repository-owned Docker Compose file.
- GitHub Actions uses a MySQL service container with the same image and health check.
- The test bootstrap connects only to a loopback/CI service address, creates a uniquely
  named temporary database, applies every `cloudbase/mysql/*.sql` file in lexical order,
  and drops the database during teardown.
- A guard rejects non-local hosts by default, preventing accidental staging access.
- Credentials are test-only defaults or CI secrets scoped to the service container;
  they are never production credentials.

### Test adapter

- Add `mysql2` as a development dependency.
- Implement a test-only executor compatible with the runtime `SqlExecutor` shape.
- Return both rows and affected-row metadata in the shapes consumed by
  `sql-result.ts`, so tests exercise the existing normalization boundary.
- Expose explicit pooled-connection and transaction helpers for race tests. Repository
  production code continues to use the CloudBase adapter.

### Test organization

- A separate Vitest integration configuration discovers only real-MySQL tests.
- Shared helpers own server readiness, database creation, migration application,
  fixture insertion, barriers for deterministic concurrency, and teardown.
- Each test run uses one isolated database; files run serially and fixtures use unique IDs so queue-style tests cannot consume another file's rows.
- Concurrency tests synchronize competing operations at a barrier and repeat the race
  enough times to catch non-atomic implementations without relying on sleeps.

### CI integration

- Add a dedicated `mysql-integration` job instead of folding Docker-dependent tests
  into the fast unit-test command.
- The job waits for MySQL health, runs the migration smoke test first, then executes the
  integration suite.
- Migration stderr and the failing filename are printed clearly. Cleanup runs even when
  tests fail.

## Test Matrix

| Area       | Real-MySQL proof                                                                                                                                          |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Migrations | Fresh database accepts all migrations in order; schema contains expected keys and constraints.                                                            |
| Mapping    | DECIMAL remains exact text, JSON round-trips, DATETIME(3) retains millisecond precision, affectedRows is observable.                                      |
| Deal       | Concurrent CAS/state update allows one winner; duplicate confirmation does not create two deals/events; cancellation releases only the owned reservation. |
| IM         | Concurrent inserts with the same sender/client ID persist one durable message and the loser resolves to the existing message.                             |
| Favorite   | Concurrent identical favorite writes produce one favorite row and database-observable affected-row results; interaction fixtures remain consistent.       |
| Outbox     | Competing claimers cannot own the same event; expired locks move to retry/dead-letter according to attempt count.                                         |

## Failure Handling

- A failed migration aborts setup immediately and reports its filename.
- Test bootstrap attempts database removal in `finally` hooks.
- If the MySQL service is unavailable, the integration command fails with an actionable
  message rather than silently skipping tests.
- The normal unit suite does not require Docker and remains unchanged.

## Documentation

Add a runbook describing:

1. starting/stopping the local MySQL service;
2. running the integration suite;
3. adding fixtures and a new database regression case;
4. using barriers and atomic database results in concurrency assertions;
5. the prohibition on staging/production connection strings.

## Out of Scope

- Deploying migrations to staging or production.
- Fixing DOR-44's repository API semantics.
- Implementing DOR-34 Offer acceptance.
- Replacing CloudBase's production SQL transport.
