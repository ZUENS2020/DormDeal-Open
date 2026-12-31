import {
  PROFILE_ID_PATTERN,
  ProfileOverviewViewSchema,
  type ProfileOverviewView,
} from "@dormdeal/contracts";

import { api } from "./runtime";

export function profileOverviewRoute(profileId: string | null | undefined): string {
  const normalized = profileId?.trim() ?? "";
  if (!PROFILE_ID_PATTERN.test(normalized)) return "";
  return `/pages/user-profile/index?profileId=${encodeURIComponent(normalized)}`;
}

export async function loadProfileOverview(
  profileId: string,
  page: { listingsOffset?: number; wantedOffset?: number; limit?: number } = {},
): Promise<ProfileOverviewView> {
  return api.request(
    "profile.overview.get",
    {
      profileId,
      limit: page.limit ?? 30,
      listingsOffset: page.listingsOffset ?? 0,
      wantedOffset: page.wantedOffset ?? 0,
    },
    { decode: (raw) => ProfileOverviewViewSchema.parse(raw) },
  );
}
