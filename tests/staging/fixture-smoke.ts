/** Temporary IAM-invoked staging probe. Deploy only with client invoke denied; remove after use. */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { newId } from "@dormdeal/shared";
import {
  createOfferCommand,
  respondOfferCommand,
  executeDealCommand,
  type LifecycleDeal,
} from "@dormdeal/domain";
import { createMysqlOfferStore } from "../../cloudfunctions/runtime/offers.js";
import { createMysqlDealLifecycleStore } from "../../cloudfunctions/runtime/deal-lifecycle.js";
import { resolveDealCase } from "../../cloudfunctions/runtime/deal-cases.js";
import { execSql } from "../../cloudfunctions/runtime/mysql.js";
import { sqlRows } from "../../cloudfunctions/runtime/sql-result.js";
import {
  createSubscriptionService,
  enqueueSubscription,
  processSubscriptions,
} from "../../cloudfunctions/runtime/subscriptions.js";
import { createMarketplaceFixture, type MarketplaceFixture } from "../mysql/support/fixtures.js";

export async function main() {
  assert.equal(process.env.CLOUDBASE_ENV_ID, "dormdeal-example-env");
  const fixtures: MarketplaceFixture[] = [];
  const checks: string[] = [];
  let sequence = 0;
  const store = createMysqlDealLifecycleStore();
  async function reserve() {
    const f = {
      schoolId: newId("sch_"),
      campusId: newId("cmp_"),
      categoryId: newId("cat_"),
      sellerId: newId("usr_"),
      buyerId: newId("usr_"),
      listingId: newId("lst_"),
    };
    fixtures.push(f);
    await createMarketplaceFixture(execSql, f);
    const offers = createMysqlOfferStore();
    const now = Date.now();
    const offer = await createOfferCommand({
      store: offers,
      actorId: f.buyerId,
      listingId: f.listingId,
      amount: "25.50",
      now,
    });
    assert(offer.ok, "offer.create failed:" + JSON.stringify(offer));
    const accepted = await respondOfferCommand({
      store: offers,
      actorId: f.sellerId,
      request: {
        offerId: offer.data.offerId,
        decision: "accept",
        expectedVersion: 1,
        expectedListingVersion: 1,
      },
      now,
    });
    assert(accepted.ok && accepted.data.dealId, "offer.accept failed");
    const deal = await store.get(accepted.data.dealId);
    assert(deal, "deal persisted");
    assert.equal(Number(deal.agreedPrice), 25.5);
    return { f, deal };
  }
  async function current(id: string) {
    const d = await store.get(id);
    assert(d);
    return d;
  }
  async function command(
    d: LifecycleDeal,
    actorId: string,
    command: "schedule" | "complete" | "cancel" | "dispute",
    key = `smoke-${++sequence}`,
  ) {
    return executeDealCommand({
      store,
      deal: d,
      actorId,
      commandId: key,
      eventId: newId("dev_"),
      now: Date.now(),
      request: {
        command,
        expectedVersion: d.version,
        meetingTime: new Date(Date.now() + 3600000).toISOString(),
        meetingPlace: "云端隔离验收地点",
        reason: "自动验收使用独立合成数据确认状态",
      },
    });
  }
  let result: Record<string, unknown> = { ok: false, checks };
  try {
    const a = await reserve();
    checks.push("offer create/accept persists agreed price");
    assert((await command(a.deal, a.f.buyerId, "schedule")).ok);
    const scheduled = await current(a.deal.dealId);
    assert.equal(scheduled.status, "meeting");
    assert((await command(scheduled, a.f.buyerId, "complete", "buyer-complete")).ok);
    const first = await current(a.deal.dealId);
    assert((await command(first, a.f.buyerId, "complete", "buyer-complete")).ok);
    assert.equal((await current(a.deal.dealId)).version, first.version);
    assert((await command(first, a.f.sellerId, "complete")).ok);
    assert.equal((await current(a.deal.dealId)).status, "completed");
    assert.equal(
      sqlRows(await execSql("SELECT status FROM listings WHERE id = ?", [a.f.listingId]))[0]
        ?.status,
      "sold",
    );
    checks.push("meeting + both confirmations + replay + atomic sold");
    const b = await reserve();
    const race = await Promise.allSettled([
      command(b.deal, b.f.buyerId, "cancel"),
      command(b.deal, b.f.sellerId, "dispute"),
    ]);
    assert.equal(race.filter((r) => r.status === "fulfilled" && r.value.ok).length, 1);
    const final = await current(b.deal.dealId);
    if (final.status === "disputed") {
      assert.equal(
        (
          await resolveDealCase(final.dealId, "cancel", final.version, {
            actorId: "release-test-admin",
            role: "school_admin",
            schoolId: "different-school",
            requestId: "scope",
            reason: "自动验收验证管理员跨校拒绝权限",
          })
        ).ok,
        false,
      );
      assert(
        (
          await resolveDealCase(final.dealId, "cancel", final.version, {
            actorId: "release-test-admin",
            role: "school_admin",
            schoolId: b.f.schoolId,
            requestId: "resolve",
            reason: "自动验收验证同校管理员释放资源",
          })
        ).ok,
      );
    }
    assert.equal(
      sqlRows(await execSql("SELECT status FROM listings WHERE id = ?", [b.f.listingId]))[0]
        ?.status,
      "active",
    );
    checks.push("concurrent commands have one winner and consistent reservation");
    const config = {
      key: randomBytes(32),
      state: "trial" as const,
      templates: [
        {
          kind: "message" as const,
          templateId: "synthetic-test-template",
          fields: { thing1: "title" as const },
        },
      ],
    };
    const subscriptions = createSubscriptionService(execSql, config);
    assert(
      (
        await subscriptions.update(a.f.buyerId, "synthetic-not-a-wechat-account", {
          kind: "message",
          templateId: "synthetic-test-template",
          status: "accept",
        })
      ).ok,
    );
    assert.equal((await subscriptions.view(a.f.sellerId)).items[0]?.status, "unknown");
    const request = {
      eventId: newId("ev_"),
      recipientId: a.f.buyerId,
      kind: "message" as const,
      title: "Private test title",
      body: "private content must not enter subscription queue",
      target: { type: "none" as const, id: null },
    };
    await enqueueSubscription(request, execSql, config);
    await enqueueSubscription(request, execSql, config);
    const queued = sqlRows(
      await execSql("SELECT payload FROM wechat_subscription_deliveries WHERE profile_id = ?", [
        a.f.buyerId,
      ]),
    );
    assert.equal(queued.length, 1);
    assert(!JSON.stringify(queued).includes(request.body));
    let sends = 0;
    const sender = async () => {
      sends++;
      return { errCode: 0 };
    };
    await Promise.all([
      processSubscriptions(execSql, config, sender),
      processSubscriptions(execSql, config, sender),
    ]);
    assert.equal(sends, 1);
    checks.push("encrypted consent, ownership, queue dedupe, concurrent delivery with fake sender");
    result = {
      ok: true,
      checks,
      limitations: [
        "Synthetic isolated profiles; not real dual-account WeChat acceptance",
        "Subscription provider replaced by test sender; no real external message sent",
      ],
    };
  } catch (error) {
    result = { ok: false, checks, error: error instanceof Error ? error.message : String(error) };
  } finally {
    console.log(JSON.stringify({ phase: "fixture_checks", result, fixtures }));
    for (const f of fixtures.reverse()) {
      // Only the exact IDs created above are eligible for cleanup. Never scan/delete user data.
      await execSql("DELETE FROM wechat_subscription_deliveries WHERE profile_id IN (?,?)", [
        f.buyerId,
        f.sellerId,
      ]);
      await execSql("DELETE FROM wechat_subscriptions WHERE profile_id IN (?,?)", [
        f.buyerId,
        f.sellerId,
      ]);
      await execSql(
        "UPDATE outbox_events SET status = 'done' WHERE aggregate_id IN (?, ?, ?, ?) OR aggregate_id IN (SELECT id FROM deals WHERE listing_id = ?) OR aggregate_id IN (SELECT id FROM offers WHERE listing_id = ?)",
        [f.buyerId, f.sellerId, f.listingId, f.schoolId, f.listingId, f.listingId],
      );
      await execSql(
        "DELETE FROM notification_deliveries WHERE notification_id IN (SELECT id FROM notifications WHERE profile_id IN (?,?))",
        [f.buyerId, f.sellerId],
      );
      await execSql("DELETE FROM notifications WHERE profile_id IN (?,?)", [f.buyerId, f.sellerId]);
      await execSql(
        "DELETE FROM outbox_consumer_receipts WHERE event_id IN (SELECT id FROM outbox_events WHERE aggregate_id IN (?,?,?) OR aggregate_id IN (SELECT id FROM deals WHERE listing_id = ?) OR aggregate_id IN (SELECT id FROM offers WHERE listing_id = ?))",
        [f.buyerId, f.sellerId, f.listingId, f.listingId, f.listingId],
      );
      await execSql(
        "DELETE FROM audit_logs WHERE target_id IN (SELECT id FROM deals WHERE listing_id = ?)",
        [f.listingId],
      );
      await execSql(
        "DELETE FROM outbox_events WHERE aggregate_id IN (?,?,?) OR aggregate_id IN (SELECT id FROM deals WHERE listing_id = ?) OR aggregate_id IN (SELECT id FROM offers WHERE listing_id = ?)",
        [f.buyerId, f.sellerId, f.listingId, f.listingId, f.listingId],
      );
      await execSql(
        "DELETE FROM deal_events WHERE deal_id IN (SELECT id FROM deals WHERE listing_id = ?)",
        [f.listingId],
      );
      await execSql("DELETE FROM deals WHERE listing_id = ?", [f.listingId]);
      await execSql("DELETE FROM offers WHERE listing_id = ?", [f.listingId]);
      await execSql("DELETE FROM listings WHERE id = ?", [f.listingId]);
      for (const table of ["interactions", "recommendation_profiles", "recommendation_preferences"])
        await execSql(`DELETE FROM ${table} WHERE profile_id IN (?,?)`, [f.buyerId, f.sellerId]);
      await execSql("DELETE FROM profiles WHERE id IN (?,?)", [f.buyerId, f.sellerId]);
      await execSql("DELETE FROM categories WHERE id = ?", [f.categoryId]);
      await execSql("DELETE FROM campuses WHERE id = ?", [f.campusId]);
      await execSql("DELETE FROM schools WHERE id = ?", [f.schoolId]);
    }
  }
  return result;
}
