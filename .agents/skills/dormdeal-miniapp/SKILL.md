---
name: dormdeal-miniapp
description: Develop the DormDeal WeChat mini program in WAPP/. Use for miniapp pages, components, tabBar, wx.cloud, npm packaging, or WAPP-specific debugging.
---

# DormDeal miniapp adapter

This repository skill is a thin adapter. The shared rules remain authoritative.

Read first:

- `../../../WAPP/AGENTS.md`
- `../../../docs/miniapp/README.md`
- `../../../docs/agent-workflows/feature-delivery.md` for feature work
- `../../../docs/agent-workflows/quality-gate.md` before finishing

Key reminders:

- `WAPP/` uses npm, not pnpm.
- Do not commit `miniprogram_npm/`.
- Use the existing custom tab bar and DormDeal components; do not add TDesign/Vant/WeUI.
- staging is already bound; keep `wx.cloud.init` in `WAPP/app.ts` and do not set `cloudfunctionRoot`.
- Reuse contracts; do not invent API fields in the frontend.
