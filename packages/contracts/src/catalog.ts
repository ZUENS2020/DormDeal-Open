import { z } from "zod";

export const SCHOOL_PLACE_KINDS = [
  "building_group",
  "meetup_spot",
  "college",
  "feed_tag",
  "quick_tag",
  "price_preset",
] as const;
export type SchoolPlaceKind = (typeof SCHOOL_PLACE_KINDS)[number];

export const ADMIN_SCHOOL_PLACE_KINDS = ["building_group", "meetup_spot", "college"] as const;
export type AdminSchoolPlaceKind = (typeof ADMIN_SCHOOL_PLACE_KINDS)[number];

export const SCHOOL_PLACE_KIND_LABELS: Record<SchoolPlaceKind, string> = {
  building_group: "楼宇 / 园区",
  meetup_spot: "面交点",
  college: "学院标签",
  feed_tag: "首页分类",
  quick_tag: "发布快标",
  price_preset: "标价预设",
};

export function kindNeedsCampus(kind: SchoolPlaceKind): boolean {
  return kind === "building_group" || kind === "meetup_spot";
}

export const SCHOOL_PLACE_STATUSES = ["active", "disabled"] as const;
export type SchoolPlaceStatus = (typeof SCHOOL_PLACE_STATUSES)[number];

export const SCHOOL_PLACE_ID_PATTERN = /^plc_[0-9A-Za-z_]{1,28}$/;

export const SchoolCampusViewSchema = z.object({
  id: z.string().min(1).max(32),
  code: z.string().min(1).max(32),
  name: z.string().min(1).max(128),
});
export type SchoolCampusView = z.infer<typeof SchoolCampusViewSchema>;

export const SchoolPlaceViewSchema = z.object({
  id: z.string().regex(SCHOOL_PLACE_ID_PATTERN),
  schoolId: z.string().min(1).max(32),
  campusId: z.string().min(1).max(32).nullable(),
  kind: z.enum(SCHOOL_PLACE_KINDS),
  code: z.string().min(1).max(64),
  name: z.string().min(1).max(128),
  hint: z.string().max(128).nullable(),
  sortOrder: z.number().int().min(0).max(9999),
  status: z.enum(SCHOOL_PLACE_STATUSES),
});
export type SchoolPlaceView = z.infer<typeof SchoolPlaceViewSchema>;

export const SchoolCatalogViewSchema = z.object({
  schoolId: z.string().min(1).max(32),
  schoolName: z.string().min(1).max(128),
  schoolShortName: z.string().min(1).max(32),
  campuses: z.array(SchoolCampusViewSchema),
  places: z.array(SchoolPlaceViewSchema),
});
export type SchoolCatalogView = z.infer<typeof SchoolCatalogViewSchema>;

export const CatalogGetInputSchema = z
  .object({
    schoolId: z.string().min(1).max(32).optional(),
  })
  .strict();

export const AdminReplacePlacesInputSchema = z
  .object({
    places: z.array(SchoolPlaceViewSchema).max(200),
  })
  .strict();

export const PILOT_SCHOOL_ID = "sch_xidian";
export const PILOT_SCHOOL_NAME = "西安电子科技大学";
export const PILOT_SCHOOL_SHORT_NAME = "西电";

export const PILOT_CAMPUSES: SchoolCampusView[] = [
  { id: "cmp_xidian_south", code: "south", name: "南校区" },
  { id: "cmp_xidian_north", code: "north", name: "北校区" },
];

function place(
  id: string,
  campusId: string | null,
  kind: SchoolPlaceKind,
  code: string,
  name: string,
  sortOrder: number,
  hint: string | null = null,
): SchoolPlaceView {
  return {
    id,
    schoolId: PILOT_SCHOOL_ID,
    campusId,
    kind,
    code,
    name,
    hint,
    sortOrder,
    status: "active",
  };
}

export const PILOT_SCHOOL_PLACES: SchoolPlaceView[] = [
  place("plc_bg_haitang", "cmp_xidian_south", "building_group", "haitang", "海棠公寓(1-10号)", 10, "海棠苑"),
  place("plc_bg_dingxiang", "cmp_xidian_south", "building_group", "dingxiang", "丁香公寓(1-14号)", 20, "丁香苑"),
  place("plc_bg_zhuyuan", "cmp_xidian_south", "building_group", "zhuyuan", "竹园公寓(1-4号)", 30, "竹园苑"),
  place("plc_bg_gongzi", "cmp_xidian_north", "building_group", "gongzi", "北校区工字楼", 40, "工字楼"),
  place("plc_bg_yanxiu", "cmp_xidian_north", "building_group", "yanxiu", "北校区研宿", 50, "研宿"),
  place("plc_ms_haitang", "cmp_xidian_south", "meetup_spot", "haitang_canteen", "海棠餐厅门口", 10, "南校常用面交"),
  place("plc_ms_dingxiang", "cmp_xidian_south", "meetup_spot", "dingxiang_corridor", "丁香连廊驿站", 20, null),
  place("plc_ms_zhuyuan", "cmp_xidian_south", "meetup_spot", "zhuyuan_express", "竹园快递街", 30, null),
  place("plc_ms_library", "cmp_xidian_south", "meetup_spot", "library_gate", "图书馆正门坪", 40, null),
  place("plc_ms_gongzi", "cmp_xidian_north", "meetup_spot", "gongzi_gate", "工字楼门口", 50, "北校常用面交"),
  place("plc_ms_northmain", "cmp_xidian_north", "meetup_spot", "north_main", "北校区主楼", 60, null),
  place("plc_ms_lecture", "cmp_xidian_north", "meetup_spot", "lecture_hall", "阶梯教室", 70, null),
  place("plc_col_eie", null, "college", "eie", "电院/信通", 10, null),
  place("plc_col_auto", null, "college", "auto", "自动化", 20, null),
  place("plc_col_cs", null, "college", "cs", "计科", 30, null),
  place("plc_ft_all", null, "feed_tag", "all", "全部推荐", 10, null),
  place("plc_ft_eie", null, "feed_tag", "eie_books", "电院/信通课本", 20, "课本,电院,信通,教材"),
  place("plc_ft_digital", null, "feed_tag", "peripherals", "数码外设", 30, "数码,键盘,鼠标,充电"),
  place("plc_ft_dorm", null, "feed_tag", "dorm_gear", "寝室神器", 40, "生活,桌,宿舍"),
  place("plc_ft_exam", null, "feed_tag", "exam", "考研/考级资料", 50, "考研,课本,词汇"),
  place("plc_ft_bike", null, "feed_tag", "ride", "代步骑行", 60, "运动,骑行,球"),
  place("plc_qt_notes", null, "quick_tag", "notes", "附赠手写笔记", 10, null),
  place("plc_qt_nine", null, "quick_tag", "nine", "九成新完好", 20, null),
  place("plc_qt_clean", null, "quick_tag", "cleanup", "宿舍清理出空", 30, null),
  place("plc_qt_senior", null, "quick_tag", "senior", "学长自用", 40, null),
  place("plc_pp_15", null, "price_preset", "p15", "¥15", 10, "15"),
  place("plc_pp_30", null, "price_preset", "p30", "¥30", 20, "30"),
];

export const PILOT_SCHOOL_CATALOG: SchoolCatalogView = {
  schoolId: PILOT_SCHOOL_ID,
  schoolName: PILOT_SCHOOL_NAME,
  schoolShortName: PILOT_SCHOOL_SHORT_NAME,
  campuses: PILOT_CAMPUSES,
  places: PILOT_SCHOOL_PLACES,
};

export function cloneSchoolCatalog(catalog: SchoolCatalogView): SchoolCatalogView {
  return SchoolCatalogViewSchema.parse(JSON.parse(JSON.stringify(catalog)));
}

export function activePlaces(
  catalog: SchoolCatalogView,
  kind: SchoolPlaceKind,
  campusId?: string | null,
): SchoolPlaceView[] {
  return catalog.places
    .filter((item) => item.status === "active" && item.kind === kind)
    .filter((item) => campusId == null || item.campusId == null || item.campusId === campusId)
    .slice()
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "zh"));
}

export function placeById(catalog: SchoolCatalogView, id: string | null | undefined): SchoolPlaceView | null {
  if (!id) return null;
  return catalog.places.find((item) => item.id === id) ?? null;
}

export function campusById(catalog: SchoolCatalogView, id: string | null | undefined): SchoolCampusView | null {
  if (!id) return null;
  return catalog.campuses.find((item) => item.id === id) ?? null;
}

export function campusByCode(catalog: SchoolCatalogView, code: string | null | undefined): SchoolCampusView | null {
  if (!code) return null;
  return catalog.campuses.find((item) => item.code === code) ?? null;
}

export function feedTagKeywords(tag: Pick<SchoolPlaceView, "hint">): string[] {
  if (!tag.hint) return [];
  return tag.hint
    .split(/[,，]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function isUnfilteredFeedTag(tag: Pick<SchoolPlaceView, "code" | "hint">): boolean {
  return tag.code === "all" || feedTagKeywords(tag).length === 0;
}

export function textMatchesFeedTag(text: string, tag: Pick<SchoolPlaceView, "code" | "hint">): boolean {
  if (isUnfilteredFeedTag(tag)) return true;
  return feedTagKeywords(tag).some((key) => text.includes(key));
}

export function findFeedTag(catalog: SchoolCatalogView, name: string | null | undefined): SchoolPlaceView | null {
  const tags = activePlaces(catalog, "feed_tag");
  if (!tags.length) return null;
  return tags.find((item) => item.name === name) ?? tags[0] ?? null;
}

/** Kept for old cache readers. Place/tag presets are no longer filled back in. */
export function mergeMissingPilotPlaces(catalog: SchoolCatalogView): SchoolCatalogView {
  return catalog;
}
