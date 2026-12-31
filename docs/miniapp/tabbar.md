# tabBar 与图标

依据：[微信 tabBar 配置](https://developers.weixin.qq.com/miniprogram/dev/reference/configuration/app.html#tabBar)、[自定义 tabBar](https://developers.weixin.qq.com/miniprogram/dev/framework/ability/custom-tabbar.html)、CloudBase `miniprogram-development` skill。

## 结论（本项目）

**使用自定义 tabBar + 自研 `components/icon`（Lucide 描边 path → SVG data URI）。** 不要给原生 `tabBar` 配置手写/脚本生成的 PNG。不要再引入 TDesign / Vant / WeUI 图标字体。

原因：

- 原生 `iconPath` 必须是工程内真实图片：建议 **81×81 PNG**，单张 **≤ 40KB**，禁止网络图和 base64
- 脚本生成的极小 PNG（纯色块、异常压缩）在开发者工具里经常显示为破图占位，即使 `file` 判定是合法 PNG
- `ignoreUploadUnusedFiles: true` 时，只写在 `app.json`、从未被 WXML/JS 引用的资源可能被裁掉
- WXML 没有 `<svg>`；把 Lucide path 拼进 `data:image/svg+xml` 喂给 `<image>`，可选中着色为 `accent`

## 实现位置

- `WAPP/app.json`：`"tabBar": { "custom": true, "list": [...] }`，list 只保留 `pagePath` + `text`
- `WAPP/custom-tab-bar/`：官方约定目录名，不可改；三栏（首页 / 消息 / 我的）+ 安全区。发布不占 Tab，首页用 `components/fab-dial` 右下角展开「发布商品 / 发布求购」
- `WAPP/design/icons.ts`：语义名与 Lucide path；`stroke-width: 1.5`
- 每个 tab 页 `onShow` 调用 `utils/sync-tab.ts` 同步选中项（每个页面的自定义 tabBar 是不同实例）

## 若以后必须用原生图标

1. 用设计导出的真实 PNG（画板导出，不要 Node 拼 IHDR）
2. 路径相对小程序根，例如 `assets/tab-home.png`，不要网图
3. `project.config.json` 里 `ignoreUploadUnusedFiles` 保持 `false`
4. 改完后在开发者工具清缓存并编译
