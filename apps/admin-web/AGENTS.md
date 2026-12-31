# Admin Web Agent Instructions

本目录是 DormDeal 管理后台。除根 `AGENTS.md` 外，修改这里时遵守本文件。

## 必读

- 完整功能：`../../docs/agent-workflows/feature-delivery.md`
- API/Contract：`../../docs/agent-workflows/contract-change.md`
- 完工检查：`../../docs/agent-workflows/quality-gate.md`

## 约束

- React + Vite + **Ant Design Pro Components**；优先复用 `ProLayout`、`ProTable`、`ModalForm` 等，不自研一套后台壳。
- 管理端只调用 `admin-api`；不直连 MySQL。
- 所有 RBAC / school scope 必须由服务端强制，前端隐藏按钮不是授权。
- 审核、举报、争议、用户治理等动作必须保留稳定 reason / audit / actor 信息，不做无审计的直接状态覆盖。
- 不向浏览器返回 OpenID、Secret、内部连接信息或不必要的 PII。
- 批量操作必须明确选中范围、幂等和失败回执，避免“部分成功但 UI 显示全成功”。

## 验收

运行根目录相关 typecheck/lint/test；涉及管理 API 写操作时同时检查服务端权限和 audit 路径。