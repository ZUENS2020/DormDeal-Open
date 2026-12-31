# Database Change Workflow

适用于：`cloudbase/mysql/` migration、repository、事务、索引、约束、数据修复、并发一致性。

## 原则

- migration 只新增、只向前修；不要修改已经应用过的 migration。
- 业务表继续 ADMINONLY，客户端不直连 MySQL。
- 先确认是否真的需要 schema change；能用现有结构表达时不要无意义加表/列。
- Memory Store 单测不能替代真实 MySQL 行为验证。

## 开工前

检查：

- 当前 schema / indexes / constraints；
- 相关 repository SQL；
- 事务边界；
- 现有数据兼容；
- 是否存在并发写；
- rollback 不可行时的 forward-fix 路径。

## Migration checklist

新增 migration 时至少考虑：

- PK / FK / UNIQUE / CHECK 是否正确；
- 常用 hard filter / cursor / join 是否有索引；
- nullable/default 是否会破坏旧行；
- DECIMAL / JSON / DATETIME 在 runtime 的真实映射；
- 大表变更是否需要分阶段 backfill；
- 是否需要审计 / history / append-only 约束。

## 并发与幂等

不要用“先 SELECT，再决定 INSERT/UPDATE”推导并发状态，除非事务/锁保证它正确。

优先使用数据库可观察结果：

- affectedRows
- unique constraint
- version / CAS
- atomic conditional update
- transaction

对 Deal / Offer / Favorite / IM idempotency / Outbox 等状态型写操作，必须明确两个并发请求同时到达时的最终状态和返回结果。

## 测试

至少覆盖：

1. migration 从干净库可顺序应用；
2. repository 正常路径；
3. unique / FK / state conflict；
4. 并发写或重复请求；
5. 旧数据/nullable/default 兼容；
6. 如涉及时间/金额，验证 DATETIME / DECIMAL 映射。

已有 MySQL integration harness 时必须优先接入；没有时不要用 Memory Store 声称数据库竞态已验证。

## 完成

- migration 文件和 runtime adapter 同步；
- 测试明确证明数据库约束；
- 需要 staging migration 时在最终总结中单独列出；
- 不输出或记录生产凭证、连接串、敏感数据。