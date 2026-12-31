# DOR-34 Offer 状态机与并发接受安全 实现计划

> **Execution rule:** 按 state-machine.md 工作流先定状态表，再按任务推进，每个行为先有失败测试（domain 单测 → 真库 MySQL 集成测试）再有实现。

**Goal:** 补齐 Offer 业务主链：`offer.create / counter / respond(accept|reject) / withdraw / expire`，接受时在无显式事务的 CloudBase SQL 环境下仍保证"一个商品最多一个成功接受"，事件进 outbox 供通知/推荐消费，聊天上下文提供发起与结果投影。

**Architecture:** 复用既有纯 planner（`offer-deal.ts`）+ store 注入模式（同 `ImDealStore`）。生产 `execSql` 走 CloudBase models（无 BEGIN/COMMIT），原子性靠**有序单语句 CAS + affectedRows 判定 + listing 行互斥 + 失败补偿**，与 DOR-44 的 favorite 修复同一模式；真库测试与生产执行完全相同的 SQL 序列，因此并发结论可直接迁移。

---

## 1. 语义决策（本计划定死，写测试前先读这里）

### 1.1 单行谈判模型（single-row negotiation）

一条 Offer 行 = 一次 (listing, buyer) 谈判。**counter 不建新行**：更新当前行的 `amount` 并翻转 `status`：

| status | 含义（amount 是谁出的价） | 是否 live |
|---|---|---|
| `proposed` | 买家的最新出价 | ✅ |
| `countered` | 卖家的最新还价 | ✅ |
| `accepted` / `rejected` / `withdrawn` / `expired` | 终态 | ❌ |

- `parent_offer_id` 本期不用（列保留，未来做多轮链时启用，CHECK 约束不受影响）。
- 依据 status 可推出"当前价的作者"：`proposed` → buyer；`countered` → seller。**recipient = 非当前价作者**（有权 accept/reject/counter），**author = 当前价作者**（有权 withdraw）。
- 既有 planner `planAcceptOffer` 的 "only seller can accept / proposed|countered 可接受" 语义推广为 recipient 语义；该 planner 此前未接线、仅测试引用，属允许的加法修正（补充测试用例）。

### 1.2 命令状态表（state-machine.md 模板）

| 字段 | offer.create | offer.counter | offer.respond(accept) | offer.respond(reject) | offer.withdraw | expire(worker) |
|---|---|---|---|---|---|---|
| Actor | 非 listing 卖家的登录用户（buyer） | 当前 offer 的 recipient | 当前 offer 的 recipient | 当前 offer 的 recipient | 当前 offer 的 author | worker（定时） |
| Current state | listing `active`；该 (listing,buyer) 无 live offer | offer ∈ {proposed, countered} | offer ∈ {proposed, countered}；listing `active` 且 version 匹配 | offer ∈ {proposed, countered} | offer ∈ {proposed, countered} | offer ∈ {proposed, countered} 且 `expires_at < now` |
| Preconditions | version 无（新行）；金额 0.01~99999999 | `expectedVersion` 匹配 | `expectedOfferVersion`+`expectedListingVersion` 匹配 | `expectedVersion` 匹配 | `expectedVersion` 匹配 | 无（批量） |
| Next state | 新行 `proposed`，expires_at = now+48h | 翻转 status（proposed→countered / countered→proposed），刷新 amount/expires_at，version+1 | 本 offer `accepted`；同 listing 其他 live offer → `rejected`；listing → `reserved`；新建 deal `accepted` | `rejected` | `withdrawn` | `expired` |
| Side effects | outbox `offer.created`；IM 上下文投影消息 | outbox `offer.countered`；投影 | deal_events `reserved`；outbox `offer.accepted`+`deal.reserved`(payload profileId/listingId)+每条 sibling `offer.rejected`；投影 | outbox `offer.rejected`；投影 | outbox `offer.withdrawn`；投影 | 每行 outbox `offer.expired` |
| Idempotency | 同 buyer 已有 live offer → CONFLICT（不叠加第二条） | 重复同参数：version 已 +1 → 第二次 CONFLICT(version mismatch)，可预期 | 重复 accept：第二得 INVALID_STATE/CONFLICT（终态保护），**不重复建 deal** | 终态保护 | 终态保护 | `UPDATE ... WHERE status IN live` 天然一次生效，事件只写一次 |
| Concurrent conflict | 两个买家各建各行：都成功（互不干扰）；同买家并发两条 → INSERT...SELECT NOT EXISTS 单语句原子挡下，输方 CONFLICT | CAS version，输方 CONFLICT | **listing CAS 互斥**：`UPDATE listings SET status='reserved' WHERE status='active' AND version=?`，仅一个 affectedRows=1；输方 CONFLICT("listing no longer available") | CAS，输方 CONFLICT | CAS，输方 CONFLICT | 不适用 |
| Event | offer.created | offer.countered | offer.accepted + deal.reserved + N× offer.rejected | offer.rejected | offer.withdrawn | offer.expired |

**不变量（必须被测试证明）：**

1. 一个 listing 同时最多一个 `reserved`（CAS 互斥，dual-confirm 成交路径同抢这把锁，天然互斥）。
2. 一个成功 accept 最多建一条 deal（只有 listing 抢占成功者才走到 INSERT deal）。
3. 一条 offer 一生最多进一次 `accepted`（终态 CAS）。
4. 一个 (listing,buyer) 同时最多一条 live offer（INSERT...SELECT NOT EXISTS）。

### 1.3 接受（accept）的有序写入序列与补偿

CloudBase models 无事务，accept 按下序执行，任一步失败走补偿或安全失败：

```text
0. SELECT offer, listing, siblings(live, 同 listing)          -- 快照（不锁）
1. UPDATE listings ... SET status='reserved', version=version+1
   WHERE id=? AND status='active' AND version=?               -- 互斥锁；affectedRows=0 → CONFLICT，未动任何 offer
2. UPDATE offers SET status='accepted', version=version+1
   WHERE id=? AND status IN ('proposed','countered') AND version=?
   affectedRows=0 → offer 已被并发改变 → 补偿：
   UPDATE listings SET status='active', version=version+1
     WHERE id=? AND status='reserved' AND version=?+1         -- 仅自己持有的锁，补偿安全
   → 返回 INVALID_STATE（附当前 offer 状态）
3. UPDATE offers SET status='rejected', version=version+1
   WHERE listing_id=? AND id IN (siblings) AND status IN ('proposed','countered')  -- 幂等
4. INSERT deal (accepted_offer_id, agreed_price=amount, status 'accepted', version 1)
5. INSERT deal_events (reserved, none→accepted)
6. INSERT outbox × (offer.accepted, deal.reserved, offer.rejected×N)
7. （可选）IM 投影消息：只写业务结果，不承载状态
```

崩溃窗口分析（诚实声明，与现状 im-deal 一致）：1→2 之间崩溃 → listing reserved 但无 deal（孤儿保留），由现有 reserved-without-deal 语义/人工恢复；2→6 之间崩溃 → 主事实已定，事件缺失靠 outbox 重放补偿任务（本期记 TODO，不扩大范围）。**并发单赢家不变量不受这些窗口影响。**

### 1.4 与 dual-confirm（既有双确认成交）的关系

两条路径都以 `listings.status active→reserved` 的同一 CAS 抢占商品：互斥成立。dual-confirm 的 DealLockRecord 不变；offer 路径写入的 deal 带 `accepted_offer_id`。不迁移、不删除 dual-confirm（冻结计划要求 Offer 主链补齐，而非替换）。

---

## 2. 契约变更（contract-change.md 顺序）

- `packages/contracts/src/offers.ts`（新）：`OfferCreateInputSchema{listingId, amount, contextId?, note?}`、`OfferCounterInputSchema{offerId, amount, expectedVersion}`、`OfferRespondInputSchema{offerId, decision:"accept"|"reject", expectedVersion, expectedListingVersion?}`、`OfferWithdrawInputSchema{offerId, expectedVersion}`、`OfferListInputSchema{listingId}`、`OfferView`。金额复用 `DraftMoneyInputSchema` 的正则（required 变体）。
- `actions.ts`：新增 `offer.withdraw`、`offer.list`（读路径：聊天页展示当前报价必需）。`offer.get` 不加，`offer.list` 覆盖。
- `events.ts`：新增 `offer.withdrawn`。
- 错误码复用现有（CONFLICT/INVALID_STATE/FORBIDDEN/RESOURCE_NOT_FOUND），不造新码。

## 3. 任务分解

- **Task 1 契约**：schemas/actions/events + 正反例测试。commit `feat(contracts): offer lifecycle actions, events, and schemas (DOR-34)`
- **Task 2 planner 加法**：`offer-deal.ts` 增 `planCounterOffer/planRespondOffer/planWithdrawOffer`，`planAcceptOffer` 推广 recipient + sibling 拒绝步骤 + outbox payload 字段（加法）；`tx.ts` 对应 SQL。单测含状态表全矩阵。commit `feat(domain): offer command planners with sibling invalidation (DOR-34)`
- **Task 3 domain 编排**：`packages/domain/src/offers.ts`：`OfferStore` 接口 + 内存实现 + 命令编排（加载→planner→store CAS→补偿/事件），`toOfferView`。`miniapp-router-offer.ts` BFF handler + 路由/权限映射 + deps。router 单测。commit `feat(domain): offer state machine orchestration and BFF routes (DOR-34)`
- **Task 4 runtime MySQL**：`cloudfunctions/runtime/offers.ts` `createMysqlOfferStore(execute)`（上述 SQL 原子）+ `expireDueOffers`；`miniapp-api` deps 注入。commit `feat(runtime): mysql offer store with listing-cas accept (DOR-34)`
- **Task 5 真库集成测试**：`tests/mysql/offer-lifecycle.test.ts`：全生命周期、并发 accept 单赢家（双买家 + 同 offer 双 accept）、version 冲突、sibling 拒绝、create 竞态 NOT EXISTS、expire 幂等、补偿路径。commit `test(mysql): offer lifecycle and concurrent accept regressions (DOR-34)`
- **Task 6 worker**：main() 挂 `expireDueOffers` 扫描 + 指标；worker 测试。commit `feat(worker): idempotent offer expiry sweep (DOR-34)`
- **Task 7 WAPP**：chat 页 offer 操作条（按参与方/状态禁用）、offer-panel 数据接线、api client 方法。commit `feat(wapp): chat offer actions and live offer card (DOR-34)`
- **Task 8 收尾**：本计划勾选、Linear 验收对照评论、PR。

## 4. 测试矩阵（state-machine.md 七项）

1. 每个合法 transition（create→counter→…→终态 ×3）✔ 单测+真库
2. 关键非法 transition（终态再动、author 乱抢 recipient 命令、buyer 对自己 offer accept）✔ 单测
3. 重复 command（同参 create 二次 → CONFLICT；accept 二次 → INVALID_STATE 不重复建 deal）✔ 真库
4. stale version → CONFLICT ✔ 单测+真库
5. 并发竞争（双买家 accept 单赢家；同 (listing,buyer) 并发 create 单行）✔ 真库 5×迭代 + race barrier
6. side effect 失败后主事实（offer CAS 失败 → listing 补偿回 active）✔ 真库
7. terminal 不可逆 ✔ 单测+真库

## 5. 实现记录（与计划的偏差与补充）

- **insert_offer 死锁重试**：真库并发 create 测试暴露 `INSERT...SELECT WHERE NOT EXISTS` 在 InnoDB REPEATABLE READ 下的经典间隙锁死锁（两方各持 S 锁争 X 锁）。runtime `createMysqlOfferStore.applyPlan` 捕获 ER_LOCK_DEADLOCK 后**重试同一步**（每条语句 autocommit，死锁语句原子回滚，已应用步骤不重放），≤3 次；重试后的 create 经 NOT EXISTS 守卫自然落败 → CONFLICT。生产 CloudBase 同为单语句执行，语义一致。
- **MySQL 协议细节**：`outbox_events.payload` 为 JSON 列，mysql2 读回已是对象（测试用 `payloadObject` 归一化字符串/对象两种形态）；`listExpiredLive` 用 UTC datetime 字符串比较（池 `timezone:'Z'`）。
- **worker 扫描**：`expireDueOffers` 逐条走独立 plan（单条竞态不中断批次），main() 在 outbox 分发后、embedding 回填前执行，新增指标 `offer_expired_total`，返回摘要带 `expiredOffers`。
- **WAPP**：视图模型抽为纯模块 `services/offer-view.ts`（`paintOfferStrip`，测试 9 项矩阵）；offer 操作条位于 chat 头部商品行之下、dual-confirm 按钮之上；金额输入用 `wx.showModal` editable；`expectedListingVersion` 来自随面板并行拉取的 `listing.get`；listing 非 active 时全部操作禁用。`offer.list` 响应为 `OfferView[]`（新增 `OfferListViewSchema`）。
- dual-confirm 路径按计划不动；chat 页两条成交路径并存（同抢 listing CAS 互斥）。
