# AI 开发环境

本仓库把 Cursor、Codex 和其他代码 Agent 当作一等开发工具，但**关键项目知识只维护一份**。

## 架构

```text
AGENTS.md
├─ 全局事实源 / 红线 / workflow router
│
├─ docs/agent-workflows/
│  └─ Cursor / Codex 共用的开发流程（单一事实源）
│
├─ nested AGENTS.md
│  └─ WAPP / cloudfunctions / cloudbase/mysql / packages / admin-web 的局部约束
│
├─ .agents/skills/
│  └─ Cursor / Codex / 通用 Agent 共用的 repo skill 适配层
│
└─ .cursor/rules/
   └─ Cursor 专属路径级自动 guardrail
```

Cursor 和 Codex 都使用 `.agents/skills/dormdeal-*/SKILL.md` 作为仓库级 Skill 入口；这些 Skill 只负责触发和路由，完整开发流程仍以 `docs/agent-workflows/` 为准。

`.cursor/` 只保留 Cursor 独有的路径级规则，不再维护一套重复的 `.cursor/skills/`。

## 入口

| 文件 | 作用 |
|---|---|
| [`AGENTS.md`](../../AGENTS.md) | 所有 Agent 的总入口、事实源、红线、workflow router |
| [`docs/agent-workflows/`](../agent-workflows/) | 跨 Agent 共享的开发工作流 |
| `.agents/skills/dormdeal-*/SKILL.md` | Cursor / Codex / 通用 Agent 共用的 repo skill 适配层 |
| `WAPP/AGENTS.md` | 小程序局部规则 |
| `cloudfunctions/AGENTS.md` | 云函数局部规则 |
| `cloudbase/mysql/AGENTS.md` | MySQL / migration 局部规则 |
| `packages/AGENTS.md` | contracts / domain / shared 边界 |
| `apps/admin-web/AGENTS.md` | 管理后台局部规则 |
| [`.cursor/rules/`](../../.cursor/rules/) | Cursor 按路径自动应用的 guardrails |
| [`docs/miniapp/`](../miniapp/) | 微信小程序实践 |
| [`docs/runbooks/deploy.md`](../runbooks/deploy.md) | 函数部署与回滚 |
| [`CONTEXT.md`](../../CONTEXT.md) | 领域术语 |
| [`specs/dormdeal-v1/`](../../specs/dormdeal-v1/) | 冻结 Spec，不要改正文迁就实现 |

`agent.md` 只作为兼容入口指向 `AGENTS.md`，不要再维护第二份总指令。

## Agent 开工顺序

1. 读根 `AGENTS.md` 与 `CONTEXT.md`。
2. 读任务所在目录最近的 `AGENTS.md`。
3. 根据根路由读取相应 `docs/agent-workflows/*.md`。
4. 如果命中 `.agents/skills/`，Skill 继续引用同一共享 workflow。
5. 修改前读取当前实现和测试；不要依据旧 Issue / 旧计划直接重写。
6. 完成后执行 `docs/agent-workflows/quality-gate.md`。

## 共享 workflow

- `feature-delivery.md`：完整功能 / Linear Issue
- `contract-change.md`：Action / Schema / API
- `db-change.md`：Migration / repository / transaction
- `state-machine.md`：状态迁移与并发安全
- `quality-gate.md`：测试、review、安全与可观测性检查
- `release-staging.md`：staging、体验版、release

## Repo skills

DormDeal 自维护的 repo skills：

- `dormdeal-miniapp`
- `dormdeal-platform`
- `dormdeal-feature-delivery`
- `dormdeal-contract-change`
- `dormdeal-db-change`
- `dormdeal-state-machine`
- `dormdeal-quality-gate`
- `dormdeal-release-staging`

统一位于 `.agents/skills/`。修改实际流程时优先改 `docs/agent-workflows/`，Skill 只保留触发条件和少量入口提示。

## 本地工具

- 仓库根：`pnpm` 9（packages、admin-web、云函数）
- 小程序 `WAPP/`：必须用 **npm**，不要把 `WAPP` 加进 pnpm workspace
- 微信开发者工具打开目录：`WAPP/`
- CloudBase EnvId：`dormdeal-example-env`
- 禁止 `tcb deploy` 一键全量

## 不要提交

`.env`、函数构建产物 `cloudfunctions/*/index.js`（probe 除外）、`node_modules/`、`miniprogram_npm/`、`project.private.config.json`。

`.agents/` 默认仍作为本地 Agent/插件内容忽略；`.gitignore` 只对白名单中的 `dormdeal-*` repo skills 放行，避免把本地安装的第三方 Skill 一起提交。
