# campus-ids-h5

西电 IDS 认证中转页。不要放进 `WAPP/`。

正式 HTML 由 `webhook-ingress` 的 `/campus-ids` 路径生成（mock 按钮或 302 到学校 IDS）。本目录是可单独放到静态托管的说明页。

规则：

- 小程序只复制 `campus.ids.start` 返回的 HTTPS 链接
- 用户用微信内置浏览器或系统浏览器打开
- **禁止** 小程序 `<web-view>` 直开 `ids.xidian.edu.cn`
- 回调 `service` 必须与信推办白名单字节级一致；未批前不要猜属性名
