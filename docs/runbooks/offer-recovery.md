# Offer 接受与中断恢复

本次补丁基于 PR #20 的 `dae15abf8eaff825299db35ffa195350c27fcba9`。仍需真实 MySQL 并发验证和 staging 验收，不能据单测宣称已上线。

## 状态表

| Actor / command                         | 前置状态与条件                                                                  | 结果 / 副作用                                                                                    | 重复或竞争                                                    |
| --------------------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------- |
| 当前价格接收方 accept                   | Listing active、Offer live、双方版本匹配、未到 expiresAt                        | Listing reserved → 重新读取 sibling → winner accepted → 当前仍 live 的 sibling rejected → 单一 Deal → events/outbox | reserve CAS 单赢家；winner CAS 同时检查 listing lease/version |
| sibling counter/withdraw 与 accept 竞争 | 快照后 sibling 状态或 version 变化                                              | 仍 live 才相对递增 version 拒绝；已终态不改                                                      | 0 行是幂等成功，不发送该 sibling 的 rejected 事件             |
| worker 恢复旧 reserve                   | 超过 5 分钟、无 accepted offer、无历史 Deal、无双确认聊天、listing version 未变 | reserved → active，version +1；结构化日志/指标                                                   | 旧 invocation 不能通过 winner 的 listing lease/version 守卫   |
| worker 发现 accepted 无 Deal            | 旧 reserved、存在 accepted offer、没有 Deal                                     | 保持 reserved，critical 指标和日志，人工核对                                                     | 不盲回 active，避免双成交                                     |
| accept 执行中抛异常                     | 已确认获得 reserve                                                              | 尝试同一安全释放 SQL；若 winner/deal 已提交则保持 reserved                                       | 丢失成功响应不能导致已成交 Listing 被释放；原始异常保留       |

create 的 INSERT 通过带 FOR UPDATE 的 Listing / live-Offer anti-join 检查 active/version 与唯一 live 报价；accept 获得 reserve 后重新读取 sibling，覆盖命令快照之后、reserve 之前插入的新报价。MySQL 的跨语句竞争仍须通过真实数据库门禁。

恢复更新将 listing version、没有 accepted/deal、没有 pending 双确认聊天放在**同一条 SQL** 中；查询快照不作为释放授权。扫描按 DB 的 `CURRENT_TIMESTAMP` 与自动维护的 `updated_at` 比较，避免上海 session 与 UTC 参数混用。可恢复扫描和歧义告警扫描分开，避免歧义记录堵住恢复队列。

## 运行与人工处理

worker 的既有周期执行恢复检查，再执行 Offer TTL sweep。`offer_recovery_total` 包含：

- `uncommitted_reservation`：已安全释放。
- `accepted_without_deal`：必须人工核对，禁止直接改 Listing active。
- `reserved_plan_failed` / `compensation_failed` / `recovery_write_failed`：检查调用和数据库可用性。

**保守边界：** 有历史 Deal（即使 cancelled）或历史 accepted offer 的 Listing，不自动释放；没有清晰 reservation 所有权记录，无法安全推断该状态属于哪一次交易。已有双确认聊天同样交给其自身流程恢复。对这些 Listing 应结合 Offer/Deal/IM 审计记录人工处理，不做批量 UPDATE。异常调用已有结构化告警；进程直接被杀且存在这些历史记录时，仍需运维检查，不视为完全自动自愈。

accepted 后但 Deal/event/outbox 未全部写完，当前无跨语句事务，补丁采取 **fail-closed 保留 reserved 并告警**。这避免再成交，但不自动重建缺失成交事实。人工修复必须先核对是否存在丢失响应/后续请求，不得补造第二条 Deal。

## 上线前验证

1. 在隔离 MySQL 8.4 上运行 `pnpm test:mysql`：migration、+00/+08 expiresAt、sibling 竞争、reserve-recovery/accept 并发、双确认保护。
2. 应用前向 migration `20261030000000_offer_lifecycle_indexes.sql` 后核对索引。
3. 历史 expiresAt 曾经通过 FROM_UNIXTIME 写入，必须确认当时 session 时区并审核数据；禁止统一减 8 小时。
4. 按 deployment runbook 逐函数更新 miniapp-api / worker 等受影响包，检查首次出价、多买家会话隔离、故障日志和恢复指标。
5. 完整 E2E、真机冷启动、备份恢复演练必须保留实测证据。

SQL 锁设计参考 MySQL 8.4 官方 [锁定读](https://dev.mysql.com/doc/refman/8.4/en/innodb-locking-reads.html) 与 [INSERT/SELECT 锁行为](https://dev.mysql.com/doc/refman/8.4/en/innodb-locks-set.html)。RC / RR 两种隔离级别均有回归用例；实际 MySQL / CloudBase 兼容性以测试结果为准。
