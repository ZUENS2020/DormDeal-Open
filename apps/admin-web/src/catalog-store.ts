import { kindNeedsCampus, type SchoolCatalogView, type SchoolPlaceKind, type SchoolPlaceView } from "@dormdeal/contracts";

export function hintMeta(kind: SchoolPlaceKind) {
  if (kind === "college") return { label: "提示", placeholder: "学院简称" };
  if (kind === "building_group") return { label: "提示", placeholder: "南校常用面交" };
  return { label: "提示", placeholder: "海棠餐厅门口" };
}

export function namePlaceholder(kind: SchoolPlaceKind) {
  if (kind === "college") return "电院/信通";
  if (kind === "building_group") return "海棠公寓(1-10号)";
  return "海棠餐厅门口";
}

export function nextPlaceId() {
  const body = crypto.randomUUID().replace(/-/g, "").slice(0, 26);
  return `plc_${body}`.slice(0, 32);
}

export function emptyPlace(catalog: SchoolCatalogView, kind: SchoolPlaceKind): SchoolPlaceView {
  return {
    id: nextPlaceId(),
    schoolId: catalog.schoolId,
    campusId: kindNeedsCampus(kind) ? catalog.campuses[0]?.id ?? null : null,
    kind,
    code: "",
    name: "",
    hint: null,
    sortOrder: 10,
    status: "active",
  };
}
