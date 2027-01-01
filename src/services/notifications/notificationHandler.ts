import * as Notifications from "expo-notifications";

let isHandlerConfigured = false;

/**
 * Configure foreground notification behavior once (idempotent).
 * Kept in a minimal module so cold-start registration in index.ts does not
 * eagerly evaluate notificationService.ts or spotlightMolecules.ts under inlineRequires.
 */
export function ensureNotificationHandler(): void {
  if (isHandlerConfigured) return;
  isHandlerConfigured = true;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldPlaySound: true,
      shouldSetBadge: false,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });
}
