# 业务事实库改用 CloudBase MySQL

- 状态：已采纳（2026-09-09）
- 取代：设计表中的 ADR-002（PostgreSQL 唯一业务事实库）

## 背景

staging `dormdeal-example-env` 是个人版 NoSQL 环境，已开通 MySQL（CynosDB 8.0），**没有 PostgreSQL 实例**，也不能就地升成 PG 模式。微信小程序端 `wx.cloud.database()` 只能打文档库；微信云开发给小程序准备的关系库是 MySQL。云函数虽可连 PG，但本环境没有 PG。

## 决策

1. **业务事实库 = CloudBase MySQL**。文档库（NoSQL）不存 Listing / Wanted / Offer / Deal。
2. 小程序 **仍走 BFF**（`miniapp-api`），不从客户端直连 MySQL。
3. 表必须含 `_openid VARCHAR(64) NOT NULL DEFAULT ''`（平台约定）。业务主键仍是 Profile ID（`usr_`+ULID），OpenID 只以 HMAC 存在 `wechat_identities`，不当代外键中心。
4. 客户端对业务表权限默认 **ADMINONLY**；读写只在云函数里用服务端凭证。
5. 跨表状态变更在 BFF/事务 SQL 里完成，不依赖 PG RPC / RLS / `auth.uid()`。
6. 媒体用传统云存储（`EnvInfo.Storages[]` + `wx.cloud.uploadFile`），不用 pgstore。
7. 向量检索仍可后置；不再把 pgvector 当默认下一跳。

## 后果

- GRANT + RLS、`app.rdb()`、pgstore 不再适用于本环境。
- 管理后台 MySQL 同样只经 `admin-api`，不把库账号下发浏览器。
- 阶段 0 探针改为 MySQL 表 + COS 上传 + 云函数 AI。
