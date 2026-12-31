# 西电 IDS 校园认证

申请表与空白项：[`docs/campus/xidian-ids-application.md`](../campus/xidian-ids-application.md)。
决策：[ADR-018](../adr/0018-xidian-ids-campus-identity.md)。

## 部署注意

- 先定稿预发/生产两条 HTTPS `service`，再让学校加白。改一个字符都要重报。
- HTTP 回调走已有函数 `webhook-ingress`（路径含 `campus-ids`）。禁止 `tcb deploy` 全量。
- 小程序 AppID 已绑 CloudBase：`WAPP/app.ts` 必须 `wx.cloud.init`；不要设 `cloudfunctionRoot`。H5 校园认证仍禁止 web-view 直开 IDS。
- `IDS_CAS_*`、`CAMPUS_ID_HMAC_SECRET`、`LEGAL_NAME_ENCRYPT_KEY` 只进云函数环境变量。
- 信推办未批或 `IDS_CAS_ALLOW_MOCK=1` 且验票 URL 为空时才允许 mock ticket。
- 姓名属性未批不得上线；禁止用昵称顶替。
