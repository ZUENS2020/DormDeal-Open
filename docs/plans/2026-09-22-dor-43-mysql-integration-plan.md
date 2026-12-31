# DOR-43 Real MySQL Integration Test Implementation Plan

> **Execution rule:** implement this plan task-by-task with test-driven development.
> Each behavior starts with a failing real-MySQL test, then the minimum harness or
> adapter change required to make it pass.

**Goal:** Add a deterministic real-MySQL integration and concurrency suite that runs
locally and in GitHub Actions without touching staging data.

**Architecture:** A pinned MySQL 8.4 service is started by Docker Compose locally and
by a GitHub Actions service container in CI. Vitest global setup creates a uniquely
named database, applies all migrations in lexical order, exports the database name to
the workers, and drops it at teardown. A test-only `mysql2` adapter exposes the same
SQL result boundary used by production repositories plus explicit connection and
transaction primitives for deterministic race tests.

**Tech stack:** Node.js 22, pnpm 9, Vitest 3, mysql2, Docker Compose, MySQL 8.4,
GitHub Actions.

---

## Task 1: Add the isolated MySQL test command and service definition

**Files:**

- Modify: `package.json`
- Modify: `pnpm-lock.yaml`
- Create: `vitest.mysql.config.ts`
- Create: `tests/mysql/docker-compose.yml`
- Create: `tests/mysql/smoke.test.ts`

**Steps:**

1. Add a smoke test that imports the future helper and asserts `SELECT VERSION()`
   returns a MySQL 8.x value. Run `pnpm test:mysql`; confirm it fails because the
   command/helper does not exist.
2. Add `mysql2` as a dev dependency and add `test:mysql`, `mysql:up`, and `mysql:down`
   scripts. Keep `pnpm test` unchanged.
3. Add a dedicated Vitest config whose include pattern is only `tests/mysql/**/*.test.ts`
   and whose timeout supports database startup/concurrency.
4. Add a Compose file pinned to `mysql:8.4`, with a test-only password/database,
   loopback port mapping, utf8mb4, UTC, and a health check.
5. Run the smoke command with Docker stopped and verify the failure message is
   actionable; start Docker/MySQL and verify the test reaches the server.
6. Commit: `test: bootstrap real MySQL integration suite`.

## Task 2: Build safe database lifecycle and migration runner

**Files:**

- Create: `tests/mysql/support/config.ts`
- Create: `tests/mysql/support/database.ts`
- Create: `tests/mysql/support/global-setup.ts`
- Create: `tests/mysql/migrations.test.ts`
- Modify: `vitest.mysql.config.ts`

**Steps:**

1. Write failing tests for rejecting non-loopback hosts, generating a unique safe
   database name, and reporting the migration filename on SQL failure.
2. Implement environment parsing with loopback-only defaults and an explicit
   `DORMDEAL_MYSQL_ALLOW_REMOTE_TEST_HOST=1` escape hatch for controlled CI only.
3. Implement global setup: connect to the server database, create the temporary
   database, read every `cloudbase/mysql/*.sql` file in lexical order, and apply it.
4. Store the database name in Vitest's provided project data/environment, and drop
   the database in teardown even after a failed test.
5. Add a migration acceptance test that reads `information_schema` and asserts key
   tables, UNIQUE keys, FKs, CHECKs, and queue indexes exist.
6. Deliberately run the runner against a copied invalid migration in a unit-scoped
   fixture and verify the error contains the exact filename.
7. Commit: `test: apply migrations to isolated MySQL databases`.

## Task 3: Add the reusable SQL executor, fixture builder, and race barrier

**Files:**

- Create: `tests/mysql/support/client.ts`
- Create: `tests/mysql/support/fixtures.ts`
- Create: `tests/mysql/support/race.ts`
- Create: `tests/mysql/runtime-mapping.test.ts`

**Steps:**

1. Write failing mapping tests for `DECIMAL(12,2)`, JSON objects, `DATETIME(3)`,
   selected rows, and `affectedRows`.
2. Implement a pooled `mysql2/promise` client and `SqlExecutor` adapter. Preserve
   DECIMAL as strings, use UTC, and normalize result packets without changing the
   production CloudBase transport.
3. Implement `withConnection` and `withTransaction` helpers with guaranteed release
   and rollback on error.
4. Add fixture builders for profiles, schools/campuses/categories, listings,
   IM contexts, deals, favorites/interactions, and outbox rows. Use unique IDs and
   insert only the minimum FK graph.
5. Implement a promise barrier that releases N operations together; do not use fixed
   sleeps as race synchronization.
6. Re-run mapping tests and existing `cloudfunctions/runtime/mysql.test.ts`.
7. Commit: `test: add reusable MySQL adapter and fixtures`.

## Task 4: Prove Deal concurrency and atomicity

**Files:**

- Create: `tests/mysql/deal-concurrency.test.ts`
- Modify if required: `cloudfunctions/runtime/im-deal.ts`

**Steps:**

1. Write a failing test that launches two CAS updates from the same Deal version and
   asserts exactly one update reports success and the stored version advances once.
2. Write a failing double-confirmation test that races two deal attachments and
   asserts one durable deal/context association and no duplicate event/outbox fact.
3. Write a cancellation/unlock test proving a stale request cannot clear a reservation
   owned by a newer version/association.
4. If the repository hides `affectedRows`, make the smallest adapter/repository change
   needed to decide from the atomic UPDATE result rather than SELECT-after-UPDATE.
5. Repeat each race in a bounded loop to prove stability.
6. Commit: `test: cover Deal MySQL concurrency and CAS`.

## Task 5: Prove IM client-message idempotency

**Files:**

- Create: `tests/mysql/im-idempotency.test.ts`
- Modify if required: `cloudfunctions/runtime/im-deal.ts`

**Steps:**

1. Write a failing test that concurrently sends the same `(sender_id,
   client_message_id)` with different generated message IDs.
2. Assert the unique constraint stores one row and repository behavior resolves both
   callers to the same durable message rather than leaking an unhandled duplicate-key
   error.
3. Assert a different sender can reuse the same client message ID.
4. Assert the persisted message body/media JSON-compatible fields map correctly.
5. Commit: `test: cover IM message idempotency on MySQL`.

## Task 6: Prove Favorite and interaction database consistency

**Files:**

- Create: `tests/mysql/favorite-concurrency.test.ts`

**Steps:**

1. Write a concurrent `INSERT IGNORE` test for one `(profile_id, listing_id)` and
   assert one row plus an aggregate affected-row count of one.
2. Write a concurrent delete test and assert at most one delete reports a change.
3. Insert interaction metadata as JSON and assert it round-trips with the correct
   profile/target indexes present.
4. Keep DOR-44's repository return-value correction out of this branch; document in
   the test why DOR-44 should reuse these affected-row assertions.
5. Commit: `test: cover Favorite MySQL concurrency primitives`.

## Task 7: Prove Outbox claim, retry, and dead-letter behavior

**Files:**

- Create: `tests/mysql/outbox-concurrency.test.ts`
- Modify if required: `packages/domain/src/outbox-sql.ts`

**Steps:**

1. Write a failing test with multiple pooled connections claiming from the same queue;
   assert no event is returned to two workers.
2. Verify ordering by `available_at, id`, attempt increment, lock owner, and lock expiry.
3. Verify expired attempts below the limit become `retry_wait` with a future
   `available_at` and cleared lock fields.
4. Verify an expired attempt at the limit becomes `dead_letter` and is excluded from
   subsequent claims.
5. Repeat the claim race to catch non-atomic SQL.
6. Commit: `test: cover Outbox MySQL claim and retry races`.

## Task 8: Add CI and contributor documentation

**Files:**

- Modify: `.github/workflows/ci.yml`
- Create: `docs/runbooks/mysql-integration-tests.md`
- Modify: `README.md` or `docs/ai/README.md` only if a discoverability link is needed

**Steps:**

1. Add a `mysql-integration` job with `mysql:8.4`, health checks, Node 22, pnpm cache,
   frozen install, and `pnpm test:mysql`.
2. Confirm the job uses only test credentials and fails if migration setup fails.
3. Document Docker Desktop prerequisite, start/test/stop commands, environment
   variables, cleanup, fixture conventions, race barriers, and how to add a regression.
4. Document that staging and production endpoints are prohibited.
5. Run Prettier/check formatting on all added YAML/Markdown/TypeScript.
6. Commit: `ci: run real MySQL regression suite`.

## Task 9: Full verification and handoff

**Files:**

- Review all DOR-43 changes.

**Steps:**

1. With Docker running, execute `pnpm test:mysql` at least three consecutive times.
2. Execute `pnpm check:deps`, `pnpm typecheck`, `pnpm lint`, `pnpm test`,
   `pnpm build:functions`, and `pnpm secret-scan`.
3. Inspect the diff for accidental production credentials, staging hosts, migration
   edits, generated function bundles, and unrelated changes.
4. Push `codex/dor-43-mysql-integration`, open a draft PR without merging, and attach
   exact test evidence to Linear DOR-43.
5. Keep DOR-43 open until GitHub Actions, including `mysql-integration`, is green.

## Completion Boundary

DOR-43 is complete when a clean checkout can start isolated MySQL, apply all current
migrations, run stable Deal/IM/Favorite/Outbox real-database races, clean up its test
database, and reproduce the same result in CI. DOR-34 and DOR-44 remain separate
implementation issues that consume this harness.
