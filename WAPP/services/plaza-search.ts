import { PlazaSearchViewSchema, type PlazaSearchView } from "@dormdeal/contracts";
import { api } from "./runtime";
import type { Campus } from "../features/demo-flows";

export type PlazaKind = "sell" | "want";

function campusCodeOf(campus: Campus): "south" | "north" | undefined {
  if (campus === "南校区") return "south";
  if (campus === "北校区") return "north";
  return undefined;
}

export async function searchPlaza(input: {
  plaza: PlazaKind;
  query: string;
  campus: Campus;
  campusId: string;
}): Promise<PlazaSearchView> {
  const payload = {
    query: input.query,
    campusCode: campusCodeOf(input.campus) ?? null,
  };
  return api.request(input.plaza === "want" ? "wanted.search" : "listing.search", payload, {
    decode: (data) => PlazaSearchViewSchema.parse(data),
  });
}
