import { listingStatusLabel } from "../../services/listing-map";
import type { DraftPick } from "./state";

export function toDraftPick(item: {
  id: string;
  title?: string | null;
  price?: unknown;
  status: string;
}): DraftPick {
  return {
    listingId: item.id,
    title: item.title?.trim() || "未命名草稿",
    price: item.price != null && item.price !== "" ? String(item.price) : "",
    statusLabel: listingStatusLabel(item.status),
  };
}
