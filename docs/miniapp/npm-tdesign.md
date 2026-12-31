# 小程序 npm 与 contracts 同步

`WAPP/` **必须用 npm**，不要 pnpm。pnpm 的 symlink 会导致微信「构建 npm」失败。

`miniprogram_npm/` 已 gitignore。clone、换到改过 `WAPP/` 的分支、或改了 `packages/contracts` 之后，先：

```bash
cd WAPP && npm ci
```

`postinstall` 会把 `@dormdeal/contracts` + Zod 打进 `miniprogram_npm/@dormdeal/contracts/index.js`。不要把这份目录提交进 git。不要再安装 TDesign。

## 白屏 / 找不到 npm 包

`app.ts` 启动就会 import `@dormdeal/contracts`。缺这个文件时，开发者工具编译失败，模拟器白屏：

- `WAPP/miniprogram_npm/@dormdeal/contracts/index.js`

这不是页面布局问题。先 `npm ci` 再编译。

## usingComponents

图标和按钮是仓库内组件，不是 npm 包：

```json
"icon": "/components/icon/index",
"dd-button": "/components/button/index"
```

`dd-button` 这个标签是为了避免覆盖微信原生 `button`。

本仓库：`WAPP/package.json` 的 `postinstall` / `npm run build:npm` 运行 `scripts/sync-miniprogram-npm.mjs`，只打包 contracts。

`project.config.json`：

```json
"packNpmManually": true,
"packNpmRelationList": [
  { "packageJsonPath": "./package.json", "miniprogramNpmDistDir": "./" }
]
```

`miniprogram_npm/` 已 gitignore，本地生成即可。
