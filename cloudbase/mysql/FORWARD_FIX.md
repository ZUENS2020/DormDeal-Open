# MySQL 只向前修

本目录的 SQL 是 CloudBase MySQL 基线，**禁止 rollback 删列 / 删表**。

## 规则

1. 发现错误时新增一个更晚时间戳的 `YYYYMMDDHHMMSS_*.sql`，只 `ADD COLUMN` / `ADD INDEX` / 回填数据。
2. 不要 `DROP COLUMN`。废弃列改名或停止写入，并在本文件追加说明。
3. `deal_events` 与 `audit_logs` 只追加，不提供业务 UPDATE。
4. 每张新表必须含 `_openid VARCHAR(64) NOT NULL DEFAULT ''`。
5. 应用后用 `SHOW TABLES` / `SHOW CREATE TABLE` 回读，不要假设本地文件等于线上。

## 已知前向修补点

- `listings` 一帖一件：无库存列。若误加库存，新增 migration 停止写入该列，而不是删列。
- `entity_embeddings.embedding` 当前为 JSON。4096 维 TokenHub 向量序列化后超过旧的 16KB SQL 绑定上限，写路会 `invalid_sql_param`；绑定上限已提到 256KB。若日后提供向量类型，新增列并双写，再切查询。
- 一个 listing 同时最多一个有效 reserved deal：MVP 由事务 + 状态机保证；不要用破坏历史行的 UNIQUE 覆盖所有 status。
- 保留字规避：`category_attribute_definitions.attr_key`、`idempotency_keys.idem_key`、`feature_flags.flag_key`、`listings.item_condition`。语义仍对应设计中的 `key` / `condition`。
- `admin_accounts.role` 已从 `moderator/admin/superadmin` 对齐冻结 Spec 的 `reviewer/moderator/school_admin/platform_admin`（`20260913000000_align_admin_roles.sql`）。
- OpenID HMAC 已增加密钥版本列和不可逆密钥指纹登记表；轮换必须保留上一版本的密钥直到旧版本计数归零（`20260913050000_identity_security_closeout.sql`）。
- `approved` 校园认证必须有 `expires_at`；历史空值已前向标记为 `expired`（`20260913050000_identity_security_closeout.sql`）。
- Phase 2 商品闭环增加 `media_upload_sessions`、`listing_status_history`，以及 `listings.feedback` / `feedback_message`（`20260915000000_phase2_listing_loop.sql`、`20260915010000_listing_feedback.sql`）。
- 学校楼宇 / 面交点 / 学院 / 首页分类 / 发布快标 / 标价预设已全部停用，发布只区分南北校区（`20260918180000_disable_place_presets.sql`）。
- 出售草稿的标价预设只保留数字价；`plc_pp_coffee`（送咖啡）前向停用（`20260915040000_disable_coffee_preset.sql`）。
- 西电 IDS：`campus_verifications` 增加姓名密文、绑定/解绑时间、approved 一对一槽位；`campus_ids_states` / `campus_ids_tickets` 防重放；status 增补 `revoked`（`20260915070000_campus_ids.sql`）。
- 求购发布增加 `wanted_requests.title` / `meetup_spot_id` 与 `wanted_media`（`20260915080000_wanted_publish.sql`）。广场搜索仍用 `entity_embeddings` JSON + 内存 cosine，不依赖 pgvector。
- Phase 2 聊天锁定：`im_contexts` 增加双方确认时间与 `deal_id`；`chat_messages` 存 BFF 文本；`deals.accepted_offer_id` 改为可空，当前锁定不创建 Offer（`20260918000000_chat_lock.sql`）。
- 求购聊天：`im_contexts.listing_id` / `deals.listing_id` 改为可空并增加 `wanted_id`；`wanted_requests.status` 增补 `reserved`（`20260918100000_wanted_chat.sql`）。
- rec-v1 新增 `recommendation_profiles` / `recommendation_preferences`，行为事实继续使用 `interactions`、`favorites`、`view_history`，推荐向量以 `listing_interest` / `wanted_interest` 逻辑类型复用 `entity_embeddings`（`20260921210000_recommendation_v1.sql`）。
- 卖家申诉：`listing_appeals`（`20260921220000_listing_appeals.sql`）；`needs_edit`/`blocked` 可 `listing.appeal.create`，回到 `moderation_pending` 等人审，不自动再跑 AI。
- Offer 生命周期查询索引（`20261030000000_offer_lifecycle_indexes.sql`）：为过期扫描增加 `offers(status, expires_at)`，为已接受出价查询增加显式 `deals(accepted_offer_id)`。按文件名顺序应用，无数据回填；原生 MySQL 可能自动以显式索引替换外键创建的隐式索引。DATETIME 继续存 UTC，历史由旧版 `FROM_UNIXTIME` 写入的到期时间须在确认当时 session time_zone 后另做审计修复，不能盲目全表减八小时。
- Offer create 采用 `INSERT ... SELECT FROM listings LEFT JOIN offers ... FOR UPDATE`：显式锁定源 Listing，并用直接 anti-join 检查 live offer，避免依赖隔离级别默认的源表读锁和目标表子查询兼容性。参考 [MySQL 锁行为](https://dev.mysql.com/doc/refman/8.4/en/innodb-locks-set.html) 与 [子查询限制](https://dev.mysql.com/doc/refman/8.4/en/subquery-restrictions.html)。这是源码层面的兼容性加固，不表示旧实现已被实测证明无效；READ COMMITTED / REPEATABLE READ 的真实并发测试仍是上线门禁，内存测试不能替代。
