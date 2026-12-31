# 后台角色对齐冻结 Spec §8.2

- 状态：已采纳（2026-09-13）
- 取代：基线 SQL 中的 `moderator` / `admin` / `superadmin`

## 决策

`admin_accounts.role` 使用冻结 Spec 的后台角色，不再使用 `admin` / `superadmin` 别名。

| 角色 | 范围 |
|---|---|
| `reviewer` | 分配给自己的审核队列 |
| `moderator` | 所属学校内容与举报 |
| `school_admin` | 单学校全部业务 |
| `platform_admin` | 全平台 |

小程序用户在 Policy 里仍是 `user`。CloudBase Auth `sub` 映射到 `admin_accounts.auth_uid`。

## 后果

- 前向 SQL：`cloudbase/mysql/20260913000000_align_admin_roles.sql`
- Policy / RBAC 与 SQL CHECK 使用同一套枚举
- `admin-api` 只接受 CloudBase Auth 校验后的 `sub`；禁止把 Bearer 原值或未验签 JWT 当作 `auth_uid`
