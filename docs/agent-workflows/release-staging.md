# Staging / Release Workflow

适用于：CloudBase staging 部署、体验版、试点 release。

## 原则

- 禁止 `tcb deploy` 一键全量。
- 只部署本次需要的函数 / 静态资源 / migration。
- 部署前必须知道目标 branch / commit SHA。
- Secret 不写入仓库、命令日志、Issue 或聊天。
- 数据库变更先确认 migration 与应用顺序；不能靠“线上自动应该会好”。

## 部署前

1. 确认代码已通过 `quality-gate.md`。
2. 记录目标 SHA。
3. 如有 migration，确认：
   - 文件顺序；
   - forward-fix 路径；
   - staging 是否已有同名/同版本变更；
   - 是否需要备份/快照。
4. `pnpm build:functions`；必须完成生产依赖打包与隔离加载校验，只从 `dist/cloudfunctions` 上传正式函数，详见部署 runbook。
5. 确认构建产物没有 Secret。

## 函数部署

只更新受影响函数：

- `miniapp-api`
- `admin-api`
- `worker`
- `cron`
- `webhook-ingress`

不要为了省事把五个函数全部重部署。部署后记录 RequestId / function version / 时间。

## Staging smoke

根据变更至少检查：

- 先 `health.ping` 验证远端依赖加载，再真实微信上下文 `session.bootstrap` / identity；
- 受影响 action 的真实 CloudBase 请求；
- MySQL 写入与读取；
- outbox / worker / cron（如涉及）；
- CLS 是否出现异常或持续 degraded metric；
- WAPP 受影响页面；
- TIM / notification / AI Provider（如涉及）。

## 小程序

涉及 WAPP 时：

```bash
cd WAPP
npm ci
npm run check
```

需要发布体验版/正式版时执行 release E2E / smoke matrix。模拟器 E2E 不能代替真机 + CloudBase + IM 验收。

微信小程序统一执行：

```bash
pnpm release:miniapp
```

环境、AppID、微信开发者工具 Service Port、证据目录与真机矩阵见 [`../runbooks/miniapp-release.md`](../runbooks/miniapp-release.md)。命令失败或缺少本次 `test-results/release-*/report.json` 证据时，不得勾选体验版 / 正式版发布门禁。

## 上线门禁

正式试点前，除功能验收外还应满足项目 Milestone 中的：

- observability / alert；
- backup / PITR / COS restore；
- [Recovery Runbook 与恢复演练](../runbooks/recovery-exercise.md)（必须有实际恢复证据，清单不是完成记录）；
- security / permission matrix；
- release checklist。

## 回滚 / 恢复

部署前先知道失败时怎么退：

- 代码：回到上一已知良好 SHA / function build；
- SQL：优先 forward-fix，不擅自回滚已应用 migration；
- 数据损坏：走恢复 Runbook / PITR，而不是手写线上修复 SQL；
- 外部 Provider：优先 feature flag / graceful degradation。

## 完成记录

最终记录：

- 部署 SHA；
- 部署了哪些函数 / 资源；
- migration；
- smoke / E2E 结果；
- RequestId / version（如有）；
- 是否出现告警或降级；
- rollback readiness。
