# 媒体走传统 COS，客户端默认不能写

- 状态：已采纳（2026-09-10，真机 `wx.cloud.uploadFile` 待 AppID）
- 证据：`docs/probes/phase-0.md` §0.3

## 决策

1. 使用 `EnvInfo.Storages[]` 传统 COS，不用 pgstore。
2. 桶默认 **ADMINONLY**：匿名 CDN 直链 403；上传由云函数 / 管理端完成。
3. 公开商品图后续用签名 URL 或单独放宽前缀，不把整桶改成公有读。
4. 对象路径按 `<profile_id>/<draft_id>/…` 分段，为真机 CUSTOM 规则预留。

## 已验证

服务端可上传 PNG、读 metadata、发临时 URL、删除。小程序相册/相机上传等 AppID。
