import type {
  FavoriteRecord,
  RecommendationInteraction,
  RecommendationProfile,
  RecommendationStore,
  RecommendationTargetType,
  ViewHistoryRecord,
} from "./model.js";

function cloneProfile(profile: RecommendationProfile): RecommendationProfile {
  return {
    ...profile,
    demandShortEmbedding: profile.demandShortEmbedding ? [...profile.demandShortEmbedding] : null,
    demandLongEmbedding: profile.demandLongEmbedding ? [...profile.demandLongEmbedding] : null,
    negativeEmbedding: profile.negativeEmbedding ? [...profile.negativeEmbedding] : null,
    supplyEmbedding: profile.supplyEmbedding ? [...profile.supplyEmbedding] : null,
  };
}

export class MemoryRecommendationStore implements RecommendationStore {
  readonly preferences = new Map<string, boolean>();
  readonly favorites = new Map<string, FavoriteRecord>();
  readonly history = new Map<string, ViewHistoryRecord>();
  readonly profiles = new Map<string, RecommendationProfile>();
  interactions: RecommendationInteraction[] = [];
  readonly dirtyEvents: Array<{ profileId: string; reason: string }> = [];

  private relationKey(profileId: string, listingId: string): string {
    return `${profileId}:${listingId}`;
  }

  private profileKey(profileId: string, model: string): string {
    return `${profileId}:${model}`;
  }

  async getPreference(profileId: string): Promise<boolean> {
    return this.preferences.get(profileId) ?? true;
  }

  async setPreference(profileId: string, enabled: boolean): Promise<void> {
    this.preferences.set(profileId, enabled);
  }

  async isFavorite(profileId: string, listingId: string): Promise<boolean> {
    return this.favorites.has(this.relationKey(profileId, listingId));
  }

  async setFavorite(
    profileId: string,
    listingId: string,
    favorited: boolean,
    now: number,
  ): Promise<boolean> {
    const key = this.relationKey(profileId, listingId);
    const existed = this.favorites.has(key);
    if (favorited) this.favorites.set(key, { profileId, listingId, createdAt: now });
    else this.favorites.delete(key);
    return existed !== favorited;
  }

  async listFavorites(profileId: string, limit: number): Promise<FavoriteRecord[]> {
    return [...this.favorites.values()]
      .filter((row) => row.profileId === profileId)
      .sort((a, b) => b.createdAt - a.createdAt || b.listingId.localeCompare(a.listingId))
      .slice(0, limit)
      .map((row) => ({ ...row }));
  }

  async countFavorites(profileId: string): Promise<number> {
    return [...this.favorites.values()].filter((row) => row.profileId === profileId).length;
  }

  async upsertHistory(profileId: string, listingId: string, now: number): Promise<void> {
    const key = this.relationKey(profileId, listingId);
    const current = this.history.get(key);
    this.history.set(key, {
      profileId,
      listingId,
      lastViewedAt: now,
      viewCount: (current?.viewCount ?? 0) + 1,
    });
  }

  async listHistory(profileId: string, limit: number): Promise<ViewHistoryRecord[]> {
    return [...this.history.values()]
      .filter((row) => row.profileId === profileId)
      .sort((a, b) => b.lastViewedAt - a.lastViewedAt || b.listingId.localeCompare(a.listingId))
      .slice(0, limit)
      .map((row) => ({ ...row }));
  }

  async countHistory(profileId: string): Promise<number> {
    return [...this.history.values()].filter((row) => row.profileId === profileId).length;
  }

  async clearHistoryAndImplicitInteractions(profileId: string): Promise<void> {
    for (const [key, row] of this.history) {
      if (row.profileId === profileId) this.history.delete(key);
    }
    this.interactions = this.interactions.filter(
      (row) =>
        row.profileId !== profileId || (row.action !== "view" && row.action !== "search_click"),
    );
  }

  async appendInteraction(interaction: RecommendationInteraction): Promise<void> {
    this.interactions.push({
      ...interaction,
      metadata: interaction.metadata ? { ...interaction.metadata } : null,
    });
  }

  async listRecentInteractions(
    profileId: string,
    since: number,
    limit: number,
  ): Promise<RecommendationInteraction[]> {
    return this.interactions
      .filter((row) => row.profileId === profileId && row.createdAt >= since)
      .sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id))
      .slice(0, limit)
      .map((row) => ({
        ...row,
        metadata: row.metadata ? { ...row.metadata } : null,
      }));
  }

  async hiddenTargetIds(
    profileId: string,
    targetType: RecommendationTargetType,
    since: number,
  ): Promise<Set<string>> {
    return new Set(
      this.interactions
        .filter(
          (row) =>
            row.profileId === profileId &&
            row.targetType === targetType &&
            row.action === "hide" &&
            row.createdAt >= since,
        )
        .map((row) => row.targetId),
    );
  }

  async getProfile(profileId: string, model: string): Promise<RecommendationProfile | null> {
    const row = this.profiles.get(this.profileKey(profileId, model));
    return row ? cloneProfile(row) : null;
  }

  async upsertProfile(profile: RecommendationProfile): Promise<void> {
    this.profiles.set(this.profileKey(profile.profileId, profile.model), cloneProfile(profile));
  }

  async listProfilesNeedingRebuild(model: string, limit: number): Promise<string[]> {
    const latest = new Map<string, number>();
    for (const row of this.interactions) {
      latest.set(row.profileId, Math.max(latest.get(row.profileId) ?? 0, row.createdAt));
    }
    return [...latest.entries()]
      .filter(([profileId, at]) => {
        const profile = this.profiles.get(this.profileKey(profileId, model));
        return !profile || profile.computedAt < at;
      })
      .sort((a, b) => b[1] - a[1])
      .slice(0, limit)
      .map(([profileId]) => profileId);
  }

  async enqueueProfileDirty(profileId: string, reason: string): Promise<void> {
    if (!this.dirtyEvents.some((row) => row.profileId === profileId)) {
      this.dirtyEvents.push({ profileId, reason });
    }
  }
}
