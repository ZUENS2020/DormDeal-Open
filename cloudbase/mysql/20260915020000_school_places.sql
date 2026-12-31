-- School-configurable campuses stay in `campuses`; this table holds buildings, meetup spots, and colleges.
-- Forward-only. See FORWARD_FIX.md.

CREATE TABLE IF NOT EXISTS school_places (
  id VARCHAR(32) NOT NULL,
  school_id VARCHAR(32) NOT NULL,
  campus_id VARCHAR(32) NULL,
  kind VARCHAR(24) NOT NULL,
  code VARCHAR(64) NOT NULL,
  name VARCHAR(128) NOT NULL,
  hint VARCHAR(128) NULL,
  sort_order INT NOT NULL DEFAULT 0,
  status VARCHAR(24) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  UNIQUE KEY uk_school_places_code (school_id, kind, code),
  KEY idx_school_places_campus (campus_id, kind, status, sort_order),
  CONSTRAINT fk_sp_school FOREIGN KEY (school_id) REFERENCES schools (id),
  CONSTRAINT fk_sp_campus FOREIGN KEY (campus_id) REFERENCES campuses (id),
  CONSTRAINT chk_sp_kind CHECK (kind IN ('building_group', 'meetup_spot', 'college')),
  CONSTRAINT chk_sp_status CHECK (status IN ('active', 'disabled'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE listings
  ADD COLUMN meetup_spot_id VARCHAR(32) NULL AFTER campus_id;

ALTER TABLE listings
  ADD CONSTRAINT fk_listings_meetup_spot FOREIGN KEY (meetup_spot_id) REFERENCES school_places (id);

INSERT INTO school_places (id, school_id, campus_id, kind, code, name, hint, sort_order, status, _openid) VALUES
  ('plc_bg_haitang', 'sch_xidian', 'cmp_xidian_south', 'building_group', 'haitang', '海棠公寓(1-10号)', '海棠苑', 10, 'active', ''),
  ('plc_bg_dingxiang', 'sch_xidian', 'cmp_xidian_south', 'building_group', 'dingxiang', '丁香公寓(1-14号)', '丁香苑', 20, 'active', ''),
  ('plc_bg_zhuyuan', 'sch_xidian', 'cmp_xidian_south', 'building_group', 'zhuyuan', '竹园公寓(1-4号)', '竹园苑', 30, 'active', ''),
  ('plc_bg_gongzi', 'sch_xidian', 'cmp_xidian_north', 'building_group', 'gongzi', '北校区工字楼', '工字楼', 40, 'active', ''),
  ('plc_bg_yanxiu', 'sch_xidian', 'cmp_xidian_north', 'building_group', 'yanxiu', '北校区研宿', '研宿', 50, 'active', ''),
  ('plc_ms_haitang', 'sch_xidian', 'cmp_xidian_south', 'meetup_spot', 'haitang_canteen', '海棠餐厅门口', '南校常用面交', 10, 'active', ''),
  ('plc_ms_dingxiang', 'sch_xidian', 'cmp_xidian_south', 'meetup_spot', 'dingxiang_corridor', '丁香连廊驿站', NULL, 20, 'active', ''),
  ('plc_ms_zhuyuan', 'sch_xidian', 'cmp_xidian_south', 'meetup_spot', 'zhuyuan_express', '竹园快递街', NULL, 30, 'active', ''),
  ('plc_ms_library', 'sch_xidian', 'cmp_xidian_south', 'meetup_spot', 'library_gate', '图书馆正门坪', NULL, 40, 'active', ''),
  ('plc_ms_gongzi', 'sch_xidian', 'cmp_xidian_north', 'meetup_spot', 'gongzi_gate', '工字楼门口', '北校常用面交', 50, 'active', ''),
  ('plc_ms_northmain', 'sch_xidian', 'cmp_xidian_north', 'meetup_spot', 'north_main', '北校区主楼', NULL, 60, 'active', ''),
  ('plc_ms_lecture', 'sch_xidian', 'cmp_xidian_north', 'meetup_spot', 'lecture_hall', '阶梯教室', NULL, 70, 'active', ''),
  ('plc_col_eie', 'sch_xidian', NULL, 'college', 'eie', '电院/信通', NULL, 10, 'active', ''),
  ('plc_col_auto', 'sch_xidian', NULL, 'college', 'auto', '自动化', NULL, 20, 'active', ''),
  ('plc_col_cs', 'sch_xidian', NULL, 'college', 'cs', '计科', NULL, 30, 'active', '')
ON DUPLICATE KEY UPDATE
  name = VALUES(name),
  hint = VALUES(hint),
  sort_order = VALUES(sort_order),
  status = VALUES(status),
  campus_id = VALUES(campus_id);

INSERT INTO schema_migrations (version)
VALUES ('20260915020000_school_places')
ON DUPLICATE KEY UPDATE version = version;
