# Cloud Functions Agent Instructions

修改 `cloudfunctions/` 时同时遵守根 `AGENTS.md`。

## 必读

- `../docs/runbooks/deploy.md`
- `../docs/agent-workflows/feature-delivery.md`
- API/Schema：`../docs/agent-workflows/contract-change.md`
- 状态业务：`../docs/agent-workflows/state-machine.md`
- 完工检查：`../docs/agent-workflows/quality-gate.md`

## 约束

- 正式函数只有：`miniapp-api`、`admin-api`、`worker`、`cron`、`webhook-ingress`。
- 部署前先在仓库根运行 `pnpm build:functions`。
- 正式函数的 `index.js` 是构建产物，不入库；`probe-*` 的 `index.js` 是源码，要入库。
- 不使用 `tcb deploy` 一键全量；只部署受影响函数。
- `functionRootPath` 指向仓库 `cloudfunctions` 绝对路径。
- 小程序身份来自 `cloud.getWXContext()`，OpenID 只映射为 Profile ID，不进入业务 FK。
- handler 只负责解析/鉴权/编排，业务规则优先放 domain；SQL mapping 放 runtime/repository，不把三层混在一个 handler。
- 改变业务事实必须走 BFF/domain authoritative write path；TIM、通知、索引、缓存、推荐只做投影/派生。
- 异步副作用优先 outbox；worker/cron 必须幂等、重试有界、失败可观测。
- 不返回 event/context/headers/env，不在日志里输出 Secret、OpenID、PII。

## 验收

至少运行根目录 `pnpm ci`；涉及真实事务/并发时还要按 `db-change.md` 跑 MySQL integration。