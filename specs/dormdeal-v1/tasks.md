# DormDeal v1 实施计划

> 状态：**产品已冻结**；2026-09-10 调整：阶段 0 未完全退出期间，阶段 1 中不依赖 AppID、真机或 IM 应用的工程底座可并行开工；其余工作继续等待对应探针。
> 日期：2026-09-09
> 关联文档：[需求与验收基线](./requirements.md) · [详细架构设计](./design.md)

## 1. 执行原则

- 技术探针优先；阶段 0 未完全退出期间，只允许并行实施阶段 1 中不依赖 AppID、真机或 IM 应用的工程底座；
- 先准备后端资源、migration、Bucket 和权限，再实现依赖它们的前端；
- 每个任务都应形成可独立审查的变更，并关联需求编号；
- 每个阶段必须通过退出条件后才能进入下一阶段；
- 阶段 1 的并行例外不等于阶段 0 已退出：阶段 2 不得提前开始，阶段 1 的真机身份、上传和 IM 验收也不得跳过；
- migration、API contract、状态机和事件 Schema 都要版本化；
- 不使用 `any`、`@ts-ignore`、空 catch 或删除失败测试来换取通过；
- 每个用户可见流程都必须在真实小程序/浏览器与真实 CloudBase 环境中验证；
- 本计划完成不等于授权部署，生产变更仍需单独确认目标环境和发布窗口。

## 2. 团队与排期假设

以下排期基于 2 名全职工程师、1 名兼职产品/设计、1 名兼职测试/运营。单人实现按 1.8–2.3 倍日历时间估算。

| 阶段 | 建议周期 | 主交付 |
|---|---:|---|
| 0 技术探针与决策 | 0.5 周已完成 + 下周真机补测 | 身份负例、MySQL、COS 服务端、AI；真机/IM 等 AppID |
| 1 工程与数据底座 | 1.5 周 | Monorepo、SQL、BFF、CI、权限（**现可开工**） |
| 2 商品发布闭环 | 2 周 | 图片、AI 草稿、审核、商品流/详情 |
| 3 求购与匹配 | 1.5 周 | Wanted、搜索、双向匹配、推荐 |
| 4 信任、IM 与交易 | 2 周 | 校园认证、聊天、出价、线下成交 |
| 5 管理后台与治理 | 1.5 周 | 审核、举报、RBAC、审计、运维 |
| 6 试点发布 | 1 周 | 性能、安全、恢复、灰度与验收 |

总计约 10.5 周。MVP 直接付款，不包含微信支付进件；后续平台代收单独立项，经 `PaymentProvider` 切换。

## 3. 里程碑总览

```mermaid
flowchart LR
    M0[0 技术探针] --> M1[1 工程底座]
    M1 --> M2[2 商品闭环]
    M2 --> M3[3 求购匹配]
    M2 --> M4[4 信任与 IM]
    M3 --> M4
    M4 --> M5[5 后台治理]
    M5 --> M6[6 试点发布]
```

## 4. 阶段 0 技术探针与架构确认

### 0.1 确认产品与环境

- [x] 确认试点学校、校区、目标用户规模和校园认证 Provider。
- [x] 确认五栏导航和联系方式策略（MVP 接受出价后交换；后续代收后冻结才交换）。
- [x] 把 `dormdeal-example-env` 定义为 staging，生产另建。见 [ADR-012](../../docs/adr/0012-environments.md)、[ADR-016](../../docs/adr/0016-mysql-business-db.md)。
- [x] 只读核实 EnvId、Region、RuntimeMode=nosql、MySQL READY、无 PostgreSQL、Storage、套餐（2026-09-09）。证据见 `docs/probes/phase-0.md`。
- [x] 环境用途原则见 [ADR-012](../../docs/adr/0012-environments.md)（staging ≠ prod；显式传 EnvId）。
- _Requirements: R1, R2, R8, R12, R16_

**验收：** 产品假设有书面确认；所有命令和配置显式使用 EnvId；未发生建表或部署副作用。

### 0.2 验证微信身份到 MySQL 的最小链路

- [x] 创建最小 Event Function POC，从 `cloud.getWXContext()` 读取 OpenID，但只返回哈希摘要。（`probe-identity` 已部署；无 AppID 时控制台负例 `no_openid`）
- [x] 在测试表创建临时 identity 表，通过服务端安全访问写入和读取。（MySQL `probe_identities`，ADMINONLY；冒烟行 `prb_smoke`）
- [ ] 使用两个真实微信账号验证同身份稳定映射、不同身份隔离和重复调用幂等。（等下周绑 AppID）
- [x] 验证云函数能用 SDK 读取 MySQL（`probe-mysql` SELECT `prb_smoke` 成功；HMAC 写入等 AppID）。
- [x] 根据现有证据完成 ADR-001：BFF-only（真机两账号待补）。
- [ ] 删除 POC 临时表和函数，或明确纳入正式 migration。
- _Requirements: R1, R12, R15_

**验收：** 两账号测试记录包含 request ID、MySQL 行和越权失败证据；业务设计不再依赖未验证的 token 字段。

### 0.3 验证传统云存储小程序上传

- [x] 配置云存储安全规则：路径、owner、MIME 和大小限制。（桶已 **ADMINONLY**；路径约定见 ADR-007；真机 CUSTOM 等 AppID）
- [x] 验证服务端上传与临时 URL（MCP PNG + `probe-storage` 函数；匿名直链 403）。
- [ ] 用真实小程序从相册/相机上传 jpeg、png、webp，并验证失败 MIME、超限、过期 token 和跨用户路径。
- [x] 验证完成回执可读取对象 metadata，并能清理对象而不留孤儿记录。
- [x] 正式实现选型写入 [ADR-007](../../docs/adr/0007-traditional-cos.md)（传统 COS + 服务端写；小程序直传待补）。
- _Requirements: R3, R12, R15_

**验收：** 有一条成功、四条预期失败和一次清理的可重复测试；正式实现选型写入 ADR。

### 0.4 验证 AI 能力与预算

- [x] 检查**本账号 staging** 的 Token/资源点计费资格。（`DescribeEnvPostpayPackage` 仍空；个人版 credits 已能跑 `hy3`）
- [x] 查询本账号已启用 Group/Model 和托管模型实时目录，不硬编码旧模型名。（`cloudbase` 组已启用 `hy3`）
- [x] 向用户展示过候选模型单价、上下文和多模态能力。（`hy3` 输入 1 / 输出 4 每百万 tokens；`hy3-preview` 已下线公告）
- [x] 在本账号验证 `@cloudbase/node-sdk` 文本调用路径。（`hy3` 冒烟成功，RequestId `EXAMPLE_REQUEST_ID`）
- [ ] 用 30–50 条商品样本跑提取，记录字段准确率、P95、token 和单次成本。（移到阶段 2）
- [x] 设计手工编辑降级：发布不依赖 AI job；开关待阶段 2 落地。
- _Requirements: R3, R4, R6, R13, R16_

**验收：** 模型、价格、SDK、Schema、延迟和降级都有证据；未将模型密钥写入仓库。

### 0.5 验证腾讯云 IM

- [x] 确认 IM 应用、套餐、TUIKit 小程序兼容性和隐私条款。（文档调查完成；体验版应用尚未创建）
- [x] 设计平台 ID 到合法 32 字节 IM UserID 的确定性转换。（拟用 `usr_`+ULID，30 字节）
- [ ] 用两个测试账号验证服务端 UserSig、登录、C2C 文本/图片、商品卡片和过期刷新。
- [ ] 验证客户端包中不存在 SecretKey。
- [ ] 完成 ADR-005，记录是否需要消息回调和内容审核。
- _Requirements: R8, R12_

**阶段 0 退出条件：** 5 个 POC 均有成功/失败证据；所有关键未知项变成 ADR；产品确认 `requirements.md` 与 `design.md`。

## 5. 阶段 1 工程与数据底座

### 1.1 初始化 Monorepo

- [x] 创建 pnpm workspace、根 package scripts、TypeScript 基础配置和 Node 版本约束。
- [x] 创建 `apps/miniapp`、`apps/admin-web`、5 个函数和共享 packages 骨架。
- [x] 配置绝对清晰的依赖方向，加入循环依赖检查。
- [x] 创建 `.env.example`，只列变量名和用途，不放真实值。
- [x] 设置 lint、format、commit 检查、测试和构建命令。
- [x] 把测试/演示页面排除生产小程序路由和上传包。
- _Requirements: R12, R13, R14_

### 1.2 建立 Contract 与错误模型

- [x] 定义 Event Function request/response envelope。
- [x] 定义 Admin REST error body、分页 cursor 和过滤白名单。
- [x] 定义稳定错误码及用户文案映射。
- [x] 定义 Domain Event 公共字段与 schema version。
- [x] 为所有 contract 建运行时 Schema、TypeScript 类型和 fixture。
- [x] 加入向后兼容 contract tests。
- _Requirements: R1–R13_

### 1.3 创建 SQL 基线

- [x] 只读检查现有 MySQL schema、表、索引和表级权限。
- [x] 在 `cloudbase/mysql/` 创建第一版版本化 SQL，不使用根 `migrations/`。
- [x] 创建身份、学校、类目、商品、求购、AI、匹配、互动、交易、通知、治理和 Outbox 表；每张表含 `_openid`。
- [x] 创建 CHECK、FK、UNIQUE 和游标/硬过滤索引。
- [x] 创建状态历史和 append-only 审计保护。
- [x] 创建向后兼容 rollback/forward-fix 说明。
- [x] 在 staging 应用后重新读取每张表的实际列、类型、索引和权限。
- _Requirements: R1–R15_

### 1.4 建立数据库权限与事务入口

- [x] 业务表默认 ADMINONLY；客户端不直连 MySQL。
- [x] 不为小程序配置表级公开读写。
- [x] 建立 `admin_accounts` 与 CloudBase Auth `sub` 映射。
- [x] 实现 `accept_offer`、`cancel_deal`、`confirm_deal_completion` 等 BFF 内事务骨架。
- [x] 为状态和版本冲突返回明确错误。
- [ ] 用两名普通用户、审核员、管理员验证权限矩阵。
- _Requirements: R8, R9, R11, R12, R15_

### 1.5 实现统一 BFF 基础

- [x] 创建 `miniapp-api` router、Schema 校验、身份解析、中间件和错误映射。
- [x] 创建 `admin-api` 路由、Auth session 验证、RBAC 与 school scope。
- [x] 实现统一 `request_id`、结构化日志、超时和响应脱敏。
- [x] 实现 `idempotency_keys` 中间件和请求 hash 冲突检测。
- [x] 实现 Policy Engine：账户、校园、角色、学校、资源、状态、频率。
- [x] 确保任何 handler 都不返回 event/context/headers/env。
- _Requirements: R1, R2, R11, R12, R13_

### 1.6 实现 jobs 与 Outbox

- [x] 定义 job/outbox repository、领取租约、重试退避和死信。
- [x] 实现 worker action dispatcher 和 consumer 幂等记录。
- [x] 配置 cron 的 7 段表达式并让 handler 自身保持幂等。
- [x] 实现过期锁回收、最老任务年龄和积压告警。
- [x] 编写 worker 与 cron 同时领取同一事件的并发测试。
- _Requirements: R3, R4, R6, R10, R13_

### 1.7 CI 与基础可观测性

- [x] 配置 typecheck、lint、unit、contract、migration、build 和 secret scan。
- [x] 建立统一 metrics 名称与 dashboard skeleton。
- [ ] 配置错误率、死信、AI 费用和安全事件告警。
- [x] 创建发布、回滚、数据修复和凭证轮换 Runbook。
- _Requirements: R12–R15_

**阶段 1 退出条件：** 空业务骨架可部署到 staging；两用户越权测试通过；migration 可重复；幂等和 Outbox 并发测试通过；CI 全绿。

## 6. 阶段 2 商品发布闭环

### 2.1 Miniapp App Shell 与设计 Token

- [ ] 实现 `app.ts` 最小初始化，不承载聊天或全量业务缓存。
- [ ] 建立 `Noto Sans SC`/`IBM Plex Sans` 字体策略、颜色、间距、圆角、线条、动画和图标 token。
- [ ] 实现五栏自定义 TabBar、状态栏和安全区适配。
- [ ] 建立 API client、session store、错误提示和离线状态。
- [ ] 完成颜色、字体、图标、布局和可访问性自审。
- _Requirements: R1, R5, R14_

### 2.2 用户启动与档案

- [ ] 实现 `session.bootstrap` 的 identity lookup/create transaction。
- [ ] 实现 SessionView 缓存和恢复，不缓存原始身份信息。
- [ ] 实现个人公开档案读取与本人可编辑字段更新。
- [ ] 处理账户 blocked、deleted 和身份映射冲突。
- [ ] 用两个微信账号验证稳定身份和隔离。
- _Requirements: R1, R12_

### 2.3 商品草稿

- [ ] 实现 `listing.draft.create/get/update`。
- [ ] 实现草稿版本号、自动保存、冲突提示和本地恢复。
- [ ] 实现图片选择、压缩、排序、预览、删除和上传进度。
- [ ] 实现上传会话、对象完成校验和草稿媒体关联。
- [ ] 实现未绑定媒体和过期草稿清理。
- _Requirements: R3, R13, R15_

### 2.4 AI 商品提取

- [ ] 定义 `ListingExtractionResult v1` JSON Schema。
- [ ] 实现 `listing.aiExtract.request` 与去重 `ai_job`。
- [ ] 实现 worker 的多模态 Provider Adapter、超时、重试和使用量记录。
- [ ] 实现字段级 confidence、evidence 和 warnings。
- [ ] 实现 AI 处理中、成功、低置信、失败、额度不可用 UI。
- [ ] 实现完全手工编辑降级。
- [ ] 建立固定样本回归和字段采纳埋点。
- _Requirements: R3, R12–R14_

### 2.5 发布与内容安全

- [ ] 实现发布前领域校验：身份、必填、金额、类目、媒体归属、版本。
- [ ] 实现 text/image moderation Adapter 和标准化结果。
- [ ] 通过 Outbox 触发审核；通过后原子激活并写状态历史。
- [ ] 将已通过媒体移动到 public Bucket；失败时保持不可见并可重试。
- [ ] 实现 `needs_edit`、`manual_review`、`blocked` 的用户反馈。
- [ ] 验证重复发布、发布时删除草稿和审核重复回调。
- _Requirements: R3, R11–R13, R15_

### 2.6 商品首页、搜索与详情

- [ ] 实现首页 AI 意图区、为你匹配占位、最新商品和分类入口。
- [ ] 实现 `(published_at,id)` 稳定游标分页和下拉刷新。
- [ ] 实现关键词、类目、价格、校区、成色、时间过滤。
- [ ] 实现商品详情的图库、价格、成色、校区、卖家可信标识和状态。
- [ ] 实现 owner 视图、下架、分享和 unavailable 页面。
- [ ] 实现骨架、空态、部分失败、离线和重试。
- [ ] 在普通 4G 仿真下验证首屏和 API P95 目标。
- _Requirements: R5, R14_

**阶段 2 退出条件：** 真实账号从拍照到 active 商品全链路通过；AI 关闭仍可发布；违规内容不会公开；图片无孤儿；首页/详情性能达标。

## 7. 阶段 3 求购、搜索与匹配

### 3.1 求购编辑与发布

- [ ] 定义 `WantedExtractionResult v1` 和硬/软约束模型。
- [ ] 实现自然语言解析 job、字段确认、手工编辑和失败降级。
- [ ] 实现 `wanted.create/update/get/mine/close`。
- [ ] 实现 7/14/30 天有效期与自动过期。
- [ ] 实现求购列表、详情、我的求购和状态 UI。
- _Requirements: R4, R5, R13_

### 3.2 Hard Filter 与候选生成

- [ ] 实现学校、状态、类目、价格、校区、屏蔽和自己商品过滤。
- [ ] 建立类目兼容映射和属性 operator 解释器。
- [ ] 设置候选上限、查询超时和截断率指标。
- [ ] 使用 EXPLAIN 验证核心组合索引。
- [ ] 构造边界样本：空候选、大候选、价格边界、类目兼容、过期内容。
- _Requirements: R6, R14, R15_

### 3.3 相似度与排序

- [ ] 实现词法、属性、价格、位置、新鲜度、卖家可信度和偏好子分。
- [ ] 实现 MVP 内存 cosine，并校验 embedding dimension/content hash。
- [ ] 实现 versioned ranking config 和 deterministic tie-breaker。
- [ ] 保存 score breakdown、algorithm version 和用户可读理由。
- [ ] 当 embedding 不可用时自动退化且记录 degraded reason。
- [ ] 用标注数据计算 Precision@5、Recall@20、NDCG@10。
- _Requirements: R6, R13, R16_

### 3.4 双向触发与去重通知

- [ ] 消费 `listing.activated` 查找 Wanted。
- [ ] 消费 `wanted.activated` 查找 Listing。
- [ ] 实现 `(wanted,listing,algorithm_version)` 唯一约束。
- [ ] 实现 match threshold、隐藏、联系和转化状态。
- [ ] 生成站内通知 Outbox，验证重试不重复。
- [ ] 用 cron 重扫遗漏事件，但不全表高频扫描。
- _Requirements: R6, R10, R13_

### 3.5 收藏、足迹与行为

- [ ] 实现 favorites 关系表 upsert/delete 和列表。
- [ ] 实现 view_history 去重更新和按日展示。
- [ ] 实现 interactions 异步写与事件字段白名单。
- [ ] 实现清除足迹和关闭个性化推荐。
- [ ] 验证用户只能访问和删除自己的私有关系。
- _Requirements: R7, R12, R14_

**阶段 3 退出条件：** 新商品和新求购都能触发匹配；重复处理不重复通知；匹配理由可解释；embedding 关闭时功能仍可用；收藏/足迹无嵌套数组。

## 8. 阶段 4 校园信任、IM 与线下交易

### 4.1 校园认证 Provider 框架

- [ ] 定义西电 IDS Provider：`campus.ids.start` / HTTP 回调验票 / 解绑再登 IDS。
- [ ] 信推办未批前启用 mock Adapter；姓名属性未批不得当成功绑定。
- [ ] 实现一对一绑定、ticket 一次性、state 防伪、学号或工号 HMAC、姓名密文。
- [ ] 解绑后禁发布与出价，下架无进行中 Deal 的帖，保留 IM 与进行中 Deal。
- [ ] 确保客户端不回传学号、工号、姓名；管理端解密写 audit。
- [ ] 禁止小程序 web-view 直开 IDS；认证走外置/微信内置浏览器 H5。
- _Requirements: R2, R12, R15_

### 4.2 TUIKit 与 UserSig

- [ ] 集成小程序 TUIKit，保持 SDK 初始化与业务页面解耦。
- [ ] 实现 `im.userSig.issue`，校验账户和校园身份。
- [ ] 实现签名过期刷新、网络重连和登出清理。
- [ ] 实现会话列表未读状态，不在 `app.ts` 保存全量消息。
- [ ] 实现商品/匹配上下文卡片和用户公开资料同步。
- [ ] 实现拉黑、举报和自聊阻止。
- [ ] 构建产物扫描 SecretKey。
- _Requirements: R8, R12, R14_

### 4.3 Offer 状态机

- [ ] 实现创建出价、还价、接受、拒绝、撤回和过期。
- [ ] 为所有命令加入 owner/participant/state/version 校验。
- [ ] 用 MySQL 事务原子处理接受出价和商品保留。
- [ ] 实现 Offer Custom Message 投影，先提交业务再显示结果。
- [ ] 验证两个买家并发接受时最多一条成功。
- _Requirements: R8, R9, R12, R15_

### 4.4 Deal 状态机与双方确认

- [ ] 实现 agreed price、meeting time/place 和参与方视图。
- [ ] 实现 accepted、reserved、meeting、completed、cancelled、disputed、expired。
- [ ] 实现双方完成确认和取消释放商品事务。
- [ ] 实现不可变 `deal_events` 时间线。
- [ ] 实现争议冻结和管理员案件入口。
- [ ] 明确所有页面“不处理付款，只记录线下面交”。
- _Requirements: R9, R11, R16_

### 4.5 通知

- [ ] 实现站内通知列表、未读和批量已读。
- [ ] 实现 match、offer、deal、verification、moderation 通知模板。
- [ ] 实现微信订阅消息授权状态与 delivery Adapter。
- [ ] 实现 channel 级 dedupe、重试和 dead letter。
- [ ] 验证无订阅授权时站内闭环完整。
- _Requirements: R10, R13_

**阶段 4 退出条件：** 两个真实账号完成“认证→匹配→聊天→出价→保留→双方确认”；SecretKey 不在客户端；并发接受安全；认证材料按策略清理。

## 9. 阶段 5 管理后台与治理

### 5.1 Admin App Shell 与认证

- [ ] 创建 React/Vite/TypeScript 后台和设计 token。
- [ ] 配置 CloudBase Auth 登录，只允许预置内部账号。
- [ ] 使用 `auth.getSession()` 验证真实 session，不以 `getUser()` 作为登录证明。
- [ ] 实现 route guard、RBAC、school scope 和 session 过期处理。
- [ ] 完成 reviewer/moderator/school_admin/platform_admin 两两越权测试。
- _Requirements: R11, R12, R14_

### 5.2 内容与身份审核

- [ ] 实现内容审核队列、详情、自动结果、媒体和历史。
- [ ] 实现校园身份审核队列和私有材料短期访问。
- [ ] 所有决定要求 reason，并写 audit + domain event。
- [ ] 实现重复决定幂等和已变更状态冲突提示。
- [ ] 实现下架、恢复、请求修改和封禁的明确边界。
- _Requirements: R2, R3, R11, R12_

### 5.3 举报、争议与用户治理

- [ ] 实现举报去重、分配、处理和申诉信息。
- [ ] 实现 Deal dispute 案件时间线。
- [ ] 实现用户警告、限制、封禁和恢复。
- [ ] 实现高风险操作二次确认和可选双人复核。
- [ ] 审核页面不直接展示非必要 PII。
- _Requirements: R9, R11, R12_

### 5.4 运营与系统管理

- [ ] 实现学校、校区、类目和属性定义管理。
- [ ] 实现 Provider 状态、Feature Flag 和匹配阈值管理。
- [ ] 实现 job/outbox/dead-letter 查询与受控重试。
- [ ] 实现 AI 成本、失败率、匹配漏斗和审核积压 dashboard。
- [ ] 实现 audit log 筛选和导出权限。
- _Requirements: R6, R11, R13, R16_

### 5.5 数据生命周期与 Runbook

- [ ] 实现草稿、过期 Wanted、认证材料、孤儿媒体和幂等键清理。
- [ ] 实现用户注销的停权、匿名化和保留规则。
- [ ] 完成备份检查、恢复演练和数据一致性校验脚本。
- [ ] 演练 AI、IM、Storage、MySQL 和校园 Provider 各自故障。
- [ ] 更新事故响应、凭证轮换、死信处理和数据修复 Runbook。
- _Requirements: R12, R13, R15_

**阶段 5 退出条件：** 后台权限矩阵通过；所有管理写都有审计；举报/争议可闭环；完成一次恢复和外部服务故障演练。

## 10. 阶段 6 试点发布

### 6.1 安全与隐私验收

- [ ] 完成双用户、跨学校、跨角色、资源 ID 猜测、重放和状态绕过测试。
- [ ] 扫描仓库、函数包、小程序包和 admin build 中的秘密。
- [ ] 验证日志脱敏、短期签名 URL、认证材料访问和删除。
- [ ] 验证速率限制、图片炸弹/伪 MIME、超大 Prompt 和 AI 滥用保护。
- [ ] 关闭调试接口、测试路由和不必要公开 Gateway。
- _Requirements: R12–R15_

### 6.2 性能与可靠性

- [ ] 在目标试点容量下压测公开读、发布、匹配和通知。
- [ ] 记录首页首屏、API P95、AI P95、匹配耗时和队列年龄。
- [ ] 验证冷启动、超时、重试、降级和 kill switch。
- [ ] 验证定时任务重复触发没有重复副作用。
- [ ] 验证 DB 索引、慢查询和函数资源配置。
- _Requirements: R13, R14_

### 6.3 发布流程

- [ ] 冻结 contract 和 migration 版本。
- [ ] 备份并在 staging 执行完整 CD 顺序。
- [ ] 上传小程序体验版，完成真实账号冒烟。
- [ ] 发布 admin static hosting，并限制访问域名/账号。
- [ ] 以 Feature Flag 逐步打开认证、AI、匹配、IM 和通知。
- [ ] 完成微信审核材料、隐私说明、用户协议和客服路径。
- [ ] 记录生产 EnvId、migration、函数和小程序版本。
- _Requirements: R11–R16_

### 6.4 试点运营与复盘

- [ ] 建立试点种子商品和求购导入规则，不伪造真实成交。
- [ ] 每日检查 AI 失败、匹配质量、审核积压、举报和死信。
- [ ] 每周复盘发布漏斗、Match→Chat、Chat→Deal 和完成率。
- [ ] 收集 AI 字段修正、错误匹配和未满足搜索，进入标注集。
- [ ] 4 周后根据数据决定 Phase 2，而不是按功能愿望直接扩张。
- _Requirements: R6, R13, R16_

**阶段 6 退出条件：** 生产发布清单签字；安全和恢复通过；核心指标可见；回滚演练成功；试点运营负责人接手。

## 11. 横向测试用例矩阵

| 流程 | 正常 | 边界 | 越权 | 重试/并发 | 外部失败 |
|---|---|---|---|---|---|
| 身份启动 | 首次/再次进入 | 封禁、映射冲突 | 伪造 user ID | 重复 bootstrap | MySQL 不可用 |
| 图片上传 | 合法图片 | 超限、过期、删除中 | 跨用户路径 | 重复 complete | Storage 超时 |
| AI 提取 | 高置信结果 | 低置信、空字段 | 读取他人 job | 相同 input_hash | 模型限流/欠费 |
| 商品发布 | 审核通过 | 草稿版本冲突 | 发布他人草稿 | 重复 publish | 审核超时 |
| 求购 | 正常发布 | 过期/价格边界 | 修改他人 Wanted | 重复 create | AI 解析失败 |
| 匹配 | 双向生成 | 空/超大候选 | 跨校数据 | 重复事件 | embedding 失败 |
| IM | 双账号聊天 | 签名过期 | 伪造 UserID | 重连 | IM 不可用 |
| Offer/Deal | 接受到完成 | 取消/争议/过期 | 非参与者操作 | 两买家并发 | 通知失败 |
| 审核 | 通过/驳回 | 已处理案件 | reviewer 越权 | 重复决定 | 媒体 URL 失效 |

## 12. Definition of Done

一个任务只有同时满足以下条件才可勾选：

- 需求与设计链接明确；
- 实现无未解释的 TODO、假数据或占位成功路径；
- 类型、lint、单元、集成和相关 E2E 通过；
- 权限、错误、空态、加载、离线和重试已处理；
- 指标、日志和审计满足该任务风险；
- 在目标 CloudBase 环境完成真实回读/调用验证；
- 文档、migration、配置示例和 Runbook 同步更新；
- 变更通过代码审查和 CloudBase 项目审查；
- 任何未验证层都在交付说明中明确列出，不能以“应该可用”结案。

## 13. Phase 2 与 Phase 3 入口条件

### Phase 2 候选

- 同库或独立向量检索；
- 行为推荐和更完整的 Match Watch；
- AI 价格建议、验货助手和更丰富解释；
- 多学校 Provider 自动化；
- 更完整的通知策略与运营实验。

只有满足以下至少一项才启动向量检索改造：Hard Filter 后 P95 候选超过 500、单次内存 cosine P95 超过 300ms、活跃实体达到数万级或离线 Recall 明显受限。本环境没有 pgvector；优先评估 MySQL 侧方案或独立 VectorDB。

### Phase 3 候选（平台代收切换）

- 非个人主体 + 微信支付商户号进件后，把 `DirectPay` Adapter 换成平台代收；
- 冻结成功后才交换联系方式；退款改为支付 API 划拨；
- 担保、分账、通道费与抽佣在此阶段一并评审。

入口条件是主体与商户号就绪。只通过 `PaymentProvider` 切换，不能改写 Listing/Offer/Deal 的核心领域边界。见 [ADR-006](../../docs/adr/0006-mvp-platform-escrow.md)。
