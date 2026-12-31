# DormDeal Shared Agent Workflows

这里是 Cursor、Codex 与其他代码 Agent 共用的开发流程层。

## 为什么放这里

- `AGENTS.md`：全局约束、事实源、工作流路由。
- `docs/agent-workflows/`：跨 Agent 共用的任务流程，是 workflow 的单一事实源。
- `.agents/skills/`：Cursor、Codex 与通用 Agent 共用的任务级 Skill 适配层，只引用共享 workflow，不复制整套流程。
- `.cursor/rules/`：仅保留 Cursor 的路径级自动约束。
- 各目录的 `AGENTS.md`：提供局部约束；支持嵌套 AGENTS 的 Agent 可自动获得，也可被其他 Agent 手动读取。

不要把同一套业务流程同时维护在多个 Agent 私有目录里。需要更新流程时优先改这里，再让 `.agents/skills/` 的薄适配层继续引用。

## 路由

| 任务类型 | Workflow |
|---|---|
| 完整功能 / Linear Issue | [`feature-delivery.md`](feature-delivery.md) |
| API / Contract / Schema | [`contract-change.md`](contract-change.md) |
| SQL / Migration / Repository / Transaction | [`db-change.md`](db-change.md) |
| 业务状态机 | [`state-machine.md`](state-machine.md) |
| 完工检查 / Review | [`quality-gate.md`](quality-gate.md) |
| staging / 体验版 / release | [`release-staging.md`](release-staging.md) |

一个任务可以同时命中多个 workflow。例如 Offer.accept 应至少读取：

1. `feature-delivery.md`
2. `contract-change.md`
3. `db-change.md`
4. `state-machine.md`
5. `quality-gate.md`

## 共同原则

1. 先读当前实现和测试，再设计改动。
2. GitHub 当前代码是实现事实源；Linear 是执行状态事实源；冻结 Spec / ADR 是约束，不代表代码一定尚未实现。
3. 优先增量修改，避免重造已有 abstraction。
4. 单一事实源：业务事实只能由 authoritative write path 改变，缓存、TIM、推荐、UI 都不能变成第二事实源。
5. 对状态型业务默认考虑幂等、并发、权限、重试、回滚/补偿与可观测性。
6. 完成条件不是“代码写完”，而是相应质量门禁通过且变更边界可解释。
