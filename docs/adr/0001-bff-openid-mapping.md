# 小程序身份走 BFF，不直连 MySQL

- 状态：已采纳（2026-09-10，真机两账号待 AppID）
- 证据：`docs/probes/phase-0.md` §0.2

## 决策

1. 可信身份只来自云函数 `cloud.getWXContext().OPENID`。
2. BFF 把 OpenID HMAC 映射为 Profile ID（`usr_`+ULID）。OpenID 不是业务外键中心。
3. 客户端不直连 MySQL；业务表 `ADMINONLY`。
4. 控制台直调必须得到 `no_openid`，不得伪造用户。

## 待补

绑 AppID 后用两个真实微信验证：同身份稳定、异身份隔离、HMAC 写入幂等。
