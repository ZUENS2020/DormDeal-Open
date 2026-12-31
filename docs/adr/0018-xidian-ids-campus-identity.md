# 西电 IDS 是校园实名的唯一自动因子

- 状态：已采纳（2026-09-15）
- 取代：[ADR-011](./0011-xidian-wechat-student-and-email.md)（校园邮箱认证作废）

## 决策

校园认证的**唯一自动因子**是西电统一身份认证（IDS / CAS）。微信仍是登录账号；IDS 只证明「这个微信绑的是哪位西电师生」。

- 学生用学号，教职工用工号/工资号，两类同等放行，都与微信 **一对一** 绑定。
- 实名（学号或工号 + 姓名）只留服务端：HMAC / 应用层密文。广场、商品、聊天、SessionView、护照卡都不展示学号、工号、姓名。
- 解绑必须再完成一次 IDS 登录，且校园账号与当前绑定一致。
- 解绑后立刻不能发布（含草稿）和出价；未进入进行中 Deal 的出售帖/求购帖下架；聊天与进行中 Deal 保留，`deal.transition` 不再要求校园认证。
- 不上微信学生身份插件。不采集 IDS 密码。不在小程序 web-view 直开 IDS。
- **删除全部校园邮箱认证**（含 `@stu.xidian.edu.cn`）。人工审校园卡默认不做。

信推办未批的 CAS 字段保持留空，见 [`docs/campus/xidian-ids-application.md`](../campus/xidian-ids-application.md)。未批前只允许 mock。姓名属性未批不得上线，禁止用昵称顶替。

## 考虑过的选项

- 只验西电学生邮箱（ADR-011）：无法覆盖教职工，毕业后邮箱不锁定，且产品已要求删除该路径。
- 微信学生身份插件：无学校字段，外校学生可冒充；类目准入不确定。
- 小程序 web-view 打开 IDS：无法在学校域名根路径放置微信校验文件。

## 后果

- 新 action：`campus.ids.start`；HTTP 回调走 `webhook-ingress`，不进小程序 action 列表。
- `campus.verification.create` 的邮箱语义废弃。
- Policy：`CAMPUS_REQUIRED` 覆盖发布与出价，**不含** `deal.transition` / IM。
- 密钥：`CAMPUS_ID_HMAC_SECRET`、`LEGAL_NAME_ENCRYPT_KEY`、`IDS_CAS_*` 只进云函数环境变量。
