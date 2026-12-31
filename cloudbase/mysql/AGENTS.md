# MySQL Agent Instructions

修改 `cloudbase/mysql/` 时同时遵守根 `AGENTS.md`。

## 必读

- `../../docs/agent-workflows/db-change.md`
- 涉及业务状态：`../../docs/agent-workflows/state-machine.md`
- 完工检查：`../../docs/agent-workflows/quality-gate.md`

## 约束

- migration **只新增、只向前修**；不要编辑已经应用过的 migration。
- 业务表继续 ADMINONLY；客户端不直连 MySQL。
- schema 变更必须考虑旧数据、默认值、nullable、索引、FK/UNIQUE/CHECK 与 runtime 映射。
- 对并发写优先依赖数据库原子结果：affectedRows、unique constraint、version/CAS、conditional update、transaction。
- 不用 Memory Store 结果宣称 MySQL transaction / race 已验证。
- Deal、Offer、Favorite、IM 幂等、Outbox 等高风险写必须有真实数据库并发回归测试。
- 数据修复优先版本化 forward-fix；不要在生产环境临时执行不可审计 SQL。
- 不提交连接串、密码、真实 PII 或生产数据 dump。

## 完成条件

说明 migration 应用顺序、是否需要 backfill / staging 操作，并按 `db-change.md` 验证迁移和 repository 行为。