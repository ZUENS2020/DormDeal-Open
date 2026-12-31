# 小程序（WAPP）

微信开发者工具打开 **`WAPP/`**，不要打开仓库根，也不要再使用已删除的 `apps/miniapp`。

## 现状

- AppID：`touristappid`（已绑 staging CloudBase `dormdeal-example-env`）
- `app.ts` 启动时 `wx.cloud.init`，Transport 走 `wx.cloud.callFunction('miniapp-api')`。不要设 `cloudfunctionRoot`（函数在仓库 `cloudfunctions/`，单独按函数部署）
- UI：自研 `icon` / `button` / tab-bar + [`docs/design-system.md`](../design-system.md) Token（陶土 `accent` `#BD5338`，可信用 `moss`）
- 底部栏：自定义 tabBar + Lucide 描边图标，见 [tabbar.md](./tabbar.md)
- TypeScript：`project.config.json` 的 `useCompilerPlugins: ["typescript"]`
- Skyline：关闭

## 改代码时

1. 读 [`.cursor/skills/dormdeal-miniapp/SKILL.md`](../../.cursor/skills/dormdeal-miniapp/SKILL.md)
2. clone / 换分支 / 改 `packages/contracts` 后，在 `WAPP/` 执行 `npm ci`（会生成 `miniprogram_npm/@dormdeal/contracts`）。白屏先查这个，见 [npm-tdesign.md](./npm-tdesign.md)
3. 三栏页面是 tab 页，跳转用 `wx.switchTab`，并在 `onShow` 里 `syncTabBar`

## 相关文档

- [tabBar 与图标](./tabbar.md)
- [contracts npm 同步](./npm-tdesign.md)
- [Design system](../design-system.md)
