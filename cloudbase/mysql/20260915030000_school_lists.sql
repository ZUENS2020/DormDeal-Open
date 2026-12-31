-- Widen school_places.kind so home chips / publish tags / price presets are school-configurable.
-- Forward-only: replace CHECK, do not drop the table. See FORWARD_FIX.md.

ALTER TABLE school_places DROP CHECK chk_sp_kind;

ALTER TABLE school_places
  ADD CONSTRAINT chk_sp_kind
  CHECK (kind IN (
    'building_group',
    'meetup_spot',
    'college',
    'feed_tag',
    'quick_tag',
    'price_preset'
  ));

INSERT INTO school_places (id, school_id, campus_id, kind, code, name, hint, sort_order, status, _openid) VALUES
  ('plc_ft_all', 'sch_xidian', NULL, 'feed_tag', 'all', '全部推荐', NULL, 10, 'active', ''),
  ('plc_ft_eie', 'sch_xidian', NULL, 'feed_tag', 'eie_books', '电院/信通课本', '课本,电院,信通,教材', 20, 'active', ''),
  ('plc_ft_digital', 'sch_xidian', NULL, 'feed_tag', 'peripherals', '数码外设', '数码,键盘,鼠标,充电', 30, 'active', ''),
  ('plc_ft_dorm', 'sch_xidian', NULL, 'feed_tag', 'dorm_gear', '寝室神器', '生活,桌,宿舍', 40, 'active', ''),
  ('plc_ft_exam', 'sch_xidian', NULL, 'feed_tag', 'exam', '考研/考级资料', '考研,课本,词汇', 50, 'active', ''),
  ('plc_ft_bike', 'sch_xidian', NULL, 'feed_tag', 'ride', '代步骑行', '运动,骑行,球', 60, 'active', ''),
  ('plc_qt_notes', 'sch_xidian', NULL, 'quick_tag', 'notes', '附赠手写笔记', NULL, 10, 'active', ''),
  ('plc_qt_nine', 'sch_xidian', NULL, 'quick_tag', 'nine', '九成新完好', NULL, 20, 'active', ''),
  ('plc_qt_clean', 'sch_xidian', NULL, 'quick_tag', 'cleanup', '宿舍清理出空', NULL, 30, 'active', ''),
  ('plc_qt_senior', 'sch_xidian', NULL, 'quick_tag', 'senior', '学长自用', NULL, 40, 'active', ''),
  ('plc_pp_15', 'sch_xidian', NULL, 'price_preset', 'p15', '¥15', '15', 10, 'active', ''),
  ('plc_pp_30', 'sch_xidian', NULL, 'price_preset', 'p30', '¥30', '30', 20, 'active', '')
ON DUPLICATE KEY UPDATE
  name = VALUES(name),
  hint = VALUES(hint),
  sort_order = VALUES(sort_order),
  status = VALUES(status),
  campus_id = VALUES(campus_id);

INSERT INTO schema_migrations (version)
VALUES ('20260915030000_school_lists')
ON DUPLICATE KEY UPDATE version = version;
