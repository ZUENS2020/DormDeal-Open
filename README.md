# DormDeal — AI-powered campus marketplace

DormDeal 是面向校园的 AI 二手交易与供需匹配平台。用户用自然语言或图片描述想出售、想购买的物品，平台辅助生成结构化信息、匹配供需并组织交易沟通。

DormDeal is a TypeScript campus marketplace project for AI-assisted listings, wanted posts, and supply/demand matching. This is an independent, sanitized public source snapshot, not a hosted service or an invitation to use the original deployment.

## 功能与技术栈

| 功能 | 实现 |
|---|---|
| AI 发布与求购 | 图片 / 文本输入、结构化商品和求购信息、推荐与匹配 |
| 微信小程序 | 原生小程序、TypeScript、自定义组件 |
| 校园认证 | 服务端 CAS/身份适配器；需要独立申请和验证 |
| 交易与消息 | Listing、Want、Offer、Deal 状态；腾讯云 IM 集成 |
| 管理后台 | React + Vite + Ant Design Pro Components |
| 后端与存储 | CloudBase 云函数 BFF、MySQL、云存储 |

代码实现与真实上线验收是两回事。本公开版不附带真实账号、校园身份、云环境、商业服务凭据或线上使用权。管理员必须使用自己获准的云环境，以及合成数据完成测试。MVP 记录交易状态，不代收资金。

## Repository layout

```text
WAPP/                   WeChat mini program
apps/admin-web/         Admin web app
apps/campus-ids-h5/     Campus identity H5
packages/               Shared contracts and domain logic
cloudfunctions/         Backend functions and isolated probes
cloudbase/mysql/        Versioned SQL migrations
specs/dormdeal-v1/      Product and architecture specification
docs/                   Technical guides and ADRs
tests/                  Automated test fixtures
```

## Local development

Prerequisites: Node.js 22 LTS (at least 22.13), pnpm 9, npm 10 for WAPP.

```bash
git clone https://github.com/ZUENS2020/DormDeal-Open.git
cd DormDeal-Open
pnpm install --frozen-lockfile
pnpm test
pnpm run ci

cd WAPP
npm ci
npm run check
```

The mini program can be opened with WeChat Developer Tools. The public repository contains placeholder IDs only: configure your own mini program AppID and isolated CloudBase environment before trying cloud functions, real sign-ins or storage.

- [Public setup and safety](docs/public-setup.md): environment setup, local checks and deployment boundaries.
- [Architecture specification](specs/dormdeal-v1/design.md): data model, access boundaries and service responsibilities.
- [Product requirements](specs/dormdeal-v1/requirements.md): scope and tradeoffs.
- [Documentation](docs/README.md): ADRs, miniapp and environment guides.

## Contributions and security

Open a GitHub issue for a reproducible defect or a suggested improvement. Use fabricated accounts and sample files in examples. Do not include real student IDs, login tokens, contact details, cloud credentials or private deployment URLs. Never run an integration test against a campus or cloud environment you do not own or have permission to use.

This public snapshot preserves the project code and design, without importing private commit history, private project tracking, deployment traces or live environment configuration. The original team repository remains separate. No open-source license has been selected for this snapshot; visibility alone does not grant a license to redistribute or reuse the code.
