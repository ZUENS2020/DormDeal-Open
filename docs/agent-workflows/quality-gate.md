# Quality Gate Workflow

适用于：功能完成、自查、PR review、合并前验收。

## 基础检查

根目录：

```bash
pnpm check:deps
pnpm typecheck
pnpm lint
pnpm test
pnpm build:functions
pnpm secret-scan
```

涉及 `WAPP/`：

```bash
cd WAPP
npm ci
npm run check
```

涉及 release/staging 时，再按 `release-staging.md` 执行对应 E2E / smoke。

## 覆盖率门禁

```bash
pnpm test:coverage   # 根：domain/contracts 阈值门禁 + runtime 报告
cd WAPP && npm run test:coverage   # 小程序：仅报告，无阈值
```

- CI（`check` job）跑 `pnpm test:coverage`，输出 text summary；低于阈值直接失败。
- 统计范围：`packages/contracts/src`、`packages/domain/src`、`cloudfunctions/runtime`（仅报告）。
- 阈值：
  - Contracts：lines ≥ 80%、branches ≥ 70%（当前基线高于阈值）。
  - Domain：lines ≥ 75%、branches ≥ 63%（**基线棘轮**，2026-10 基线 75.76 / 63.9；目标是随测试补充逐步收紧到 80 / 70，收紧时只改配置中的阈值行）。
  - Runtime / WAPP：先只出报告，基线稳定后再设阈值。
- exclude 原则：纯类型 barrel（`packages/*/src/index.ts`）、`fixtures/`、测试文件本身、`**/* 2.ts`（本地同步工具产生的未入库重复文件）。
- 红线：不许通过删测试、扩大 exclude 或写无意义断言刷数字；阈值只许向上收紧。
- LCOV/HTML 报告产物在 `coverage/`（已 gitignore）。

## Review checklist

检查 diff，而不是只看测试绿灯。

### 正确性

- 是否改变了不该改变的 Contract / 状态语义；
- 是否遗漏错误分支；
- 是否把 nullable / optional / empty 混为一谈；
- 是否产生 stale cache / stale projection 问题。

### 并发与幂等

- duplicate request 是否安全；
- 两个并发请求是否可能双成功；
- `SELECT -> INSERT/UPDATE` 是否存在竞态；
- outbox / worker retry 是否重复产生业务副作用。

### 架构

- 是否新增第二事实源；
- router / runtime / domain 职责是否倒置；
- 是否为了赶功能复制已有逻辑；
- 核心文件是否继续无边界膨胀，是否应顺手拆职责。

### 安全与隐私

- 客户端是否获得不必要的 OpenID、内部审核字段、密钥、PII；
- authorization 是否只靠前端 UI；
- business tables 是否仍 ADMINONLY；
- log / error 是否泄露敏感数据。

### 可靠性与可观测性

- 有没有 `catch {}` 或 catch 后静默降级；
- fallback 是否有 reason code / structured log / metric；
- 外部 Provider 失败是否影响核心业务；
- timeout / retry / dead-letter 是否有界。

### 性能

- 是否出现明显 N+1；
- 是否无界加载列表 / embedding / message；
- 新查询是否缺 hard-filter/index；
- WAPP 首屏是否加入不必要串行网络请求。

## 风险分级

以下变更默认需要比普通 UI 改动更强的测试：

- SQL / transaction / migration
- identity / auth / RBAC
- Deal / Offer / Listing / Wanted state
- IM durable message path
- moderation / appeal
- outbox / worker / cron
- deployment / secrets

## 完成报告

最终说明至少写明：

- 执行过哪些命令以及结果；
- 哪些测试没有条件运行；
- 是否新增 migration / env / manual config；
- 已知风险；
- 是否需要 staging smoke / E2E / rollback plan。

不能运行的检查要明确说“未运行”，不能用推测替代。