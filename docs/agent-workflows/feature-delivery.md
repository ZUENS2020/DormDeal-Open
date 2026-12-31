# Feature Delivery Workflow

适用于：实现 Linear Issue、完整业务功能、跨 contracts/domain/runtime/WAPP/admin 的改动。

## 1. 定位现状

先确认：

- 当前分支与 `main` 的相关实现；
- Linear Issue 的目标、状态、负责人、验收条件；
- 相关 tests、contracts、domain、runtime、UI；
- 是否有冻结 Spec / ADR / Runbook 约束。

不要因为 Issue 还是 Todo 就假设代码为空；不要因为代码已经有一部分就擅自扩大范围。

## 2. 写出影响面

动手前明确本次会碰哪些层：

```text
contract / schema
→ domain
→ repository / runtime
→ worker / outbox
→ WAPP / admin
→ tests
→ observability / docs
```

如果业务事实发生变化，先明确 authoritative write path；不要让 IM、缓存、前端状态或异步投影直接改业务事实。

## 3. 选择补充 workflow

- Contract / API：读 `contract-change.md`
- SQL / transaction：读 `db-change.md`
- 状态迁移：读 `state-machine.md`
- 部署：读 `release-staging.md`

## 4. 实现顺序

默认顺序：

1. Contract / runtime schema
2. Domain types / policy / state transition
3. Repository / transaction / outbox
4. Router / function orchestration
5. WAPP / admin consumer
6. Unit / contract / integration tests
7. Structured log / metric / degraded reason（如需要）

可以并行开发，但不能由前端自行发明尚未冻结的 API 字段。

## 5. 自查高风险点

至少检查：

- auth / actor / resource ownership
- state precondition
- idempotency
- concurrent requests
- duplicate event / retry
- partial failure / compensation
- stale cache / async projection
- secrets / PII
- fallback 是否可观测
- 是否需要 migration / backfill
- 是否破坏旧数据与旧客户端

## 6. 完成

执行 `quality-gate.md`。最终总结必须包含：

- 改了什么；
- 没改什么；
- 测了什么；
- 是否有 migration / deploy / manual step；
- 仍存在什么风险或后续项。

不要用“应该没问题”代替实际测试结果。