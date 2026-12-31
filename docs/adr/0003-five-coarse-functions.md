# MVP 使用五个粗粒度函数

不复制参考项目的 40+ 细粒度函数。始终保留：`miniapp-api`、`admin-api`、`worker`、`cron`、`webhook-ingress`。

MVP 直接付款没有微信支付回调，`webhook-ingress` 部署为空壳或健康检查，不接支付。后续平台代收启用时，微信回调只进该 HTTP Function；权威入账以回调加查单为准，不并进 `admin-api`，也不只信小程序前端。
