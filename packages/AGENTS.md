# Packages Agent Instructions

修改 `packages/` 时同时遵守根 `AGENTS.md`。

## 边界

- `contracts`：runtime schema、稳定类型、错误码、fixture；不放业务实现。
- `domain`：业务规则、状态机、排序/推荐逻辑、store interface；尽量不依赖 CloudBase/TIM/微信 SDK。
- `shared`：真正跨层复用的无业务副作用工具；不要把杂项都塞进 shared。

## 工作流

- Contract 变更：`../docs/agent-workflows/contract-change.md`
- 状态业务：`../docs/agent-workflows/state-machine.md`
- 完整功能：`../docs/agent-workflows/feature-delivery.md`
- 完工检查：`../docs/agent-workflows/quality-gate.md`

## 约束

- frontend/backend 不各自复制一套 Contract。
- Domain 不直接调用微信、CloudBase、TIM 或具体 SQL；通过 interface / adapter 连接外部系统。
- Memory Store 用来验证业务语义，不作为生产数据库并发正确性的证据。
- 推荐、缓存等 derived state 不得反过来成为 Listing/Deal/Offer 等业务事实源。
- 大文件继续增加新职责前，先检查是否应按职责拆分；不要为了“少改文件”持续制造巨型模块。

## 验收

至少运行：

```bash
pnpm check:deps
pnpm typecheck
pnpm lint
pnpm test
```

若 interface 变化影响 runtime/WAPP，必须同时检查对应 consumer。