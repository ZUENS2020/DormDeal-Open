# 云端持久化验收

`fixture-smoke.ts` 使用真实 domain / runtime 和 CloudBase WeDa SQL 通道，验证报价接受、面交约定、双方完成、重复请求、并发取消/争议，以及订阅授权隔离、队列去重和并发领取。订阅发送使用注入的测试发送器，绝不调用微信消息发送接口。所有业务数据均为独立合成 Profile / 学校 / 供给，并按精确 ID 清理。

这是数据库及服务层验收；真实微信身份、双账号会话、真实模板发送仍分别验收。

执行方式：

1. 按发布工作流先备份 staging，通过根门禁并构建完整函数依赖。
2. `node scripts/build-staging-probe.mjs` 生成 `test-results/staging-probe/`。
3. 只部署该目录的 `probe-cloud-sql` Event 函数，不创建 HTTP 路由。
4. 在现有函数权限映射中合并 `"probe-cloud-sql": {"invoke": false}`，保留其他规则，回读确认后才能调用。使用管理员 CLI 调用；不要向成员或小程序开放探针。
5. 保存调用 RequestId、checks、限制和清理结果。任一断言/清理失败均视为失败，不得重试成功后删除失败记录。
6. 删除临时函数，并从最新权限映射中仅移除这一条临时规则。回读确认合成数据已清理。若进程被中断，利用日志中的精确合成 ID 清理，不能按范围删除真实业务数据。

2026-10-31 实测发现的 WeDa 差异已补入正式适配：NULL 安全比较替代 `IS NULL`；`sqlAffected` 识别 `data.executeResultList[0].affectedRows`，不能用 SELECT 的 total 推断写入成功。
