import type { Campus } from "../demo-flows";

export function campusCode(campus: Campus): "south" | "north" | null {
  if (campus === "南校区") return "south";
  if (campus === "北校区") return "north";
  return null;
}

export function campusFromCode(code: "south" | "north" | null): Campus {
  return code === "north" ? "北校区" : "南校区";
}
