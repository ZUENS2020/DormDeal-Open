import {
  NotificationListViewSchema,
  NotificationReadViewSchema,
  type NotificationListView,
} from "@dormdeal/contracts";

import { api } from "./runtime";

export function listNotifications(
  input: {
    cursor?: string;
    limit?: number;
  } = {},
): Promise<NotificationListView> {
  return api.request("notification.list", input, {
    decode: (value) => NotificationListViewSchema.parse(value),
  });
}

export function readNotification(notificationId: string) {
  return api.request(
    "notification.read",
    { notificationId },
    {
      decode: (value) => NotificationReadViewSchema.parse(value),
    },
  );
}

export function readAllNotifications() {
  return api.request(
    "notification.read",
    { all: true },
    {
      decode: (value) => NotificationReadViewSchema.parse(value),
    },
  );
}
