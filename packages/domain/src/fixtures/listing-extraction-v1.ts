import type { ListingExtractionResultV1 } from "@dormdeal/contracts";

const samples = [
  "台灯", "电风扇", "显示器", "键盘", "鼠标", "耳机", "书架", "收纳箱", "水杯", "雨伞",
  "自行车", "篮球", "羽毛球拍", "吉他", "计算器", "教科书", "平板支架", "路由器", "插线板", "吹风机",
  "衣架", "床帘", "保温杯", "加湿器", "充电宝", "小冰箱", "行李箱", "运动鞋", "背包", "数据线",
] as const;

/** Fixed, privacy-free staging fixtures for the 30-item AI extraction regression. */
export const LISTING_EXTRACTION_V1_FIXTURES: ListingExtractionResultV1[] = samples.map((title, index) => ({
  schemaVersion: 1,
  title: { value: `九成新${title}`, confidence: 0.9, evidence: [{ mediaId: `media_fixture_${index + 1}` }] },
  description: { value: `${title}功能正常，支持当面确认。`, confidence: 0.8, evidence: [{ mediaId: `media_fixture_${index + 1}` }] },
  price: { value: 10 + index, confidence: 0.85, evidence: [{ mediaId: `media_fixture_${index + 1}` }] },
  itemCondition: { value: "九成新", confidence: 0.72, evidence: [{ mediaId: `media_fixture_${index + 1}` }] },
  categorySuggestion: { value: "日用", confidence: 0.61, evidence: [{ mediaId: `media_fixture_${index + 1}` }] },
  attributes: [],
  warnings: index % 5 === 0 ? ["请确认图片中的规格和价格"] : [],
}));
