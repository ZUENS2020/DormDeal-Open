# DormDeal Design System

实现用设计源。产品基线仍是冻结 Spec [`specs/dormdeal-v1/design.md`](../specs/dormdeal-v1/design.md) §3；本文把 Linear 式视觉语法落到 Token、组件状态、页面骨架和动效，不改正文 Spec。

结构像 Linear：高信息密度、低视觉噪音、清晰层级。颜色属于 DormDeal 的 **Tactile Architecturalism**：暖陶瓷底、陶土主操作、苔藓绿表示校区可信。冻结 Spec §3 仍是产品基线；实现 Token 可以比正文更暖，不改正文 Spec。

## Purpose

让学生能快速表达「想卖什么 / 想买什么」，并在很短时间内判断价格、校区、成色、可信度和匹配程度。

## Aesthetic

Linear 式精密界面 + 校园生活的轻微温度。整体 **Industrial / Utilitarian**：公告栏、实验室标签、宿舍清单。避免电商大促、玻璃拟态、厚阴影卡片。

## Token 对照

实现名是 CSS 变量名。冻结名保留为别名，便于旧样式过渡。

| 实现 | 色值 | 冻结名 | 用途 |
|---|---|---|---|
| `canvas` | `#F3F0E9` | 接近 `paper-50` | 页面背景（暖陶瓷） |
| `surface` | `#FAF9F6` | — | 凸起面板 |
| `sunken` | `#E8E4DB` | — | 凹槽输入 |
| `ink` | `#1C1B19` | 接近 `ink-900` | 主文本 |
| `muted` | `#8C887F` | — | 次级信息 |
| `accent` | `#BD5338` | 陶土主操作（实现层；Spec `leaf-600` 仍是产品基线） | 主按钮、价格、选中 Tab |
| `moss` | `#4A5D4E` | `leaf-600` 的实现映射 | 认证、同楼、可信状态 |
| `attention` | `#C96C2B` | `amber-600` | AI、待确认 |
| `danger` | `#BA1A1A` | `brick-600` | 风险和急需 |

### 间距

8pt 系统。小程序：`1` 单位 = `16rpx`（`--space-2`）。

- `--space-1` 8rpx / `--space-2` 16rpx / `--space-3` 24rpx / `--space-4` 32rpx / `--space-5` 40rpx / `--space-6` 48rpx / `--space-8` 64rpx
- 后台：8px 基准

### 圆角

- 控件 / 徽章：`8rpx`
- 面板 / 输入：`16rpx`（`--radius-panel`）
- 弹窗：最多 `24rpx`
- 禁止更大的消费级卡片圆角和厚阴影

### 字号

- caption `26rpx` / body `30rpx` / title `36rpx`（标题靠字重与字距，不靠撑满屏的大字）
- 价格与数字：`tabular-nums`，颜色 `attention`

### 字体

- 中文：`Noto Sans SC`, `PingFang SC`, sans-serif
- 英文、数字、价格：`IBM Plex Sans`（系统回退到 `-apple-system` / `PingFang SC`）
- 状态码、订单号、时间：`IBM Plex Mono`, `ui-monospace`, monospace
- 本轮不打包字体文件。加载失败时字号、字重、行高必须稳定，不得阻塞首屏。

### 动效

- 快：`120ms`；常：`160ms`；缓动：`ease-out`
- 只用淡入、位移、高亮；禁止弹跳
- `prefers-reduced-motion: reduce` 时时长为 0
- 核心操作不依赖动画完成

### 触控

主操作与列表行最小高度约 44px → 小程序 `88rpx`。图标热区不小于 `88rpx`。

## 导航与角色

小程序底部三栏：首页、消息、我的。自定义 tabBar，实底，选中色 `accent`。首页顶栏切换出售 / 求购；发商品 / 发求购从右下角悬浮球展开进入。校区在「我的」里设定。

后台四个 RBAC 角色是侧栏信息架构：

- `reviewer` 审核队列
- `moderator` 内容与举报
- `school_admin` 单校运营（学校地点配置）
- `platform_admin` 全平台（学校地点配置）

校区、楼宇、面交点、学院标签、首页分类、发布快标、标价预设都存在 `school_places`，由管理面板配置，小程序 `catalog.get` 读取。不要把西电文案写死在 WAPP。

## 组件状态

可用性控件是自研的 `components/icon`、`components/button`、`components/fab-dial` 和 `custom-tab-bar`。DormDeal 负责外壳和领域组件。

### StatusBadge

小号状态标签。tone：`muted` | `accent` | `attention` | `danger`。文案同时表达状态，不单靠颜色。用于筹备中、本地演示、未认证、在售、待付款、已到账、争议。

### IntentComposer

扁平命令输入区。1px `line` 边框、`surface` 底、左图标、右可选动作。首页只读并跳转搜索；搜索页可输入。

### ListingRow / ListingTile

Issue row 式可扫描行：左 96rpx 图或占位，中标题+元信息，右价格。细分隔线，不悬浮卡片。Tile 为双列变体，MVP 列表默认 Row。

### MatchReason

克制的 AI 匹配标签，最多 2–3 条，`attention` 细边框，不把分数包装成成交概率。

### OfferPanel

状态、价格、倒计时同一水平线。本阶段只在 `pages/dev` gallery 展示。

### DealTimeline

类似 activity feed：时间 + 事件 + 操作者。本阶段只在 gallery 展示。

### page-state

四态：`loading` / `empty` / `error` / `offline`。左对齐，不要大块居中插画。loading 用静态骨架。

## 页面骨架

### 小程序（手机竖屏）

- 首页：顶栏（品牌 + 认证 + 校区）→ 出售/求购分段 → 凹槽搜索 → 分类 chips → 双列卡片；右下角 Telegram 式发布悬浮球
- 消息：会话列表（本阶段空壳）
- 我的：身份护照卡（未认证就显示未认证）+ 四格统计 + 校区工具
- 商品详情（文档级，本阶段无生产页）：媒体主轴 + 底部固定操作栏

### 管理后台（桌面）

左侧窄导航、顶部命令栏、主区表格或表单、右侧详情抽屉。实现用 **Ant Design / ProComponents**（`ProLayout`、`ProTable`、`ModalForm`），不要再手写侧栏和表格壳。深色模式后置。不做手机后台断点。

## 手机宽度

只适配 320–430 CSS 像素竖屏，不做 iPad / 横屏 / 小程序宽屏。

- **320**：左右 padding 收到 24rpx；双入口改为纵向；标题允许两行，不横向撑破
- **375**：默认稿
- **430**：行距不变，不把内容拉成宽屏分栏

筛选 chips 横滑；价格与标题同一行时标题 `min-width: 0` + ellipsis。
