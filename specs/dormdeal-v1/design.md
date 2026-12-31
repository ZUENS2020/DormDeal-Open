# DormDeal v1 详细项目架构设计

> 状态：**已冻结（产品）**；2026-09-09 **主库修订为 MySQL**（[ADR-016](../../docs/adr/0016-mysql-business-db.md)）。阶段 0 未完全退出期间，允许并行实施阶段 1 中不依赖 AppID、真机或 IM 应用的工程底座。
> 日期：2026-09-09
> 关联文档：[需求与验收基线](./requirements.md) · [实施计划](./tasks.md)

## 1. 结论先行

DormDeal v1 采用“微信原生小程序 + CloudBase MySQL + CloudBase 云函数 + 传统云存储 + 腾讯云 IM + 可替换 AI Provider”的 Serverless 架构。核心不是商品分类，而是 `Listing` 与 `WantedRequest` 两类供需意图，以及围绕它们运行的 Matching Engine。

MVP 明确选择以下架构边界：

1. **客户端**：微信原生小程序 TypeScript；内部管理后台使用 React、TypeScript、Vite。
2. **主库**：CloudBase MySQL，业务表用版本化 SQL；每张表含 `_openid`。见 [ADR-016](../../docs/adr/0016-mysql-business-db.md)。
3. **小程序身份**：`cloud.getWXContext()` 提供可信 OpenID，BFF 将其解析为平台用户 ID；OpenID 不是业务主键。
4. **数据访问**：小程序不直连 MySQL；全部业务写和用户私有读走 `miniapp-api` Event Function。公开读也先走 BFF。
5. **数据库权限**：业务表默认 `ADMINONLY`；服务端用云函数凭证访问。不使用 PG RLS / `auth.uid()`。
6. **事务**：接受出价、保留商品、完成交易等跨表变更在 BFF 内用 MySQL 事务完成，不能靠多次客户端请求拼接。
7. **异步工作**：AI、匹配、通知、内容安全、媒体清理进入 `jobs`/`outbox_events`，由 worker 处理，cron 只做补偿和过期清理。
8. **媒体**：使用传统云存储（`wx.cloud.uploadFile` / 云函数校验）。路径约定仍按 profile/draft/listing 分段。
9. **聊天**：使用腾讯云 IM/TUIKit；UserSig 只在服务端签发。MySQL 只保存会话业务上下文、出价和交易事实，不复制全部聊天消息。
10. **AI**：AI 只生成草稿、语义向量、匹配解释和建议；用户确认与确定性状态机拥有最终决定权。
11. **支付**：MVP **直接付款**；`PaymentProvider` 预留后续 **平台代收**。见 [ADR-006](../../docs/adr/0006-mvp-platform-escrow.md)。
12. **部署单元**：不复制参考项目的 44 个云函数。MVP 使用 5 个粗粒度函数，含支付回调入口。见 [ADR-003](../../docs/adr/0003-five-coarse-functions.md)。

## 2. 输入材料如何影响本设计

### 2.1 三份输入的角色

| 输入 | 主要价值 | 本设计处理 |
|---|---|---|
| [校园 AI 二手交易平台 v0.1](../../Plans/校园%20AI%20二手交易平台完整架构方案%20v0.1.md) | AI 供需意图、Matching、IM、Deal、分期 | 保留产品主轴，替换 MySQL 与模糊权限叙述 |
| [DormDeal 架构审查报告](../../Plans/DormDeal-架构审查报告.md) | 当时建议 PG；现已被 ADR-016 取代 | 历史纠偏基线，实施以本文 + ADR 为准 |
| `vancece/secondHandMiniprogram` | 完整的小程序页面与交易闭环 | 借鉴用户流，拒绝旧数据和安全边界 |

参考仓库基于 2026-09-09 拉取的提交 `35f4840989cf7406f1a4d010b542270440a643f1`，仓库地址为 [vancece/secondHandMiniprogram](https://github.com/vancece/secondHandMiniprogram)。其可借鉴的重点是 5 栏导航、商品瀑布流、分类、搜索、详情、图片发布、收藏、足迹、学生认证、聊天、订单和个人中心组成的完整闭环。

### 2.2 参考项目采用与拒绝矩阵

| 参考能力 | 采用方式 | 不照搬的部分 |
|---|---|---|
| 首页商品流 | 保留瀑布流/分区加载，但首屏改为 AI 意图入口 | 不以“热门/便宜”作为唯一推荐逻辑 |
| 五栏导航 | 调整为：首页、求购、发布、消息、我的 | 分类不再占一级 Tab |
| 图片发布 | 保留拍照、相册、压缩、预览、删除 | 改为草稿、签名上传、AI 提取、确认、审核 |
| 搜索与分类 | 保留快速入口与筛选 | 不用全量正则扫描和一次性读取全部结果 |
| 商品详情 | 保留图库、卖家、收藏、分享、留言入口 | 不直接公开手机号和微信号 |
| 收藏与足迹 | 保留产品能力 | 改为关系表，不在用户文档嵌入无限数组 |
| 学生认证 | 保留认证状态和人工审核能力 | 不默认采集身份证号明文；材料私有且定期删除 |
| 实时聊天 | 保留会话、未读、商品上下文和表情体验 | 不使用数据库 Watch 自建 IM，不在 `app.js` 维护全量聊天缓存 |
| 订单 | 保留买卖双方视图与面交约定 | 改为受约束的 Offer/Deal 状态机和原子事务 |
| 云函数 | 保留 Serverless | 不采用“一动作一函数”的 40+ 部署单元 |
| 用户标识 | 只把 OpenID 当可信入口身份 | 不使用 OpenID 作为商品、订单、聊天外键 |
| 数据模型 | 吸收业务字段和页面需求 | 不使用嵌套评论、冗余联系人、魔法数字状态 |

### 2.3 参考项目暴露出的工程风险

- `app.js` 超过 500 行并同时负责身份、缓存、聊天 Watch 和页面刷新，导致启动竞态与全局耦合；
- 首页、详情和聊天页面单文件过大，页面层直接承载数据编排和状态逻辑；
- 用户文档存收藏、商品 ID、讨论 ID 和通知数组，会持续增长并造成并发覆盖；
- 商品、订单和聊天直接存 OpenID 与联系人明文，隐私和可迁移性较差；
- 订单状态由客户端直接更新，缺少角色、前置状态和并发校验；
- 搜索一次聚合全部命中数据，缺乏稳定分页和查询上限；
- 聊天发送函数接受客户端传入的 sender，存在身份伪造风险；
- 44 个云函数共享重复代码和时间处理逻辑，难以统一鉴权、错误码与观测。

这些风险直接转化为本设计中的 BFF、独立关系表、状态机事务、统一错误协议、粗粒度函数和异步任务要求。

### 2.4 需求追踪矩阵

| 需求 | 主要设计章节 | 主要实施阶段 |
|---|---|---|
| R1 身份与会话 | 9、12.1、13 | 0.2、1.4–1.5、2.2 |
| R2 校园与认证 | 9、10.2、18 | 0.1、4.1、5.2 |
| R3 AI 商品发布 | 7、10.3–10.4、13.1、14、16 | 0.3–0.4、2.3–2.5 |
| R4 AI 求购发布 | 7、10.3、13.2、14 | 2.4、3.1 |
| R5 发现、搜索与详情 | 7、12.2、23 | 2.6、3.5 |
| R6 双向匹配 | 10.4、13.2、15 | 0.4、3.2–3.4 |
| R7 收藏与足迹 | 10.4、12.2 | 3.5 |
| R8 IM 与出价 | 10.5、12.2、17 | 0.5、4.2–4.3 |
| R9 Deal 状态机 | 10.5、11.3、13.3 | 1.4、4.3–4.4 |
| R10 通知 | 12.4、19 | 1.6、3.4、4.5 |
| R11 举报、审核与后台 | 8、10.5、12.3、18 | 2.5、5.1–5.4 |
| R12 隐私与安全 | 9、16–18、21–22 | 0、1.4–1.5、5.5、6.1 |
| R13 可靠性与可观测性 | 5、19–20、22 | 1.5–1.7、4.5、6.2 |
| R14 性能与可访问性 | 3、21、23 | 2.1、2.6、6.2 |
| R15 迁移、备份与恢复 | 22 | 0.2–0.3、1.3–1.4、5.5、6.3 |
| R16 阶段边界 | 14.3、24–27 | 0.1、0.4、6.3–6.4 |

## 3. UI 设计规范

本节是后续任何 WXML、WXSS、React 或 CSS 代码的前置设计基线。

### 3.1 Purpose Statement

DormDeal 面向时间碎片化、空间范围明确的校园用户。界面应帮助用户在数秒内表达“我想卖什么”或“我想要什么”，同时让价格、校区、成色、身份可信度和匹配理由比装饰更醒目。

### 3.2 Aesthetic Direction

采用 **Industrial utilitarian with editorial warmth**：以校园公告栏、实验室标签和宿舍物件清单为灵感，强调秩序、可扫描性与真实感。避免通用电商大促风、紫色渐变、玻璃拟态和密集阴影卡片。

### 3.3 Color Palette

| Token | 色值 | 用途 |
|---|---|---|
| `ink-900` | `#18221C` | 主文本、深色按钮、导航 |
| `paper-50` | `#F6F2E8` | 主背景，降低纯白眩光 |
| `leaf-600` | `#2F6B4F` | 主要行动、可信状态 |
| `amber-600` | `#C96C2B` | AI、价格和待确认提示 |
| `brick-600` | `#B8493E` | 错误、风险和破坏性操作 |
| `line-200` | `#D7D5CB` | 分隔线和弱边界 |

颜色必须满足文本与背景对比度要求；状态不能只用颜色表达。

### 3.4 Typography

- 中文正文与控件：`Noto Sans SC`，按小程序字体包预算做子集化；
- 英文、数字和价格：`IBM Plex Sans`；
- 若字体加载失败，必须保持字号、字重和行高稳定，不能因字体失败阻塞首屏。

### 3.5 Layout Strategy

- 首页采用不对称编辑式布局：AI 意图输入占首屏主要宽度，状态/校区信息以窄侧栏或错位标签出现；
- 商品列表使用双列但不强制等高，内容顺序由数据而非视觉位置决定；
- 商品详情以媒体为主轴，价格与主要操作形成底部固定操作带；
- 发布页采用分步工作台，不把十余字段塞进一个长表单；
- 管理后台采用信息密集的工业表格布局，详情抽屉与审核时间线并排，而不是居中卡片堆叠。

### 3.6 Motion 与图标

- 图标统一使用一套专业 SVG 图标资产，不使用 Emoji 作为功能图标；
- 动画仅用于草稿生成、上传进度、AI 处理中间态、匹配结果进入和状态确认；
- 所有动画遵守减少动态效果设置，核心操作不依赖动画完成。

## 4. 系统上下文

```mermaid
flowchart LR
    U[校园用户] --> MP[微信原生小程序]
    O[审核员与管理员] --> AW[React 管理后台]

    MP -->|wx.cloud.callFunction| MA[miniapp-api Event Function]
    AW -->|HTTPS + CloudBase Auth| AA[admin-api HTTP Function]

    MA --> CORE[领域应用层]
    AA --> CORE
    CORE --> MYSQL[(CloudBase MySQL)]
    CORE --> ST[(CloudBase 云存储 COS)]
    CORE --> IM[腾讯云 IM]
    CORE --> AI[AI Provider Gateway]
    CORE --> CP[校园身份 Provider]

    CORE --> OBOX[(outbox_events / jobs)]
    WK[worker Event Function] --> OBOX
    WK --> MYSQL
    WK --> AI
    WK --> IM
    WK --> ST
    CR[cron Event Function] --> OBOX
    CR --> MYSQL
```

### 4.1 边界说明

- 小程序信任边界在 Event Function：身份只能来自 `cloud.getWXContext()`，客户端传入的 user ID、角色和 owner ID 一律不可信。
- 管理后台信任边界在 CloudBase Auth 会话和 `admin_accounts` 角色映射；管理员 API 不接受前端自报角色。
- MySQL 是业务事实源；IM、AI、校园认证和通知都是外部能力适配器。
- `outbox_events` 把数据库提交和异步副作用解耦，避免“业务成功但通知/匹配丢失”。

## 5. 运行与部署拓扑

### 5.1 MVP 函数划分

| 函数 | 类型 | 建议超时 | 职责 |
|---|---|---:|---|
| `miniapp-api` | Event Function | 60s | 小程序 BFF、微信身份解析、公开/私有查询、所有用户命令 |
| `admin-api` | HTTP Function | 60s | 后台 REST API、管理员会话与 RBAC、审核和配置 |
| `worker` | Event Function | 300s | AI、匹配、内容安全、通知、媒体搬运与重试 |
| `cron` | Event Function + timer | 120s | 任务补偿、过期、死信检测、数据清理、指标聚合 |
| `webhook-ingress` | HTTP Function | 60s | MVP 可空壳部署；后续微信支付回调走此入口 |

函数内部通过 router/action 分发到领域 Application Service。只有当独立扩缩容、权限、超时或发布频率形成真实差异时，才拆成新函数。

### 5.2 环境

| 环境 | 用途 | 数据策略 |
|---|---|---|
| `dev` | 本地与开发联调 | 可重建，使用脱敏种子数据 |
| `staging` | 真实微信、MySQL、存储、IM 验收 | 与生产同结构，不使用生产用户数据 |
| `prod` | 校园试点 | 变更审批、备份、审计与告警完整 |

staging 是 `dormdeal-example-env`（别名 `dormdeal`，个人版，上海，MySQL）。小程序 AppID 下周再绑。生产在试点放款前另建。实施时必须显式传入目标 EnvId。见 [ADR-012](../../docs/adr/0012-environments.md)、[ADR-016](../../docs/adr/0016-mysql-business-db.md)。

### 5.3 外部服务隔离

- AI、IM、校园认证、内容安全、订阅消息、支付（MVP 直接付款 Adapter，后续代收 Adapter）分别拥有独立 Adapter；
- 每个 Adapter 统一实现超时、有限重试、熔断、幂等键和可观测字段；
- 外部服务失败不能直接回滚已经提交的核心业务事务，应进入补偿队列；
- Provider 原始响应只保留必要摘要，完整敏感响应不得写通用日志。

## 6. Monorepo 结构

```text
DormDeal/
├─ apps/
│  ├─ miniapp/
│  │  ├─ pages/
│  │  ├─ components/
│  │  ├─ features/
│  │  ├─ services/
│  │  ├─ stores/
│  │  ├─ assets/
│  │  ├─ types/
│  │  ├─ app.ts
│  │  ├─ app.json
│  │  └─ project.config.json
│  └─ admin-web/
│     ├─ src/features/
│     ├─ src/routes/
│     ├─ src/services/
│     └─ src/components/
├─ cloudfunctions/
│  ├─ miniapp-api/
│  ├─ admin-api/
│  ├─ worker/
│  ├─ cron/
│  └─ webhook-ingress/
├─ packages/
│  ├─ contracts/
│  ├─ domain/
│  ├─ application/
│  ├─ database/
│  ├─ auth/
│  ├─ campus/
│  ├─ ai/
│  ├─ matching/
│  ├─ im/
│  ├─ moderation/
│  ├─ notification/
│  ├─ observability/
│  └─ shared/
├─ cloudbase/
│  ├─ migrations/
│  ├─ seeds/
│  └─ policies/
├─ tests/
│  ├─ fixtures/
│  ├─ integration/
│  ├─ contract/
│  └─ e2e/
├─ docs/
│  ├─ adr/
│  ├─ runbooks/
│  └─ api/
├─ scripts/
├─ pnpm-workspace.yaml
├─ tsconfig.base.json
└─ cloudbaserc.json
```

### 6.1 依赖方向

```text
UI / Function entry
        ↓
Application services
        ↓
Domain + Contracts
        ↓
Ports (repositories/providers)
        ↓
CloudBase MySQL / COS / AI / IM adapters
```

`domain` 不导入微信、CloudBase、React 或 TUIKit。`contracts` 只放请求响应 Schema、错误码和事件定义，不放数据库 SDK 对象。禁止创建无边界的 `utils/service.ts`。

## 7. 小程序信息架构

### 7.1 一级导航

| Tab | 目标 | 主要区块 |
|---|---|---|
| 首页 | 表达意图与发现 | AI 输入、为你匹配、最新商品、分类入口 |
| 求购 | 浏览和管理需求 | 求购流、筛选、我的求购快捷入口 |
| 发布 | 创建供给或需求 | 卖东西、我想要、草稿箱 |
| 消息 | 沟通与通知 | IM 会话、系统通知、未读状态 |
| 我的 | 身份与资产 | 校园认证、我的发布、收藏、足迹、交易、设置 |

使用自定义 `tabBar`，以文本和专业 SVG 图标组合实现；发布入口视觉权重最高，但不使用突兀的悬浮大圆按钮破坏安全区。

### 7.2 页面清单

| 页面 | Route 建议 | 关键状态 |
|---|---|---|
| 首页 | `pages/home/index` | loading、empty、partial、offline、ready |
| 搜索 | `pages/search/index` | query、filters、history、cursor、no-result |
| 商品详情 | `pages/listing-detail/index` | active、reserved、sold、removed、owner-view |
| 求购列表 | `pages/wanted/index` | active、expiring、matched |
| 求购详情 | `pages/wanted-detail/index` | owner/non-owner、matches、expired |
| 发布选择 | `pages/publish/index` | listing / wanted / drafts |
| 商品草稿 | `pages/listing-editor/index` | media、AI running、needs-confirmation、ready |
| 求购编辑 | `pages/wanted-editor/index` | parsing、constraints、ready |
| 会话列表 | `pages/messages/index` | IM status、unread、system notices |
| 聊天 | `pages/chat/index` | context、offer card、reconnect、blocked |
| 校园认证 | `pages/me` + 外置浏览器 H5 | unverified、pending、verified、rejected、expired；禁止小程序 web-view 直开 IDS |
| 我的商品 | `pages/my-listings/index` | draft、reviewing、active、reserved、sold |
| 我的求购 | `pages/my-wanted/index` | active、expired、fulfilled |
| 收藏 | `pages/favorites/index` | active、unavailable |
| 足迹 | `pages/history/index` | grouped-by-date、empty |
| 交易 | `pages/deals/index` | role、status、action-required |
| 交易详情 | `pages/deal-detail/index` | timeline、next-action、dispute |
| 举报 | `pages/report/index` | reason、evidence、submitted |
| 设置 | `pages/settings/index` | privacy、recommendation、account |

测试页面不得注册进生产 `app.json`。按需使用分包：主包只保留 Tab 页面、会话引导和最小公共组件；编辑器、认证、交易详情进入分包。

### 7.3 页面层规则

- 页面只负责编排组件和调用 Feature Service，不直接访问数据库；
- `services/api` 统一封装函数调用、超时、重试、错误码与 trace ID；
- 草稿使用本地持久化，但服务端草稿是事实源；
- 查询采用 stale-while-revalidate，状态型命令不做无条件乐观更新；
- 所有列表使用游标，不依赖 offset 在快速变化数据上的稳定性；
- 详情页只显示平台昵称、头像、学校/校区和认证标识，不显示外部联系方式。

## 8. 管理后台信息架构

### 8.1 路由

- `/login`：仅内部账号；
- `/dashboard`：活跃供需、AI 队列、匹配漏斗、审核积压；
- `/moderation/content`：商品/求购内容审核；
- `/moderation/identity`：校园身份申请；
- `/moderation/reports`：举报和争议；
- `/users`：用户状态和审计；
- `/listings`、`/wanted`、`/deals`：业务查询与受控操作；
- `/schools`：学校、校区和 Provider 配置；
- `/operations/jobs`：AI、匹配、通知任务和死信；
- `/settings`：类目、阈值、Feature Flag 和外部能力状态。

### 8.2 后台权限

| 角色 | 可见范围 | 写能力 |
|---|---|---|
| `reviewer` | 分配给自己的审核队列 | 通过、驳回、请求补充材料 |
| `moderator` | 所属学校内容与举报 | 下架、恢复、警告、标注 |
| `school_admin` | 单学校全部业务 | 用户限制、Provider、运营配置 |
| `platform_admin` | 全平台 | 角色、学校、全局配置、事故处置 |

后台每次写操作要求 reason；高风险操作可配置二次确认和双人复核。角色管理永远不通过普通内容审核接口完成。MVP 第一批审核由产品负责人本人以 `platform_admin` 操作，不另设专职审核团队。

## 9. 身份、认证与授权

### 9.1 身份模型

```text
微信运行时 OPENID ──HMAC/加密──> wechat_identities ──> profiles.id
CloudBase Auth sub ─────────────> admin_accounts ─────> profiles.id 可选
校园 Provider 外部 ID ──HMAC───> campus_identities ──> profiles.id
profiles.id ────────────────────> Listing / Wanted / Deal / IM UserID
```

`profiles.id` 是平台唯一业务用户 ID，建议采用 `usr_` + ULID 的 `text`。IM UserID 由它确定性转换为只含字母、数字、下划线、连字符且不超过服务限制的值。

### 9.2 小程序启动

1. 客户端初始化 `wx.cloud`，显式指定 EnvId；
2. 调用 `session.bootstrap`，不传 user ID；
3. `miniapp-api` 从可信上下文读取 OpenID；
4. 对 OpenID 做版本化 HMAC 用于查找，必要时保存 KMS/应用密钥加密值用于订阅消息；
5. 解析或创建 `profiles` 与 `wechat_identities`；
6. 返回脱敏 `SessionView`：平台用户 ID、角色、认证状态、学校、Feature Flags；
7. 客户端缓存 SessionView，但每次敏感命令仍由服务端重新鉴权。

### 9.3 为什么 MVP 选 BFF 映射

CloudBase 小程序天然提供 OpenID。本环境没有 PostgreSQL RLS / `auth.uid()`。MVP 选择可验证的 BFF：小程序身份在函数端解析，函数端执行业务授权并访问 MySQL。客户端不直连关系库。

第 0 阶段要完成：OpenID → HMAC → `wechat_identities` / `profiles`；真机两账号映射等 AppID 绑定后再测。

### 9.4 数据库授权策略

- 业务表默认 `ADMINONLY`，小程序不能直连；
- 小程序 BFF 使用服务端凭证，任何 owner/actor 字段由服务端覆盖；
- 管理后台只经 `admin-api`，用 CloudBase Auth 真实 session 映射 `admin_accounts`；
- 不使用 PG GRANT/RLS；MySQL 权限走表级安全规则 + BFF Policy Engine；
- 交易状态变更通过 BFF 内事务，避免漏掉并发条件。

### 9.5 权限决策顺序

```text
Authenticate
  → resolve platform user
  → account status
  → campus verification status
  → role capability
  → school scope
  → resource ownership / participation
  → state transition precondition
  → rate limit / risk check
  → execute
```

错误码区分 `UNAUTHENTICATED`、`ACCOUNT_BLOCKED`、`CAMPUS_REQUIRED`、`FORBIDDEN`、`RESOURCE_NOT_FOUND`、`INVALID_STATE`、`CONFLICT` 和 `RATE_LIMITED`，不能全部返回“操作失败”。

## 10. MySQL 数据模型

### 10.1 通用约定

- 物理列统一 `snake_case`；
- 时间用 `DATETIME(3)`，数据库写 `CURRENT_TIMESTAMP(3)`，客户端只负责显示；
- 金额使用 `DECIMAL(12,2)` 或整数分，不使用浮点；
- 状态使用 `VARCHAR` + CHECK 或应用层枚举；MVP 推荐 `VARCHAR` + CHECK（MySQL 8.0.16+）；
- 主业务 ID 使用带前缀 ULID 文本；
- 每张表含 `_openid VARCHAR(64) NOT NULL DEFAULT ''`；
- 公开删除采用 `deleted_at`，审计和事件表只追加；
- 所有高频外键、游标字段和硬过滤组合建立索引；
- JSON 只承载版本化扩展数据，不替代核心可查询列和外键。

### 10.2 身份与校园

| 表 | 关键字段 | 约束与索引 |
|---|---|---|
| `profiles` | `id`, `status`, `nickname`, `avatar_media_id`, `last_active_at` | `id` PK；状态 CHECK |
| `wechat_identities` | `profile_id`, `appid`, `openid_hmac`, `openid_ciphertext`, `unionid_hmac` | `(appid, openid_hmac)` UNIQUE；密文不可下发 |
| `schools` | `id`, `code`, `name`, `status` | `code` UNIQUE |
| `campuses` | `id`, `school_id`, `code`, `name`, `geo` | `(school_id, code)` UNIQUE |
| `campus_identity_providers` | `id`, `school_id`, `type`, `config_ref`, `status` | 不存 Provider Secret 明文 |
| `campus_verifications` | `id`, `profile_id`, `provider_id`, `status`, `identity_type`, `external_id_hmac`, `legal_name_ciphertext`, `bound_at`, `unbound_at`, `expires_at`, `reviewed_by` | 每用户每 Provider 仅一个 pending；同一学校 approved 的外部 ID HMAC 与 Profile 各唯一 |
| `admin_accounts` | `auth_uid`, `profile_id`, `role`, `school_id`, `status` | `auth_uid` PK；角色 CHECK |

### 10.3 商品、求购与媒体

| 表 | 关键字段 | 约束与索引 |
|---|---|---|
| `categories` | `id`, `parent_id`, `code`, `name`, `status`, `sort_order` | `code` UNIQUE；树深度受控 |
| `category_attribute_definitions` | `category_id`, `key`, `value_type`, `unit`, `filterable`, `required` | `(category_id,key)` UNIQUE |
| `listings` | `id`, `seller_id`, `school_id`, `campus_id`, `category_id`, `title`, `description`, `price`, `condition`, `status`, `published_at`, `version` | 一帖一件，无库存列；seller/status、school/category/status/price、published cursor 索引 |
| `listing_comments` | `id`, `listing_id`, `author_id`, `parent_id`, `status`, `body` | 邻接表；公开评论需审核状态 |
| `listing_attributes` | `listing_id`, `attribute_key`, `value_text`, `value_number`, `value_bool`, `unit` | 每行仅一种 value；`(listing_id,key)` UNIQUE |
| `listing_media` | `id`, `listing_id`, `bucket_id`, `object_path`, `kind`, `sort_order`, `moderation_status`, `sha256` | `(listing_id,sort_order)` UNIQUE；对象引用唯一 |
| `wanted_requests` | `id`, `buyer_id`, `school_id`, `campus_id`, `category_id`, `raw_text`, `target_price`, `max_price`, `status`, `expires_at`, `version` | buyer/status、school/category/status/price 索引 |
| `wanted_constraints` | `wanted_id`, `attribute_key`, `operator`, typed values, `is_hard` | operator/value 类型 CHECK |

### 10.4 AI、匹配与行为

| 表 | 关键字段 | 约束与索引 |
|---|---|---|
| `ai_jobs` | `id`, `type`, `entity_type`, `entity_id`, `input_hash`, `schema_version`, `provider`, `model`, `status`, `attempt`, `result_json`, `error_code`, `usage_json` | `(type,input_hash,schema_version)` 可选 UNIQUE；queue 索引 |
| `entity_embeddings` | `entity_type`, `entity_id`, `model`, `dimension`, `embedding`, `content_hash` | `(entity_type,entity_id,model)` UNIQUE |
| `matches` | `id`, `wanted_id`, `listing_id`, `status`, `score_total`, 分项得分, `reason_json`, `algorithm_version` | `(wanted_id,listing_id,algorithm_version)` UNIQUE；双方查询索引 |
| `interactions` | `id`, `profile_id`, `target_type`, `target_id`, `action`, `metadata`, `created_at` | 行为时间与用户索引；按月分区预留 |
| `favorites` | `profile_id`, `listing_id`, `created_at` | 复合 PK |
| `view_history` | `profile_id`, `listing_id`, `last_viewed_at`, `view_count` | 复合 PK；upsert 去重 |

MVP 的 `embedding` 可暂存为 `real[]`/JSON 并由 worker 在硬过滤后的少量候选上计算 cosine。Phase 2 切换为 `vector(n)` 与 `<=>` 查询，dimension 必须与模型一致。

### 10.5 沟通、交易与治理

| 表 | 关键字段 | 约束与索引 |
|---|---|---|
| `im_contexts` | `id`, `conversation_key`, `listing_id`, `buyer_id`, `seller_id`, `status` | 参与者/商品唯一上下文 |
| `offers` | `id`, `listing_id`, `buyer_id`, `seller_id`, `amount`, `status`, `parent_offer_id`, `expires_at`, `version` | 状态 CHECK；并发 version |
| `deals` | `id`, `listing_id`, `buyer_id`, `seller_id`, `accepted_offer_id`, `agreed_price`, `meeting_time`, `meeting_place`, `status`, `version` | 一个商品最多一个有效保留交易 |
| `deal_events` | `id`, `deal_id`, `actor_id`, `event_type`, `from_status`, `to_status`, `metadata`, `created_at` | append-only |
| `notifications` | `id`, `profile_id`, `type`, `entity_type`, `entity_id`, `payload`, `read_at` | 用户/未读/时间索引 |
| `notification_deliveries` | `notification_id`, `channel`, `status`, `dedupe_key`, `attempt`, `provider_message_id` | `dedupe_key` UNIQUE |
| `reports` | `id`, `reporter_id`, `target_type`, `target_id`, `reason`, `status`, `assigned_to` | 防重复约束；队列索引 |
| `moderation_results` | `id`, `target_type`, `target_id`, `provider`, `result`, `labels`, `raw_ref`, `created_at` | 目标与时间索引 |
| `audit_logs` | `id`, `actor_type`, `actor_id`, `action`, `target_type`, `target_id`, `before_json`, `after_json`, `request_id`, `created_at` | append-only；actor/target/time 索引 |
| `outbox_events` | `id`, `event_type`, `aggregate_type`, `aggregate_id`, `payload`, `status`, `attempt`, `available_at`, `locked_until` | queue/available 索引；事件去重 |
| `idempotency_keys` | `scope`, `actor_id`, `key`, `request_hash`, `response_json`, `expires_at` | `(scope,actor_id,key)` UNIQUE |
| `feature_flags` | `key`, `school_id`, `enabled`, `config_json`, `updated_by` | 全局/学校覆盖唯一 |

### 10.6 不采用参考项目的数据形态

- 不在 `profiles` 中保存 `favor[]`、`gid[]`、`discussionId[]` 或 `commentNotice[]`；
- 不把评论和回复嵌入商品 JSON；MVP 使用 `listing_comments(id, listing_id, author_id, parent_id, status, body)` 邻接表做公开评论。
- 不在商品记录冗余卖家手机号、微信号和真实姓名；
- 不把聊天消息复制进 PG，也不以 sender/receiver OpenID 构建会话；
- 不使用 `0/1/2` 魔法数字表示订单状态。

## 11. 状态机

### 11.1 商品

```mermaid
stateDiagram-v2
    [*] --> draft
    draft --> ai_processing
    ai_processing --> awaiting_confirmation: AI success
    ai_processing --> needs_edit: AI failed or low confidence
    needs_edit --> awaiting_confirmation: user completes fields
    awaiting_confirmation --> moderation_pending: publish request
    moderation_pending --> active: passed
    moderation_pending --> needs_edit: amend
    moderation_pending --> blocked: prohibited
    active --> reserved: deal accepted
    reserved --> active: deal cancelled
    reserved --> sold: deal completed
    active --> removed: owner removes
    active --> expired: expires
    active --> blocked: moderation action
```

### 11.2 求购

```text
draft → parsing → awaiting_confirmation → active
active → fulfilled | cancelled | expired | blocked
parsing → needs_edit → awaiting_confirmation
```

### 11.3 Offer 与 Deal

```text
Offer: proposed → countered → accepted | rejected | withdrawn | expired

Deal: proposed → accepted（待付款） → payment_held → meeting → completed
                          ↘ cancelled | disputed | refunded | expired

放款：买家确认收货，或面交时间起 T=3 天无争议自动放款。争议中禁止自动迁移。
```

合法迁移由 Domain Policy 和 BFF 内 MySQL 事务同时约束。请求必须带 `expected_version`，更新条件包含当前状态和版本，以避免重复接受与并发覆盖。

## 12. API 与事件协议

### 12.1 小程序 Event Function 协议

```ts
interface MiniappRequest<T> {
  action: string;
  requestId: string;
  idempotencyKey?: string;
  input: T;
}

type MiniappResponse<T> =
  | { ok: true; data: T; meta: { requestId: string; nextCursor?: string } }
  | { ok: false; error: { code: string; message: string; details?: unknown }; meta: { requestId: string } };
```

服务端忽略客户端传入的 actor/owner/role。输入和输出都由运行时 Schema 校验，契约由 `packages/contracts` 统一生成类型。

### 12.2 MVP action 清单

**Session/Profile**

- `session.bootstrap`
- `profile.get`
- `profile.update`
- `campus.ids.start`
- `campus.verification.get`
- `campus.verification.create`（已废弃邮箱语义，客户端应改用 `campus.ids.start`）

**Listing/Media**

- `listing.draft.create`
- `listing.draft.get`
- `listing.draft.update`
- `media.uploadSession.create`
- `media.upload.complete`
- `listing.aiExtract.request`
- `aiJob.get`
- `listing.publish`
- `listing.get`
- `listing.search`
- `listing.mine`
- `listing.remove`

**Wanted/Match**

- `wanted.parse.request`
- `wanted.create`
- `wanted.update`
- `wanted.mine`
- `wanted.get`
- `wanted.close`
- `match.forWanted`
- `match.forListing`
- `match.hide`
- `match.contact`

**Engagement/Trade**

- `favorite.set`
- `favorite.list`
- `history.list`
- `history.clear`
- `im.userSig.issue`
- `im.context.open`
- `offer.create`
- `offer.counter`
- `offer.respond`
- `deal.get`
- `deal.transition`
- `notification.list`
- `notification.read`
- `report.create`

### 12.3 Admin REST

```text
GET    /v1/me
GET    /v1/dashboard
GET    /v1/moderation/content
POST   /v1/moderation/content/:id/decision
GET    /v1/moderation/identities
POST   /v1/moderation/identities/:id/decision
GET    /v1/reports
POST   /v1/reports/:id/decision
GET    /v1/users
POST   /v1/users/:id/status
GET    /v1/jobs
POST   /v1/jobs/:id/retry
GET    /v1/audit-logs
GET    /v1/schools
POST   /v1/schools/:id/providers
PATCH  /v1/feature-flags/:key
```

后台接口采用明确的 HTTP 状态码，错误体仍复用统一错误结构。所有列表必须有过滤、排序白名单和游标分页。

### 12.4 领域事件

- `profile.created`
- `campus_verification.submitted|approved|rejected|expired|unbound`
- `listing.ai_requested|confirmed|activated|reserved|sold|removed|blocked`
- `wanted.activated|fulfilled|expired`
- `match.created|hidden|contacted|converted`
- `offer.created|countered|accepted|rejected|expired`
- `deal.reserved|meeting|completed|cancelled|disputed`
- `report.created|resolved`
- `notification.requested`

事件包含 `event_id`、`occurred_at`、`aggregate_id`、`actor_id`、`request_id`、`schema_version`。消费者以 `event_id` 做幂等。

## 13. 关键业务链路

### 13.1 商品发布

```mermaid
sequenceDiagram
    participant U as 用户
    participant M as 小程序
    participant A as miniapp-api
    participant S as Cloud Storage
    participant D as MySQL
    participant W as worker
    participant AI as AI/Moderation

    U->>M: 拍照 + 一句话
    M->>A: listing.draft.create
    A->>D: 创建 draft
    M->>A: media.uploadSession.create
    A-->>M: 短期签名上传信息
    M->>S: 直传图片
    M->>A: media.upload.complete
    A->>D: 校验并登记媒体
    M->>A: listing.aiExtract.request
    A->>D: ai_job + outbox
    W->>AI: 多模态抽取
    W->>D: 结果与置信度
    M->>A: 轮询 aiJob.get
    U->>M: 修改并确认
    M->>A: listing.publish
    A->>D: 校验并进入 moderation_pending
    W->>AI: 内容安全
    W->>D: active + listing.activated
    W->>D: 创建匹配与通知
```

若 AI 或内容安全不可用，草稿仍可编辑。不得在上传成功后直接生成 `active` 商品。

### 13.2 求购与匹配

1. 用户提交原始需求；
2. AI 输出类目、预算、校区、属性和硬/软标记；
3. 用户确认后创建 `active` 求购；
4. 同事务写入 `wanted.activated` Outbox；
5. worker 获取同校、active、类目和价格可接受的候选商品；
6. 计算词法、语义、价格、位置、新鲜度、卖家质量和偏好得分；
7. 保存 Top N 匹配、解释和算法版本；
8. 超阈值结果进入通知；
9. 新商品激活时按相反方向查找相关求购。

### 13.3 接受出价

BFF 事务 `accept_offer(offer_id, seller_id, expected_version)` 在一个 MySQL 事务中：

1. 锁定 offer、listing 及可能的 active deal；
2. 校验 seller、offer 状态、商品状态和版本；
3. 将 offer 设为 `accepted`，其他有效 offers 设为 `rejected/superseded`；
4. 创建或更新 deal 为 `reserved`；
5. 将 listing 设为 `reserved`；
6. 写入 `deal_events`、`audit_logs` 和 `outbox_events`；
7. 返回新版本和可发送的 IM Custom Message 数据。

任何一步失败则全部回滚。

## 14. AI 子系统

### 14.1 Provider 接口

```ts
interface AiProvider {
  extractListing(input: ListingExtractionInput): Promise<ListingExtractionResult>;
  extractWanted(input: WantedExtractionInput): Promise<WantedExtractionResult>;
  createEmbedding(input: EmbeddingInput): Promise<EmbeddingResult>;
  explainMatch(input: MatchExplanationInput): Promise<MatchExplanationResult>;
}
```

模型 GroupName、具体 model ID、Schema 版本、Prompt 版本和阈值集中配置，不能散落在函数代码中。

### 14.2 AI Job 约束

- 状态：`queued → running → succeeded | failed | dead_letter | cancelled`；
- 重试：网络/限流可重试，Schema 不合法先执行一次修复 Prompt，再失败；
- 去重：`input_hash + job_type + schema_version`；
- 预算：每用户每日次数、并发、最大图片数、最大 token；
- 日志：只记录模型、延迟、token、费用、错误码和脱敏摘要；
- 结果：先过 JSON Schema，再进入领域校验；
- 退化：人工编辑永远可用，Matching 退化为结构化/词法规则。

### 14.3 启用前检查

实施 AI 代码前必须在目标 EnvId 完成：

1. 检查 Token Credits/计费资格；
2. 查询环境已启用的 AI Group 与 Model；
3. 从实时托管模型清单确认准确 model ID 与价格；
4. 用户确认价格后再启用新模型；
5. 检查 Node SDK 实际版本和多模态输入能力；
6. 用 30–50 条校园商品样本做准确率、延迟和成本基线。

## 15. Matching Engine

### 15.1 三阶段

**阶段 A：Hard Filter**

- 同学校；
- 商品和求购都是 active；
- 类目相同或在显式兼容映射中；
- 价格不超过硬上限；
- 校区/距离满足硬条件；
- 屏蔽关系、自己商品、已隐藏结果被排除。

**阶段 B：Candidate Similarity**

- 结构化属性满足度；
- 关键词/BM25 或受控文本相似度；
- 预计算 embedding cosine；
- 每次只对 Hard Filter 后的有限候选计算。

**阶段 C：Ranking**

```text
score = semantic     × 0.35
      + attributes   × 0.20
      + price        × 0.15
      + location     × 0.10
      + freshness    × 0.08
      + sellerTrust  × 0.07
      + preference   × 0.05
```

权重为 v1 初值，存入配置并带 `algorithm_version`。前端展示“高度匹配/比较匹配/可能合适”和 2–3 条理由，不把分数包装成成交概率。

### 15.2 质量评估

- 离线：人工标注 200–500 对供需样本，计算 Precision@5、Recall@20、NDCG@10；
- 在线：曝光→点击、收藏、聊天、出价、成交分层漏斗；
- 负反馈：隐藏、不感兴趣、类目错误、价格不符；
- 防偏差：新商品保留探索流量，不能只强化历史热门；
- 切换独立向量检索的触发不是固定日期，而是候选数、延迟和成本连续越线。本环境没有 pgvector。

## 16. 存储与媒体

### 16.1 Bucket 合同

| Bucket | 路径 | 读 | 写 | 限制 |
|---|---|---|---|---|
| `listing-drafts` | `<profile_id>/<draft_id>/<media_id>.<ext>` | owner/BFF | 短期签名 | ≤ 10MB；jpeg/png/webp |
| `listing-public` | `<school_id>/<listing_id>/<media_id>.<ext>` | public active 内容 | worker only | 已审核媒体 |
| `avatars` | `<profile_id>/avatar.<ext>` | public | owner 签名/BFF | ≤ 5MB |
| `verification-private` | `<profile_id>/<verification_id>/<media_id>.<ext>` | reviewer/BFF | 短期签名 | ≤ 10MB；短保留 |

传统云存储 Bucket 用路径约定隔离 owner。`wx.cloud.uploadFile` 是 MVP 上传路径。不要使用 pgstore。

第 0 阶段用真实小程序验证 jpeg/png/webp、失败 MIME、超限、跨用户路径；AppID 未绑之前只做服务端与权限配置。

### 16.2 上传会话

1. 客户端请求上传会话，BFF 校验用户、草稿、文件数、MIME 和大小；
2. BFF 生成不可预测对象路径和 5–10 分钟有效的签名上传信息；
3. 客户端直传，不把大文件经 Event Function JSON/base64 转发；
4. 客户端提交完成回执，BFF 再读取对象 metadata/sha256 并登记；
5. 草稿发布后 worker 审核并移动/复制到 public Bucket；
6. 未绑定草稿、失败媒体和过期认证材料由 cron 清理。

第 0 阶段必须用真实小程序验证 `wx.cloud.uploadFile`。AppID 下周再绑。

## 17. 腾讯云 IM

### 17.1 账号与签名

- `IM userID = deterministicEncode(profiles.id)`；
- 只允许 ASCII 字母、数字、下划线和连字符，并在 32 字节内；
- `SDKAppID` 可在客户端配置，`SecretKey` 只能存服务端；
- `im.userSig.issue` 从可信用户上下文解析平台 ID，签发短期 UserSig；
- 用户封禁、校园认证过期或商品无权访问时拒绝建立业务会话。

### 17.2 Custom Message

```json
{
  "schemaVersion": 1,
  "type": "OFFER_STATUS",
  "entityId": "ofr_...",
  "listingId": "lst_...",
  "status": "accepted",
  "display": {
    "title": "卖家已接受出价",
    "amount": "520.00"
  }
}
```

Custom Message 只是已提交业务状态的投影。客户端点“接受”时先调用 BFF，成功后再发送/刷新卡片。

### 17.3 消息治理

聊天内容治理使用 IM 官方能力和必要回调；只把举报需要的消息标识、证据快照引用与处理结果写入 PG。除非合规明确要求，不自建完整消息副本。

## 18. 内容安全、举报与隐私

### 18.1 内容发布闸门

```text
draft
  → AI extraction
  → user confirmation
  → text moderation + image moderation
  → pass: active
  → uncertain: manual_review
  → prohibited: blocked
```

审核 Provider 必须返回标准化 label、severity、confidence 和 provider request ID。人工决定覆盖自动决定时记录理由和前后值。

### 18.2 数据最小化

- 不采集完整身份证号；
- 学号/外部校园 ID 默认保存带版本盐的 HMAC；
- 认证图片只在私有 Bucket 保存到审核后 7 天，争议或法律保留需显式 legal hold；
- 商品详情不展示私有联系方式；
- AI 输入前移除不必要 PII；
- OpenID 密文只在订阅消息等确有必要的服务端路径解密；
- 审计日志避免写入图片 URL、原始证件号和完整 Prompt。

## 19. 通知与 Outbox

业务事务只负责插入 `outbox_events`，worker 使用租约批量领取：

```text
pending → processing → delivered
                     ↘ retry_wait → processing
                     ↘ dead_letter
```

每个 Channel 使用业务级 `dedupe_key`。站内通知是必达主通道，微信订阅消息是用户授权后的增强通道。没有订阅授权时核心业务不能失败。

## 20. 可观测性

### 20.1 技术指标

- 每 action 请求量、P50/P95/P99、错误码和冷启动；
- MySQL 查询延迟、事务冲突、连接/请求失败；
- job queue depth、最老等待时间、重试率、死信数；
- Storage 上传成功率、孤儿对象数、审核延迟；
- AI 调用量、token、费用、Schema 失败率、字段采纳率；
- IM UserSig 签发失败、登录失败、消息发送失败；
- cron 重复执行和租约冲突。

### 20.2 产品漏斗

```text
访问 → 创建草稿 → AI 完成 → 用户确认 → 审核通过 → 激活
匹配曝光 → 详情 → 收藏/聊天 → 出价 → 保留 → 完成
认证提交 → 审核通过 → 首次发布/首次聊天
```

日志统一 JSON，字段包含 `timestamp`、`level`、`service`、`action`、`request_id`、`actor_id_hash`、`duration_ms`、`error_code`。不得返回或打印整个 `event`、`context`、headers 或环境变量。

## 21. 测试架构

### 21.1 测试金字塔

| 层级 | 内容 | 关键工具/环境 |
|---|---|---|
| 单元 | 状态机、权限、计分、Schema、路径生成 | Node test runner/Vitest |
| 契约 | action/REST/事件兼容性、错误码 | contracts fixtures |
| 数据库集成 | SQL、约束、事务、权限、并发 | staging MySQL |
| Adapter 集成 | AI、Storage、IM、Provider sandbox | staging 凭证 |
| 小程序 E2E | 发布、求购、匹配、聊天、交易 | 微信开发者工具 Nightly/CI |
| 管理后台 E2E | 登录、审核、举报、角色隔离 | 浏览器自动化 |
| 安全 | 越权、重放、注入、秘密扫描、文件滥用 | 两用户 + 两角色矩阵 |

### 21.2 必测并发场景

- 两个买家同时接受/请求同一商品；
- 相同幂等键重复发布；
- worker 与 cron 同时处理同一 Outbox；
- 商品被下架时匹配/通知仍在处理；
- 认证过期与发起聊天同时发生；
- 用户删除草稿时图片上传刚完成；
- UserSig 过期与 IM 重连同时发生。

## 22. CI/CD 与迁移

### 22.1 CI

每个变更执行：

1. 格式化检查、lint、TypeScript `tsc --noEmit`；
2. 单元与契约测试；
3. migration lint 和影子数据库应用；
4. 小程序构建与包体检查；
5. admin build；
6. 依赖漏洞和秘密扫描；
7. 关键接口集成测试。

### 22.2 CD 顺序

```text
备份与预检
  → 向后兼容 migration
  → deploy worker/cron
  → deploy API
  → deploy admin
  → upload miniapp trial
  → smoke test
  → gradual enable via feature flags
```

破坏性字段删除采用 expand-and-contract：先新增兼容列/代码，完成回填和切换后，在后续版本删除旧列。

### 22.3 回滚

- 应用回滚优先切回上一函数版本与上一小程序版本；
- 数据 migration 以向前修复为主，只有无数据损失时执行 rollback；
- AI、IM、通知可通过 Feature Flag 单独关闭；
- 商品发布和交易命令具备 kill switch，但公开浏览保持可用；
- 每次生产发布记录 EnvId、migration version、函数版本和小程序版本。

## 23. 容量与性能策略

MVP 假设单校、活跃商品数千、活跃求购数百到数千：

- 列表游标以 `(published_at,id)` 排序；
- Hard Filter 依赖 `(school_id, category_id, status, price)` 组合索引；
- 详情聚合避免 N+1，媒体、卖家公开档案和收藏状态并行读取；
- 行为写入异步批处理；
- 匹配每次候选设硬上限并记录截断率；
- 热门榜单按小时聚合，不实时全表排序；
- 缓存只用于可重建的公开读结果，不缓存授权结论和交易状态；
- 数据量增长后先评估同库近似检索或独立 VectorDB；本环境没有 pgvector。

## 24. 关键 ADR

| ADR | 决策 | 原因 |
|---|---|---|
| [ADR-001](../../docs/adr/0001-bff-openid-mapping.md) | 小程序 MVP 使用 OpenID→平台 UID 的 BFF 映射 | 无 PG JWT；控制台负例已验证 |
| [ADR-016](../../docs/adr/0016-mysql-business-db.md) | CloudBase MySQL 是唯一业务事实库 | 本环境无 PG；小程序关系库走 MySQL + BFF |
| [ADR-003](../../docs/adr/0003-five-coarse-functions.md) | MVP 5 个粗粒度函数，含 `webhook-ingress` | 支付回调必须独立 HTTPS；避免 40+ 细函数 |
| ADR-004 | AI/匹配/通知异步化 | 降低请求延迟并支持重试、去重和降级 |
| ADR-005 | 腾讯云 IM 承担实时消息 | 不自建 WebSocket/DB Watch 聊天 |
| [ADR-006](../../docs/adr/0006-mvp-platform-escrow.md) | MVP 直接付款；后续平台代收，只换 Adapter | 暂无企业主体开商户号；避免推倒 Deal |
| [ADR-007](../../docs/adr/0007-traditional-cos.md) | 传统 COS、ADMINONLY、服务端写 | 匿名 403；函数上传已通；真机直传待 AppID |
| [ADR-008](../../docs/adr/0008-wanted-primary-tab.md) | 五栏为首页、求购、发布、消息、我的；分类非一级 | 求购是一等实体；微信 Tab 最多五个 |
| [ADR-009](../../docs/adr/0009-contact-after-escrow.md) | MVP 接受出价后交换联系方式；代收后改为冻结成功才交换 | 直接付款必须先有微信；代收后要防逃单 |
| ADR-010 | 状态变更使用事务和版本号 | 防并发重复接受与跨表不一致 |
| [ADR-018](../../docs/adr/0018-xidian-ids-campus-identity.md) | 西电 IDS 唯一自动因子；学生+教工；邮箱不作认证 | 信推办白名单与姓名属性未批前只 mock |
| [ADR-012](../../docs/adr/0012-environments.md) | `dormdeal-…` 定为 staging，prod 另建 | 个人版不自动视为 prod |
| [ADR-013](../../docs/adr/0013-seller-refund-options.md) | 买家申请→卖家方案→买家确认；MVP 记协议不划拨 | 无代收时平台不能强制退款 |
| [ADR-014](../../docs/adr/0014-one-item-per-listing.md) | 一帖一件，无库存 | 避免部分成交与资金冻结冲突 |
| [ADR-015](../../docs/adr/0015-listing-comments.md) | 登录可评；游客与本帖卖家不可 | 防灌水和自问自答 |

## 25. 风险与缓解

| 风险 | 影响 | 处理 |
|---|---|---|
| 微信身份只在云函数上下文可用 | 未绑 AppID 时无法测真实 OpenID | MVP BFF；下周绑 AppID 后再做两账号探针 |
| 小程序 COS 上传安全规则未测 | 图片链路阻塞 | 先做路径/MIME/大小 POC；ADR-007 有证据再写 |
| AI 模型未启用或费用不稳定 | 发布体验和成本失控 | 上线前资格/模型/价格预检；配额、降级、人工编辑 |
| 校园 Provider 商务未完成 | 用户无法自动认证 | 信推办白名单 + mock Adapter；缺姓名不得上线 |
| IM 套餐/组件兼容问题 | 聊天延迟上线 | 第 0 阶段双账号 TUIKit POC；业务状态不依赖 IM |
| 内容审核误伤 | 发布流失 | 自动结果分级、人工复核、申诉和审计 |
| 单校冷启动供需不足 | 匹配价值不足 | 试点运营、求购先行、双向匹配和人工种子内容 |
| 云函数服务端凭证权限过大 | BFF 缺陷可越权 | 集中 Policy Engine、表级 ADMINONLY、审计、双用户安全测试 |
| 定时任务重复触发 | 重复通知/状态变更 | Outbox 唯一键、租约和幂等消费者 |
| 个人信息过度采集 | 合规与信任风险 | 不采身份证明文、材料短保留、字段白名单和访问审计 |

## 26. 实施阶段与退出条件

| 阶段 | 交付 | 退出条件 |
|---|---|---|
| 0 技术探针 | 身份、MySQL、Storage、AI、IM POC | 五条真实链路都有结果和 ADR |
| 1 工程底座 | Monorepo、contracts、migration、BFF、CI | 两用户权限、幂等和观测基线通过 |
| 2 商品闭环 | 草稿、媒体、AI、审核、商品流/详情 | 从拍照到 active 的 E2E 通过 |
| 3 求购与匹配 | Wanted、搜索、匹配、推荐、收藏/足迹 | 双向匹配与去重通知通过 |
| 4 沟通与交易 | 校园认证、IM、Offer/Deal、通知 | 双账号从聊天到完成 E2E 通过 |
| 5 后台与治理 | 审核、举报、RBAC、审计、Runbook | 权限矩阵和事故演练通过 |
| 6 试点发布 | 性能、安全、数据恢复、灰度 | 发布清单签字，核心指标可观测 |

详细任务、依赖、验收和建议排期见 `tasks.md`。

## 27. 开始实施前必须确认

1. 试点学校西安电子科技大学；校园认证见 [ADR-018](../../docs/adr/0018-xidian-ids-campus-identity.md)（西电 IDS，学生与教职工）。MVP Campus 仅南校区、北校区。
2. MVP 接受出价后交换联系方式以便直接付款；后续代收改为冻结后交换。见 [ADR-006](../../docs/adr/0006-mvp-platform-escrow.md)、[ADR-009](../../docs/adr/0009-contact-after-escrow.md)。
3. 五个一级 Tab 已确认：首页、求购、发布、消息、我的。见 [ADR-008](../../docs/adr/0008-wanted-primary-tab.md)。
4. AI、IM、内容安全：不预写模型名和月预算；阶段 0 探针出成本后再定套餐。架构先锁每用户限额与手工/规则降级。
5. 默认不做人工审校园卡；实名仅 IDS 下发的账号标识与姓名，密文存库；争议由管理员带审计解密姓名。
6. staging 为 `dormdeal-example-env`，生产 EnvId 在试点放款前另建。见 [ADR-012](../../docs/adr/0012-environments.md)、[ADR-016](../../docs/adr/0016-mysql-business-db.md)。
7. 三份 Spec 已冻结；阶段 0 未完全退出期间，允许并行实施阶段 1 中不依赖 AppID、真机或 IM 应用的工程底座。阶段 2 不得提前开始；阶段 1 中依赖真实微信身份、真机上传或 IM 的验收项，必须等阶段 0 对应探针通过。
