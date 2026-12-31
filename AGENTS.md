# DormDeal Agent 指令

DormDeal 是校园 AI 供需匹配平台（不是校园闲鱼）。试点西电。对用户用中文。

本文件是 Cursor、Codex 和其他仓库级 Agent 的共享入口。关键项目知识与工作流必须放在共享文档中，不把事实源锁在某个 Agent 的私有目录。

## 事实源与优先级

1. **当前代码事实**：当前分支 / `main` 的实现与测试。
2. **公开版执行状态**：GitHub Issues / Pull Requests；原项目内部记录未公开。
3. **产品与架构约束**：`specs/dormdeal-v1/`、ADR、`CONTEXT.md`。
4. **共享 Agent 工作流**：`docs/agent-workflows/`。
5. `Plans/` 是执行快照；除非用户明确要求，不要擅自改计划或冻结 Spec 正文。

不要根据 Issue 标题或旧文档假设某功能尚未实现。**先读现状，再增量修改**；优先复用已有 abstraction，不重造平行实现。

## 开工前先读

1. [`CONTEXT.md`](CONTEXT.md) — 术语与业务边界
2. [`docs/ai/README.md`](docs/ai/README.md) — Agent 架构与入口
3. [`docs/agent-workflows/README.md`](docs/agent-workflows/README.md) — 共享工作流路由
4. 涉及具体目录时，继续读取该目录下最近的 `AGENTS.md`
5. 如涉及冻结产品约束，再读 [`specs/dormdeal-v1/`](specs/dormdeal-v1/)

## 共享工作流路由

| 任务 | 必读工作流 |
|---|---|
| 完整功能 / Linear Issue 实现 | `docs/agent-workflows/feature-delivery.md` |
| Action / Schema / API Contract 变更 | `docs/agent-workflows/contract-change.md` |
| SQL / Migration / Repository / 事务 | `docs/agent-workflows/db-change.md` |
| Listing / Wanted / Offer / Deal / Moderation / Appeal 状态变化 | `docs/agent-workflows/state-machine.md` |
| 实现完成后的检查 / Code Review | `docs/agent-workflows/quality-gate.md` |
| staging 部署 / 体验版 / release | `docs/agent-workflows/release-staging.md` |

Repo Skill 统一放在 `.agents/skills/dormdeal-*/SKILL.md`。Cursor 和 Codex 都读取这一层；Skill 只负责**触发适配**，不复制完整流程。共享流程唯一事实源仍是 `docs/agent-workflows/`。

如果 Skill 内容与共享 workflow 冲突，以共享 workflow 和本文件为准。

## 目录

| 路径 | 用途 |
|---|---|
| `WAPP/` | 正式微信小程序（开发者工具打开这里） |
| `apps/admin-web/` | 管理后台（Ant Design Pro Components，不要自研壳） |
| `packages/` | contracts / domain / shared |
| `cloudfunctions/` | 五个正式函数 + `probe_*` |
| `cloudbase/mysql/` | 版本化 SQL，只向前修 |
| `docs/agent-workflows/` | Cursor / Codex 共用的开发工作流 |
| `.agents/skills/` | Cursor / Codex / 通用 Agent 共用的 repo skill 适配层 |
| `.cursor/rules/` | Cursor 专属路径级自动 guardrail |
| `docs/` | ADR、runbook、小程序实践、AI 环境 |

不要把小程序放回 `apps/miniapp`（已删除）。不要把 `WAPP` 加入 pnpm workspace。

## 全局红线

- 禁止 `tcb deploy` 一键全量；按函数 `tcb fn deploy` 或 MCP `manageFunctions`
- 仅使用你自己的 staging 与获准 AppID；`WAPP/app.ts` 必须 `wx.cloud.init`，不要设置 `cloudfunctionRoot`
- 正式函数 `index.js` 是 esbuild 产物，不入库；`probe-*/index.js` 要入库
- 业务表 ADMINONLY；客户端不直连 MySQL
- OpenID 只用于 BFF 身份映射，不作为业务外键或业务主键
- 密钥只进云函数环境变量 / Secret 管理，不进 git、Issue、日志或聊天
- 不要改 `Plans/` 与冻结 Spec 正文来迁就实现，除非用户明确要求
- 任何改变业务事实的操作必须只有一个 authoritative write path；实时通道、缓存、推荐等只能投影或派生事实

## 环境

- staging EnvId：按 [公开版配置](docs/public-setup.md) 设置自己的隔离环境；示例值不可用。
- 小程序 AppID：`touristappid` 仅为本地工具示例；云端测试使用自己的 AppID。
- 根目录：`pnpm` 9；`WAPP/`：`npm`

## 最低验收

根目录至少运行：

```bash
pnpm check:deps
pnpm typecheck
pnpm lint
pnpm test
pnpm build:functions
pnpm secret-scan
```

修改小程序还要运行：

```bash
cd WAPP
npm ci
npm run check
```

是否需要 MySQL integration、E2E、staging smoke 或完整 release gate，由 `docs/agent-workflows/quality-gate.md` 与具体任务决定。
