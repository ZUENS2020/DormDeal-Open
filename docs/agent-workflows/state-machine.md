# State Machine Workflow

适用于：Listing、Wanted、Offer、Deal、Moderation、Appeal 等有显式状态迁移的业务。

## 改之前先写状态表

每个 command 至少明确：

| 字段 | 内容 |
|---|---|
| Actor | 谁能发起 |
| Current state | 允许的当前状态 |
| Command | 操作 |
| Preconditions | owner / participant / version / school 等条件 |
| Next state | 成功后的状态 |
| Side effects | 其他聚合、outbox、通知、索引 |
| Idempotency | 重复 command 的结果 |
| Concurrent conflict | 两个请求同时执行时谁成功、输方看到什么 |
| Event | 产生什么 domain event / history |

如果这张表说不清，就不要先写代码。

## 事务边界

同一业务事实的原子变化必须在一个 authoritative write path 内完成。

例如 Offer accept 可能要求：

```text
offer -> accepted
listing -> reserved
create / advance deal
invalidate competing offers
append events
```

这些不能分别靠前端、TIM custom message 或异步 worker 拼成最终一致的“成交事实”。异步系统可以发送通知、更新索引和实时投影，但不能代替核心事务。

## 必查问题

- 非法跳转是否明确拒绝；
- terminal state 是否还能被错误推进；
- cancel/expire 是否正确释放资源；
- retry 是否重复产生 event / notification；
- old version 是否能覆盖 new state；
- 两个买家/两个 actor 竞争时是否最多一个成功；
- compensation 是否会把已经被其他事务占用的资源错误释放；
- history / audit 是否足够重建时间线。

## 测试矩阵

至少包含：

1. 每个合法 transition；
2. 关键非法 transition；
3. 重复 command；
4. stale version；
5. 两个并发竞争请求；
6. side effect 失败后的主事实状态；
7. terminal state 不可逆（除非设计明确允许）。

状态型业务若只测 happy path，不算完成。