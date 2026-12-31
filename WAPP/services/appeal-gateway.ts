import type { ListingAppealCreateInput, ListingAppealCreateResult } from "@dormdeal/contracts";
import { ListingAppealCreateResultSchema } from "@dormdeal/contracts";

import { api } from "./runtime";

export async function createListingAppeal(
  input: ListingAppealCreateInput,
): Promise<ListingAppealCreateResult> {
  return api.request("listing.appeal.create", input, {
    decode: (row) => ListingAppealCreateResultSchema.parse(row),
  });
}
