# DormDeal 部署与回滚

目标环境：**staging** EnvId `dormdeal-example-env`（上海，个人版）。生产是另一套环境，禁止把 staging 当生产。

## 禁止事项

- **禁止** `tcb deploy` 一键全量。
- **禁止** 把 HMAC / IM SecretKey / 腾讯云密钥写入 git、聊天或函数日志。
- **禁止** 改探针函数为生产 BFF；`probe_*` 保留。
- 函数目录单独上传，不能依赖 `../../packages` 或仓库的 `node_modules`。先 `pnpm build:functions` 生成 `dist/cloudfunctions/<name>/`；`index.js` 外置的 SDK 必须随生产依赖一起上传。

## 按函数部署

本地：

```bash
pnpm install --frozen-lockfile
pnpm test
pnpm build:functions
```

构建从 `pnpm install --frozen-lockfile` 后已安装的依赖图复制生产依赖及传递依赖，保留多版本与可解析的 peer / optional 依赖，生成不依赖 pnpm symlink 的独立 `node_modules`；不访问注册表、不执行安装脚本，只保留 `index.js`、`package.json`、`node_modules/`。随后复制到仓库外临时目录，在清除开发环境变量的 Node 子进程中加载两个 SDK 与 `index.main`，不调用云 action。缺依赖、缺传递依赖或缺 handler 都会失败并删除不可发布的产物。CI 的 `pnpm build:functions` 自动执行此门禁；它证明本地产物可加载，不证明 CloudBase 部署成功。

正式函数 CLI 部署必须从产物配置目录运行（`dist/cloudbaserc.json` 由构建生成，保留同一 staging EnvId，排除探针）：

```bash
(cd dist && tcb fn deploy miniapp-api)
```

只部署本次受影响的函数，不要全量部署。上传工具必须包含完整 `node_modules/`（含传递依赖），不能按源码默认忽略它。若上传器会重打包或排除依赖，先检查实际上传归档；不得把本地包校验当作远端依赖安装成功。归档前可再次运行 `node scripts/validate-function-artifact.mjs dist/cloudfunctions/miniapp-api`。

用 CloudBase MCP `manageFunctions`：

- 正式函数的 `functionRootPath` 必须是本次成功构建的 **`dist/cloudfunctions` 绝对路径**（产物根），不要传到函数子目录或仓库根。旧的源码 `cloudfunctions` 根仅用于探针，不再作为正式函数上传包。
- Event 函数：`miniapp-api`、`admin-api`、`worker`、`cron`、`webhook-ingress`（`Nodejs18.15`，`handler=index.main`）。
- 本环境 zip 部署 `type=HTTP` 会要求 `scf_bootstrap`；阶段 1 五个正式函数均用 Event。`admin-api` / `webhook-ingress` 仍识别 `httpMethod`/`path`，控制台可按 Event 冒烟。
- `cron` 先 `createFunction`，再 `createFunctionTrigger`，7 段 cron：`0 */5 * * * * *`（每 5 分钟回收过期 Outbox 锁）。

回滚：在控制台把该函数切到上一版本，**不要**用全环境回滚。

## 部署后必过的依赖 / release 门禁

1. 记录 SHA、函数版本、上传包摘要、部署时间及依赖安装/上传方式。
2. 在目标 staging 调用 `health.ping`；保存 RequestId 与成功响应。`-504002` / `Cannot find module wx-server-sdk` 是远端产物不完整，**不是**自动化连接故障，不得靠延长 bootstrap timeout 或重试 E2E 掩盖。
3. `health.ping` 通过后，再由真实微信上下文调用 `session.bootstrap`；控制台无 OPENID 的拒绝不能替代真实身份验收。
4. 两项通过后执行完整 `pnpm release:miniapp`，归档本次 `report.json`；自动化工具能连接不等于 bootstrap、页面或完整 E2E 已通过。
5. 继续真机双账号、Storage / IM / 网络恢复矩阵。失败保持门禁未完成，使用上一已知良好函数版本回滚后重新 smoke。

未在云端执行以上步骤时，只能记录“本地产物验证通过，远端待验”，不能宣称 staging 已修复。备份恢复门禁见 [`恢复演练清单`](./recovery-exercise.md)。

## SQL

文件在 `cloudbase/mysql/`。只向前修，见 `FORWARD_FIX.md`。应用后 `SHOW TABLES` 回读。业务表权限 **ADMINONLY**；`probe_identities` 保持现状。

先应用 SQL migration，再部署引用新列的函数。`CLOUDBASE_ENV_ID` 必须在每个正式函数中显式配置，函数代码不会回退到 staging EnvId；生产必须使用独立的生产 EnvId。

周末第一版 staging 给 `miniapp-api` 配 `ENFORCE_CAMPUS=0`，Policy 仍保留发布/出价的 `CAMPUS_REQUIRED`，`deal.transition` 与 IM 不要求校园认证。不要写假 `campus_verifications`。真 IDS 联调见 [`campus-ids.md`](./campus-ids.md)。

## 凭证轮换

轮换时只改云函数环境变量或密钥管理系统中的**变量名对应值**，不要把新值写进仓库：

- `OPENID_HMAC_SECRET`
- `OPENID_HMAC_KEY_VERSION`（默认首版为 `v1`）
- IM SecretKey（未创建前不要配置）
- `CAMPUS_ID_HMAC_SECRET` / `CAMPUS_ID_HMAC_KEY_VERSION`
- `LEGAL_NAME_ENCRYPT_KEY`
- `IDS_CAS_STATE_SECRET` / `IDS_CAS_SERVICE` / `IDS_CAS_LOGIN_URL` / `IDS_CAS_VALIDATE_URL` / `IDS_CAS_LOGOUT_URL`
- `CAMPUS_IDS_H5_BASE_URL`（小程序 `campus.ids.start` 返回的 H5 基址，须 HTTPS）
- 腾讯云 API 密钥（仅 CI/人机登录，不进函数日志）

OpenID HMAC 不允许直接替换后立即删除旧密钥。按以下顺序轮换：

1. HMAC 密钥使用至少 32 字符的随机值。先以当前版本部署并成功调用一次 `session.bootstrap`，确认 `identity_hmac_keys` 已登记该版本的不可逆指纹。
2. 把新密钥和新版本写入 `OPENID_HMAC_SECRET` / `OPENID_HMAC_KEY_VERSION`。
3. 同时把旧密钥和旧版本写入 `OPENID_HMAC_PREVIOUS_SECRET` / `OPENID_HMAC_PREVIOUS_KEY_VERSION`。
4. 部署 `miniapp-api`。函数会先校验新旧密钥指纹；用户再次访问时，映射会从旧 HMAC 原子迁移到当前 HMAC，账号封禁和删除状态保持在原 Profile 上。
5. 查询 `wechat_identities` 按 `openid_hmac_key_version` 的计数。旧版本归零后，才能移除两个 `PREVIOUS` 变量。只要仍有旧版本映射，缺少上一版配置时创建新 Profile 会失败关闭，避免受限账号绕过。

轮换后重新调用 `session.bootstrap`：无 OPENID 应返回 `UNAUTHENTICATED` / `no_openid`；已有被限制账号在新旧密钥重叠窗口内仍应返回 `ACCOUNT_BLOCKED`。
