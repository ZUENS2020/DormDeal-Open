# 微信小程序 Release Gate

适用于 staging 发布、上传体验版和正式版提审。普通 PR 的 Linux CI 不运行微信开发者工具模拟器；发布人必须在 macOS 或 Windows 本机执行本门禁并留存证据。

## 固定目标

- AppID：`touristappid`
- staging CloudBase：`dormdeal-example-env`
- 小程序目录：`WAPP/`
- 门禁命令（仓库根）：`pnpm release:miniapp`
- 等价命令（`WAPP/`）：`npm run release:e2e`

命令先执行 `npm run check`，只有 package check、类型、lint、单元测试全部通过才启动模拟器 E2E。任何一步非零退出都阻止发布清单通过。

## 前置条件

1. 使用仓库要求的 Node.js 22（`node --version` 必须为 `v22.x`），并在 `WAPP/` 完成 `npm ci`。门禁会在启动 DevTools 前校验 Node.js 主版本。
2. 安装并登录微信开发者工具，当前账号可打开 AppID `touristappid`。
3. 在「设置 → 安全设置」开启本地服务端口。
4. staging 的 `miniapp-api` 与本次发布依赖的函数、migration 已部署，且有至少一条公开 Listing 和一条公开 WantedRequest 作为 release seed。
   - 种子必须由**另一个账号**发布：两个广场的 feed 都会排除「运行账号自己发布的内容」（`packages/domain/src/recommendation.ts` 的 seller/buyer 自过滤）。
   - 运行账号不能对种子点过「减少类似内容」（hide 记录 30 天内生效，且当前没有恢复入口）。
5. 运行账号能够完成 `session.bootstrap`。IM 没有会话时允许验证空态；若有会话，脚本会继续打开首条聊天。

若“我的”页显示连接失败且门禁报 `Timed out: authenticated session`，先检查 `miniapp-api` 的真实云调用错误。缺少外部 SDK 也会表现为连接失败；依赖与云端检查见 [`deploy.md`](./deploy.md#部署后必过的依赖--release-门禁)。会话成功后再检查种子可见性。

### Windows

默认自动选择空闲自动化端口；`WECHAT_AUTO_PORT` 可显式固定端口。默认 CLI 路径为 `D:\微信web开发者工具\cli.bat`。安装位置不同时，在同一个 PowerShell 窗口设置：

```powershell
$env:WECHAT_CLI = 'C:\实际路径\cli.bat'
$env:WECHAT_AUTO_PORT = '9420'
pnpm release:miniapp
```

### macOS

默认 CLI 路径为 `/Applications/wechatwebdevtools.app/Contents/MacOS/cli`。安装位置不同时：

```bash
WECHAT_CLI='/实际路径/cli' WECHAT_AUTO_PORT=9420 pnpm release:miniapp
```

仅在专用测试 AppID 上运行时才设置 `WECHAT_TEST_APPID`；staging / 体验版验收不得用测试 AppID 的结果冒充正式 AppID 证据。

## 自动化覆盖

脚本针对当前真实产品路径验证：

- 登录后首页与出售广场；
- 从真实广场进入 Listing 详情；
- 求购广场与 Wanted 详情；
- 收藏、浏览足迹（允许空态）；
- 消息入口，有会话时继续打开首条聊天；
- 首页断网与恢复；
- 首页网络错误及恢复后的重试；
- 小程序 runtime exception 与开发者工具 protocol error 必须均为 0。

不再把五栏 Demo、旧 `/pages/wanted/index` 空壳或本地发布 Demo 当作 release 证据。

## 合成种子与工具版本

当前 macOS 已实测：Node.js 22.23.3、微信开发者工具 2.02.2609231、`@weapp-vite/miniprogram-automator` 1.2.22。Windows 仍需对应机器独立验收。

没有第二个真实微信账号时，可在 staging 使用明确标记且验收后清理的合成 Profile / Listing / Wanted；执行时设置 `WECHAT_RELEASE_SEED_KIND=synthetic`，报告会明确标识。这只验证当前真实登录账号的页面与云接口，不能替代双账号真机验收。

自动化通过 App-Service 调用真实页面 handler，并独立观察导航结果，避免导航销毁 DevTools 对象句柄。异步 handler 错误、runtime exception、protocol error 仍阻止通过。macOS 结束时只关闭本次隔离工程，并检查清理结果；显式附加的已有工程不归脚本关闭。

## 证据

每次运行创建：

```text
WAPP/test-results/release-<UTC 时间>/
├── project/                 # 本次隔离自动化工程
├── report.json              # 机器可读结果
└── 01-*.png ... 10-*.png   # 关键路径截图
WAPP/test-results/e2e-report.json  # 最近一次运行摘要
```

`report.json` 记录 commit SHA、AppID、staging EnvId、检查项、截图、异常、开始/结束时间和限制。`test-results/` 被 git 忽略；发布人应把对应 run 目录归档到团队发布记录，或把 `report.json` 与关键截图附到该次 Linear 发布/Issue。

失败运行同样生成 `status: failed` 报告。不得删除失败记录后手工勾选门禁；修复后重新完整执行。

## Staging / 体验版清单

- [ ] 记录待发布 commit SHA，工作区无意外改动。
- [ ] 根质量门禁通过：`pnpm run ci`。
- [ ] 受影响函数、migration 已按 [`deploy.md`](./deploy.md) 部署并回读。
- [ ] `pnpm release:miniapp` 返回 0。
- [ ] `report.json` 为 `passed`，`exceptions` 与 `protocolErrors` 均为空。
- [ ] Listing、Wanted、收藏/足迹、IM 入口和恢复截图已归档。
- [ ] 在至少一台真机完成 session、CloudBase、图片、IM 双账号 smoke；模拟器结果不能替代此项。
- [ ] 上传体验版后重复关键真实账号 smoke，并记录版本号与时间。
- [ ] 明确上一已知良好版本和回滚负责人。

## 真机 / Provider Smoke Matrix

| 范围       | 最小检查                                            | 证据                     |
| ---------- | --------------------------------------------------- | ------------------------ |
| 微信身份   | 两个账号各自 `session.bootstrap`，Profile 不串号    | 时间、版本、测试账号代号 |
| CloudBase  | 首页、Listing/Wanted 详情和私有列表真实回读         | RequestId 或日志查询窗口 |
| Storage    | Listing 图片与两名用户头像可显示，失败时有 fallback | 真机截图                 |
| Tencent IM | A/B 双账号进入会话、互发一条文本、重进仍可见        | 双端截图与时间           |
| 网络恢复   | 飞行模式后恢复，页面可重试且无重复写                | 录屏或步骤记录           |

涉及函数或数据变更时，回滚、forward-fix 和 smoke 仍以 [`deploy.md`](./deploy.md) 及 `docs/agent-workflows/release-staging.md` 为准。
