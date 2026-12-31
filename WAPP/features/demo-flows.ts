import { isUnfilteredFeedTag, rankByCampusEmbedding, textMatchesFeedTag, type SchoolPlaceView } from "@dormdeal/contracts";

export type Campus = "南校区" | "北校区" | "不限";

export type DemoListing = {
  id: string;
  title: string;
  category: string;
  price: number;
  originalPrice?: number;
  campus: Exclude<Campus, "不限">;
  campusId: string;
  buildingGroupId: string;
  meetupSpotId: string;
  locationLabel: string;
  condition: string;
  badge: string;
  hint: string;
  tags: string[];
  tone: "books" | "digital" | "daily";
  description: string;
};

export const DEMO_LISTINGS: DemoListing[] = [
  {
    id: "demo_1",
    title: "《信号与线性系统分析》管致中 第5版",
    category: "课本",
    price: 22,
    originalPrice: 49,
    campus: "南校区",
    campusId: "cmp_xidian_south",
    buildingGroupId: "plc_bg_haitang",
    meetupSpotId: "plc_ms_haitang",
    locationLabel: "南校·海棠3号",
    condition: "九成新",
    badge: "95新",
    hint: "同楼可送",
    tags: ["电院推荐", "附实验报告"],
    tone: "books",
    description: "少量笔记，海棠楼下可面交。",
  },
  {
    id: "demo_2",
    title: "树莓派 4B (4G) 嵌入式套件 + 亚克力外壳",
    category: "数码",
    price: 210,
    campus: "南校区",
    campusId: "cmp_xidian_south",
    buildingGroupId: "plc_bg_zhuyuan",
    meetupSpotId: "plc_ms_zhuyuan",
    locationLabel: "南校·竹园1号",
    condition: "八成新",
    badge: "竞赛退役",
    hint: "当面验机",
    tags: ["信通/计科", "带电源套件"],
    tone: "digital",
    description: "竞赛退役套件，当面验机。",
  },
  {
    id: "demo_3",
    title: "宿舍床上折叠升降桌 考研通宵必备",
    category: "生活",
    price: 28,
    originalPrice: 65,
    campus: "北校区",
    campusId: "cmp_xidian_north",
    buildingGroupId: "plc_bg_gongzi",
    meetupSpotId: "plc_ms_gongzi",
    locationLabel: "北校·工字楼",
    condition: "九成新",
    badge: "9成新",
    hint: "毕业出清",
    tags: ["寝室神器", "送床边挂篮"],
    tone: "daily",
    description: "结构稳固，适合床上使用。",
  },
  {
    id: "demo_4",
    title: "考研英语词汇书",
    category: "课本",
    price: 12,
    campus: "北校区",
    campusId: "cmp_xidian_north",
    buildingGroupId: "plc_bg_yanxiu",
    meetupSpotId: "plc_ms_lecture",
    locationLabel: "北校·研宿",
    condition: "九成新",
    badge: "九成新",
    hint: "随时自提",
    tags: ["考研资料"],
    tone: "books",
    description: "无缺页，只有封面写名。",
  },
  {
    id: "demo_5",
    title: "小米充电宝 10000mAh",
    category: "数码",
    price: 55,
    campus: "南校区",
    campusId: "cmp_xidian_south",
    buildingGroupId: "plc_bg_dingxiang",
    meetupSpotId: "plc_ms_dingxiang",
    locationLabel: "南校·丁香7号",
    condition: "八成新",
    badge: "能用",
    hint: "随时自提",
    tags: ["外设数码"],
    tone: "digital",
    description: "接口正常，仅有轻微使用痕迹。",
  },
  {
    id: "demo_6",
    title: "罗技 K380 多设备蓝牙键盘 纯深灰",
    category: "数码",
    price: 55,
    originalPrice: 129,
    campus: "南校区",
    campusId: "cmp_xidian_south",
    buildingGroupId: "plc_bg_dingxiang",
    meetupSpotId: "plc_ms_library",
    locationLabel: "南校·丁香7号",
    condition: "几乎全新",
    badge: "99新",
    hint: "随时自提",
    tags: ["外设数码", "原盒包装"],
    tone: "digital",
    description: "几乎全新，图书馆门口可面交。",
  },
  {
    id: "demo_7",
    title: "二手折叠自行车 可进宿舍电梯",
    category: "运动",
    price: 180,
    originalPrice: 499,
    campus: "南校区",
    campusId: "cmp_xidian_south",
    buildingGroupId: "plc_bg_haitang",
    meetupSpotId: "plc_ms_library",
    locationLabel: "南校·海棠3号",
    condition: "八成新",
    badge: "可骑走",
    hint: "当面试骑",
    tags: ["代步骑行", "毕业出清"],
    tone: "daily",
    description: "闸把正常，海棠到图书馆通勤用过一学期。",
  },
];

export type DemoWanted = {
  id: string;
  title: string;
  body: string;
  budget: number;
  urgent: boolean;
  tag: string;
  campus: Exclude<Campus, "不限">;
  campusId: string;
  buildingGroupId: string;
  locationLabel: string;
  college: string;
  action: string;
  replies: string;
};

export const DEMO_WANTED: DemoWanted[] = [
  {
    id: "want_1",
    title: "《模拟电子技术基础》（西电版·孙肖子主编）",
    body: "下周模电期末大考，求带学长重点划线、课后题勾画清楚的正版课本！今晚可直接在丁香2号楼下刷卡交接。",
    budget: 25,
    urgent: true,
    tag: "专业核心课",
    campus: "南校区",
    campusId: "cmp_xidian_south",
    buildingGroupId: "plc_bg_dingxiang",
    locationLabel: "南校区 · 丁香2号楼",
    college: "电院/信通",
    action: "我有闲置课本 · 出给他",
    replies: "已有 2 位同学响应",
  },
  {
    id: "want_2",
    title: "逻辑分析仪 / 示波器高频探头 或 51实验箱",
    body: "电类综合实验周抓波形应急，USB逻辑分析仪或51单片机最小系统板均可。借用两周支付租金或直接买下都行。",
    budget: 80,
    urgent: true,
    tag: "信通 / 自动化",
    campus: "南校区",
    campusId: "cmp_xidian_south",
    buildingGroupId: "plc_bg_haitang",
    locationLabel: "南校区 · 海棠7号楼",
    college: "自动化",
    action: "手头有设备 · 楼下支援",
    replies: "18分钟前发布",
  },
  {
    id: "want_3",
    title: "二手八九成新米家电热水壶 或 宿管合规吹风机",
    body: "刚换寝室缺生活用品，要求加热底座无故障、线材无破损。竹园3号楼大厅随时可验货自提。",
    budget: 35,
    urgent: false,
    tag: "寝室生活",
    campus: "南校区",
    campusId: "cmp_xidian_south",
    buildingGroupId: "plc_bg_zhuyuan",
    locationLabel: "南校区 · 竹园3号楼",
    college: "计科",
    action: "我有闲置 · 出给他",
    replies: "1小时前发布",
  },
];

export function findDemoListing(id: string) {
  return DEMO_LISTINGS.find((item) => item.id === id) ?? null;
}

export function findDemoWanted(id: string) {
  return DEMO_WANTED.find((item) => item.id === id) ?? null;
}

const categoryRules: Array<[string, RegExp]> = [
  ["课本", /书|教材|课本|考研|词汇|信号|模电/],
  ["数码", /电脑|平板|手机|鼠标|键盘|耳机|充电|相机|树莓派|示波器/],
  ["运动", /球|拍|运动|健身|瑜伽/],
  ["生活", /桌|椅|灯|衣|宿舍|收纳|生活|水壶|吹风/],
];

function normalized(value: string) {
  return value.trim().replace(/\s+/g, " ");
}

function inferCategory(value: string) {
  return categoryRules.find(([, rule]) => rule.test(value))?.[0] ?? "其他";
}

function inferCampus(value: string): Campus {
  if (/北校区|雁塔/.test(value)) return "北校区";
  if (/南校区|长安/.test(value)) return "南校区";
  return "不限";
}

function inferAmount(value: string) {
  const match = value.match(/(\d+(?:\.\d{1,2})?)\s*(?:元|块)/);
  return match?.[1] ?? "";
}

export function buildListingDraft(description: string) {
  const value = normalized(description);
  const title = value.split(/[，。,.！!？?]/)[0].slice(0, 24) || "一件校园闲置";
  const condition = /全新/.test(value) ? "全新" : /九成|九新/.test(value) ? "九成新" : /七成|七新/.test(value) ? "七成新" : "八成新";
  return { title, category: inferCategory(value), price: inferAmount(value), campus: inferCampus(value), condition };
}

export function buildWantedDraft(description: string, budget: string, campus: Campus) {
  const value = normalized(description);
  return {
    title: value.split(/[，。,.！!？?]/)[0].slice(0, 30) || "一条校园求购",
    category: inferCategory(value),
    budget: budget.trim() || inferAmount(value),
    campus: campus === "不限" ? inferCampus(value) : campus,
  };
}

export function listingHaystack(item: DemoListing) {
  return `${item.title} ${item.category} ${item.tags.join(" ")} ${item.description} ${item.badge}`;
}

export function listingMatchesQuery(item: DemoListing, query: string) {
  if (!normalized(query)) return true;
  const ranked = rankByCampusEmbedding(query, [{ item, text: listingHaystack(item) }]);
  return (ranked[0]?.score ?? 0) >= 0.16;
}

export function filterDemoListings(
  query: string,
  category: string,
  campus: Campus,
  feedTag: SchoolPlaceView | null = null,
) {
  const hard = DEMO_LISTINGS.filter((item) => {
    const categoryOk = feedTag
      ? listingMatchesFeedTag(item, feedTag)
      : category === "全部" || category === "全部推荐" || item.category === category;
    return categoryOk && (campus === "不限" || item.campus === campus);
  });
  if (!normalized(query)) return hard;
  return rankByCampusEmbedding(
    query,
    hard.map((item) => ({ item, text: listingHaystack(item) })),
  )
    .filter((row) => row.score >= 0.16)
    .map((row) => row.item);
}

export function filterDemoWanted(
  campusId: string,
  query = "",
  feedTag: SchoolPlaceView | null = null,
) {
  const hard = DEMO_WANTED.filter((item) => {
    if (campusId !== "all" && item.campusId !== campusId) return false;
    const haystack = `${item.title} ${item.body} ${item.tag} ${item.locationLabel} ${item.college}`;
    if (feedTag && !isUnfilteredFeedTag(feedTag) && !textMatchesFeedTag(haystack, feedTag)) return false;
    return true;
  });
  if (!normalized(query)) return hard;
  return rankByCampusEmbedding(
    query,
    hard.map((item) => ({
      item,
      text: `${item.title} ${item.body} ${item.tag} ${item.locationLabel} ${item.college}`,
    })),
  )
    .filter((row) => row.score >= 0.16)
    .map((row) => row.item);
}

export function listingMatchesFeedTag(item: DemoListing, tag: SchoolPlaceView | null | undefined) {
  if (!tag || isUnfilteredFeedTag(tag)) return true;
  return textMatchesFeedTag(listingHaystack(item), tag);
}

export type RecommendedListing = DemoListing & { reasons: string[] };

const SCENE_REASON: Record<string, string> = {
  课本: "开学常用",
  数码: "宿舍常用",
  生活: "宿舍场景",
  运动: "课后活动",
};

/** Local, explainable ranking for the home feed. Same-campus first; not price-only. */
export function recommendDemoListings(
  preferredCampus: Exclude<Campus, "不限"> = "南校区",
  category: string | SchoolPlaceView = "全部",
  buildingGroupId: string | null = null,
): RecommendedListing[] {
  const tag = typeof category === "object" ? category : null;
  const categoryName = typeof category === "string" ? category : category.name;
  return DEMO_LISTINGS.filter((item) => {
    const categoryOk = tag
      ? listingMatchesFeedTag(item, tag)
      : categoryName === "全部" ||
        categoryName === "全部推荐" ||
        item.category === categoryName ||
        item.tags.some((label) => label.includes(categoryName));
    const buildingOk = !buildingGroupId || item.buildingGroupId === buildingGroupId;
    return categoryOk && buildingOk;
  })
    .map((item) => {
      const reasons: string[] = [];
      reasons.push(item.campus === preferredCampus ? "同校区" : "本校可面交");
      const scene = SCENE_REASON[item.category];
      if (scene) reasons.push(scene);
      if (item.price <= 20) reasons.push("接近常见求购预算");
      return { ...item, reasons: reasons.slice(0, 3) };
    })
    .sort((a, b) => {
      const campusDelta =
        Number(b.campus === preferredCampus) - Number(a.campus === preferredCampus);
      if (campusDelta) return campusDelta;
      if (a.category !== b.category) return a.category.localeCompare(b.category, "zh");
      return a.id.localeCompare(b.id);
    });
}
