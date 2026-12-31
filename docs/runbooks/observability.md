# 可观测性与告警 Runbook

本 Runbook 对应 Linear DOR-11，适用于 staging 和 production。告警只消费结构化 CloudBase 函数日志，不记录 OpenID、请求正文、AI Prompt、密钥或环境变量。

## 指标事件

服务端通过 `@dormdeal/shared` 的 `emitMetric` 输出 JSON 指标事件。可用指标名位于 `packages/shared/src/metrics.ts`：

- `fn_error_total`：函数错误计数
- `fn_latency_ms`：函数执行延迟
- `outbox_depth`：Outbox 在途任务数（`pending` / `retry_wait` / `processing`，不含死信）
- `outbox_oldest_age_seconds`：最老在途任务年龄（不含死信）
- `outbox_dead_letter_total`：死信条数（cron 用独立 SQL 查询，不从 depth 结果里推断）
- `ai_token_total`：AI Token 用量
- `security_event_total`：安全事件计数（`severity` 可为 `low`、`medium`、`high` 或 `critical`）
- `feed_degraded_total`：`feed.recommend` / 搜索返回降级视图的计数，`reason` 为 domain 降级码（`personalization_disabled` / `cold_start` / `embedding_unavailable` / `embedding_index_warming` / `profile_stale`），`kind` 区分 `expected`（正常业务降级，不告警）与 `abnormal`（依赖故障或积压）
- `embedding_failure_total`：embedding upsert / backfill 失败计数，`action` 为 `upsert` / `backfill`，`reason` 为有界错误 token（如 `tokenhub_embed_http_429`）
- `profile_rebuild_failure_total`：推荐 profile rebuild 失败计数（worker / cron 各打各的 `service`）
- `im_push_failure_total`：TIM 实时推送失败计数；`reason=im_disabled` 且 `kind=expected` 表示未配置 IM 密钥的合法跳过，`push_failed` / `account_import` 为异常
- `worker_task_failure_total`：worker 单条 outbox 子任务失败（catch 后继续跑下一条），`eventType` + `reason` 定位

指标事件至少包含 `metric`、`value`，并可包含 `service`、`action`、`errorCode`、`eventType`、`status`、`reason`、`kind`、`environment`。label 一律是有界枚举或错误 token，不携带 profileId / listingId / OpenID。

生产与 staging 使用独立的 CloudBase 环境；告警查询应在对应环境的日志范围内执行。`environment` 标签可按需要补充，不作为跨环境混查的依据。

## 告警规则

在 CloudBase 日志/监控控制台创建以下规则，并分别绑定 staging 与 production 环境：

| 告警 | 条件 | 处理 |
|---|---|---|
| 函数错误率 | 检索 `msg="metric" AND metric="fn_error_total"`；只计 `INTERNAL` / 未捕获异常。5 分钟内请求数不少于 10 且错误率超过 5%。不要用「任意 metric 日志 > 0」——骨架期几乎打不出这条 | 检查对应函数日志、最近部署和依赖服务 |
| Outbox 死信 | 检索 `msg="metric" AND metric="outbox_dead_letter_total"` **且 `value > 0`**；或 `outbox_oldest_age_seconds` 超过 300 秒。depth 为 0 而 dead-letter > 0 是合法状态 | 检查 worker、cron、数据库连接；确认是否需要重放 |
| AI 费用 | 使用费用中心预算告警（staging：`DormDeal-staging-AI费用预算`）；月度预算达到 50%/80%/100% | 先关闭高成本任务，再核对模型和调用量 |
| 安全事件 | 检索 `msg="metric" AND metric="security_event_total" AND severity in ("high","critical")`；任意高危事件，或 10 分钟内中危事件达到 5 次。**不要**对任意 `security_event_total` 告警：未授权访问是 medium，骨架期会经常出现 | 立即保留审计日志并暂停相关高风险入口 |
| 推荐异常降级 | 检索 `metric="feed_degraded_total" AND kind="abnormal"`（即 `embedding_unavailable` / `profile_stale`）；15 分钟内持续出现且占 `feed.recommend` 请求 > 20%。**不要**对 `kind="expected"`（`cold_start` / `personalization_disabled` / 部署后短时 `embedding_index_warming`）告警 | 按「持续降级排查」检查 TokenHub 与向量索引 |
| Embedding 失败 | 检索 `metric="embedding_failure_total"`；15 分钟内 `value` 合计 ≥ 10，或 cron 单 tick 全部 backfill 失败 | 检查 `TOKENHUB_API_KEY`、模型配置与 `ai.embeddingEnabled`；看 `reason` 分布（http 4xx/5xx vs shape/dimension） |
| TIM 推送失败 | 检索 `metric="im_push_failure_total" AND kind="abnormal"`；10 分钟内 `reason="push_failed"` 或 `account_import` ≥ 5。`im_disabled`（expected）不告警 | 检查 `IM_SDK_APP_ID` / `IM_SECRET_KEY`、TIM 配额与 worker outbox 重试；确认消息仍可经 BFF 拉取 |
| Worker 子任务失败 | 检索 `metric="worker_task_failure_total"`；同 `eventType` 10 分钟内 ≥ 5 | 对照 outbox depth / dead-letter；看 `reason`，确认是否 Provider 故障或数据问题 |

staging 日志主题：`dormdeal-cloudbase-staging`（上海 CLS）。生产用独立主题，不要和 staging 混查。

## 持续降级排查（推荐 / IM / AI「看似可用」）

用户界面仍可用不代表后台健康。按指标分层排查：

1. **feed 降级率**：CLS 按 `metric="feed_degraded_total"` 聚合 `reason` 分布。`kind="expected"` 占大头说明是新用户冷启动或个性化关闭，属正常；`abnormal` 持续出现进入下一步。
2. **embedding 链路**：看 `embedding_failure_total` 的 `reason`。`tokenhub_embed_http_*` → 检查 TokenHub Key、配额、模型名；`tokenhub_embed_shape` / dimension → 检查 `ai.embeddingModel` 维度配置与索引维度是否一致；cron backfill 失败但 worker 正常 → 检查 cron 是否被预算/超时打断。
3. **profile 积压**：`profile_rebuild_failure_total` 持续增长或 `feed_degraded_total AND reason="profile_stale"` 上升 → 检查 `recommendation_profiles` 计算时间、`recommendation.profile.dirty` outbox 队列是否堆积、worker/cron 是否在跑。
4. **IM 实时性**：`im_push_failure_total AND kind="abnormal"` 上升 → TIM 控制台看配额与错误码；BFF 拉取路径（`chat.messages.list`）不受影响，属「实时通道降级、消息事实不变」。
5. **恢复确认**：修复后观察对应 metric 归零或回落到 expected 水平，并抽查一次 staging 请求确认个性化生效。

## 演练与证据

1. 使用专用 staging 测试入口制造一条受控函数错误。
2. 使用测试事件使一条 Outbox 记录进入死信状态。
3. 使用 CloudBase 账单测试或模拟指标验证 AI 预算阈值，不调用真实高成本模型。
4. 写入不含敏感数据的高危安全事件测试记录。
5. 对每次演练保存告警名称、触发时间、通知截图、恢复时间和清理结果。

## 主干 CI 验收

PR 合并后，在 GitHub Actions 检查 `main` 分支的完整 CI：install、check:deps、typecheck、lint、test、build:functions、secret-scan 均必须成功。不得删除检查、跳过测试或降低安全扫描约束来换取绿色结果。
