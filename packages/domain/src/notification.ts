import type { NotificationItem, NotificationListView } from "@dormdeal/contracts";

export type NotificationPage = {
  items: NotificationItem[];
  nextCursor: string | null;
};

export interface NotificationStore {
  list(profileId: string, input: { cursor?: string; limit: number }): Promise<NotificationPage>;
  countUnread(profileId: string): Promise<number>;
  markRead(profileId: string, notificationId?: string): Promise<number>;
}

export async function listNotifications(
  store: NotificationStore,
  profileId: string,
  input: { cursor?: string; limit?: number },
): Promise<NotificationListView> {
  const page = await store.list(profileId, {
    ...(input.cursor ? { cursor: input.cursor } : {}),
    limit: input.limit ?? 20,
  });
  return { ...page, unreadCount: await store.countUnread(profileId) };
}

export async function readNotifications(
  store: NotificationStore,
  profileId: string,
  input: { notificationId?: string; all?: true },
) {
  const updated = await store.markRead(profileId, input.all ? undefined : input.notificationId);
  return { updated, unreadCount: await store.countUnread(profileId) };
}

export class MemoryNotificationStore implements NotificationStore {
  private readonly items: NotificationItem[] = [];

  seed(item: NotificationItem): void {
    this.items.push(structuredClone(item));
    this.items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async list(profileId: string, input: { cursor?: string; limit: number }) {
    void profileId;
    const start = input.cursor
      ? Math.max(0, this.items.findIndex((item) => item.notificationId === input.cursor) + 1)
      : 0;
    const items = this.items.slice(start, start + input.limit).map((item) => structuredClone(item));
    return {
      items,
      nextCursor:
        start + input.limit < this.items.length ? (items.at(-1)?.notificationId ?? null) : null,
    };
  }

  async countUnread(): Promise<number> {
    return this.items.filter((item) => item.readAt === null).length;
  }

  async markRead(_profileId: string, notificationId?: string): Promise<number> {
    let updated = 0;
    for (const item of this.items) {
      if (item.readAt || (notificationId && item.notificationId !== notificationId)) continue;
      item.readAt = new Date().toISOString();
      updated += 1;
    }
    return updated;
  }
}
