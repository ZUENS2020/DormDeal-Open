# DormDeal 小程序

正式客户端在本目录（微信开发者工具打开 `WAPP/`）。

- 三栏空壳 + 自研 `icon` / `button` / `fab-dial`；底部栏是 **自定义 tabBar**（`custom-tab-bar/` + Lucide 描边图标），不要再给原生 `tabBar` 塞手写 PNG
- `wx.cloud.init` 指向 staging `dormdeal-example-env`；不要设 `cloudfunctionRoot`
- 依赖用 **npm**（不要 pnpm）：`npm install` 会同步 `miniprogram_npm/`
- `pages/dev` 不进入上传包

开发约定见仓库 [`AGENTS.md`](../AGENTS.md) 与 [`docs/miniapp/`](../docs/miniapp/)。

## Frontend Foundation（DOR-13）

本阶段提供五栏页面、Design Tokens、通用状态、API Client、Session Store 和离线基础。
商品、求购、认证与消息均明确区分真实服务与本地演示。搜索、商品草稿和求购意图页面提供可交互的本地 mock 流程，但不会上传媒体或提交业务数据。
`services/runtime.ts` 使用 `wx.cloud.callFunction` 调 `miniapp-api`。开发者工具需选 AppID `touristappid`。图片走 `media.uploadSession.create` → `wx.cloud.uploadFile` → `media.upload.complete`。

```powershell
cd WAPP
npm ci
npm run check
```

`check` 依次构建小程序 npm 产物、类型检查、lint、单元测试、检查生产包边界。
GitHub Actions 有独立 `miniapp` job，使用 Node 22 和 WAPP 的 npm lockfile，不依赖根 pnpm job。
本地执行无法替代远程 Actions 证据；未提交前不会产生本次改动的 Actions 运行。

### Contract 与 API

- `@dormdeal/contracts` 通过 `file:../packages/contracts` 消费，`.npmrc` 的 `install-links=true` 让 npm 安装实际文件而非符号链接。
- `build:npm` 将 shared Contract 与 Zod 打包到 `miniprogram_npm/@dormdeal/contracts/index.js`；应用类型与运行时 Schema 使用同一来源。
- Contract 变更后更新本地依赖与 lockfile；`check:package` 对比源文件，拒绝旧副本。
- `createApiClient` 接受可替换 Transport，统一解析 envelope，保留 requestId、区分本地网络错误与业务错误。页面使用受控中文文案，不展示服务端 message/details。
- `request` 的 `decode` 必须校验返回数据；没有已冻结业务数据模型时保持 `unknown`，不扩展共享 API 字段。
- 默认仅 `health.ping` 自动重试一次，指数退避，可配置 0–3 次。写操作、会话 bootstrap 不自动重放；超时不代表服务端操作已撤销。
- `mocks/transport.ts` 的 fixture 只使用现有路由已返回的字段，未知 action 返回 `NOT_IMPLEMENTED`。Mock 只供 `tests/` 和 `pages/dev/` 使用。

### Session 与网络

- Session 只保存内存中的 `{ profileId }` 展示投影；这不是新增 SessionView Contract。
- 丢弃 `identityHmacPrefix`、OpenID、UnionID、角色以及未确认字段，不写本地存储，不产生伪造登录成功。
- 并发 refresh 合并，clear 使旧请求失效，认证失败清理旧档案。完整身份与权限仍需后端确认。
- 网络 store 管理 online / offline / unknown；保留同一监听引用用于注销，防止启动探测覆盖较新的网络事件。
- 网络检测最多等待 3 秒；失败或超时为 unknown。重新联网只恢复页面状态，不重放写命令。

### 组件与视觉

- `page-state`：loading / empty / error / offline，支持标题、说明、可选参考编号与 `action` 事件；busy/loading 阻止重复动作。
- 领域组件（`intent-composer` / `listing-row` / `status-badge` / `match-reason` / `offer-panel` / `deal-timeline`）留在 `components/` 与 pack-ignore 的 `pages/dev/design-system`，生产五栏仍用原来的页面骨架。
- `network-banner`：离线提醒、网络复查，自动订阅与注销。
- `app.wxss`：实现 [`docs/design-system.md`](../docs/design-system.md) Token（`canvas` / `accent` 等，旧 `leaf-600` 名为别名）。图标 path 统一在 `design/icons.ts`，构建检查确认每个 name 都有描边 path。
- 字体使用系统回退，无远程字体阻塞首屏；图标是 SVG data URI，离线提示同时提供文字。
- Loading 使用静态骨架，按钮过渡尊重 `prefers-reduced-motion`。底部保留 TabBar 与安全区，按钮文字可以换行。

### 微信开发者工具自动化

已安装 `miniprogram-automator@0.12.1`，仅作为开发依赖。其旧间接依赖通过范围限定的 overrides 修补，保留 SDK 本身版本。

自动化必须使用 Node.js 22（仓库 CI 同样固定为 Node 22）。Node.js 24 与该旧 SDK 的页面控制协议不兼容，脚本会在启动 DevTools 前快速失败并提示版本，不会无输出等待。
当前微信开发者工具对该 SDK 的 `reLaunch` 不返回，因此模拟器门禁从启动首页开始；清缓存冷启动保留在真机 smoke matrix 中，不能用模拟器结果替代。

1. 确认 `node --version` 为 `v22.x`。
2. 打开并登录微信开发者工具。
3. 在「设置 → 安全设置」开启本地「服务端口」。
4. 执行：

```powershell
$env:WECHAT_CLI = 'D:\微信web开发者工具\cli.bat'
npm run test:e2e
```

staging、体验版或正式版发布必须从仓库根执行 `pnpm release:miniapp`（或在本目录执行 `npm run release:e2e`）。该命令先跑完整 `npm run check`，再跑真实 staging 路径 E2E；任一步失败都会以非零状态阻止发布。完整前置条件、证据目录与真机 smoke matrix 见 [`docs/runbooks/miniapp-release.md`](../docs/runbooks/miniapp-release.md)。

脚本生成 `test-results/foundation-*` 隔离工程，只有隔离工程会注册验收页 `pages/dev/foundation/index`；正式 `app.json` 保持五个一级 Tab，并额外注册搜索、商品草稿和求购意图三个二级页面。
Windows 使用官方 CLI 打开隔离工程，再通过 SDK `connect`，避开新版 Node 无法直接 spawn `.bat` 的问题。
每次测试校验独立运行标识，避免误操作同一端口上残留的其他工程。

测试覆盖登录后首页、真实 Listing/Wanted 详情、收藏/足迹、IM 入口和断网恢复，并把机器可读报告和截图保存到 `test-results/release-<UTC 时间>/`；`test-results/e2e-report.json` 指向最近一次结果。
截图与报告只有脚本实际成功执行后才能作为验收证据；脚本存在不代表已通过。
如需不同端口，设置 `WECHAT_AUTO_PORT`。自动化不上传代码、不创建预览二维码、不发布版本、不调用真实云端。

## 审核前检查

- `npm run check`：基础工程检查。
- `npm audit`：包含自动化依赖的漏洞审计。
- `npm run test:e2e`：登录后的模拟器交互与截图检查。
- `npm run release:e2e`：发布门禁；完整 package check 通过后才运行 E2E。
- 在开发者工具切换小屏设备，检查文本、按钮和 TabBar；真机安全区、大字号、读屏及云端接入另行验收。
- 代码实现、模拟器验证、真机验证、Phase Gate 分别记录；未经审核不标记 Issue 完成。
