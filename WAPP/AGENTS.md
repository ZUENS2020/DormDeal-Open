# WAPP Agent Instructions

本目录是 DormDeal 正式微信小程序。除根 `AGENTS.md` 外，修改这里时还要遵守本文件。

## 必读

- `../docs/miniapp/README.md`
- `../docs/design-system.md`
- 完整功能：`../docs/agent-workflows/feature-delivery.md`
- Contract 变更：`../docs/agent-workflows/contract-change.md`
- 完工检查：`../docs/agent-workflows/quality-gate.md`

## 约束

- `WAPP/` 使用 **npm**，不要加入 pnpm workspace。
- clone / 换分支 / contracts 变化后先 `npm ci`；`miniprogram_npm/` 不入库。
- `WAPP/miniprogram_npm/@dormdeal/contracts/index.js` 缺失时优先修 npm 同步，不要把白屏误判成 UI bug。
- 不引入 TDesign / Vant / WeUI；复用仓库自研 `components/icon`、`components/button`、custom tabBar。
- tab 页使用 `wx.switchTab`，每个 tab 页 `onShow` 同步 tab 状态。
- staging 已绑定 CloudBase，`app.ts` 保持 `wx.cloud.init`；不要设置 `cloudfunctionRoot`。
- 所有业务事实通过 BFF action 读写；客户端不直连 MySQL，不自行决定 Deal / Offer / Listing 等状态。
- 校区、面交点、分类、快标、价格预设等走 `catalog.get` / 管理配置，不写死西电文案。
- 主题以 `docs/design-system.md` 为准：暖陶瓷、陶土主色 `#BD5338`，苔藓绿用于可信状态。
- 不在客户端保存或展示 OpenID、Secret、内部审核字段等敏感数据。

## 验收

```bash
npm ci
npm run check
```

若是 release/staging 变更，再按 `../docs/agent-workflows/release-staging.md` 跑 E2E / smoke。