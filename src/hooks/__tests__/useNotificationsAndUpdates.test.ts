import { renderHook, act } from "@testing-library/react-native";
import * as Linking from "expo-linking";
import * as Notifications from "expo-notifications";
import { useNotificationsAndUpdates } from "../useNotificationsAndUpdates";
import * as appUpdateChecker from "../../services/updates/appUpdateChecker";

const mockNotificationListeners: ((
  response: Notifications.NotificationResponse,
) => void)[] = [];

jest.mock("expo-notifications", () => ({
  addNotificationResponseReceivedListener: jest.fn((cb) => {
    mockNotificationListeners.push(cb);
    return { remove: jest.fn() };
  }),
  getLastNotificationResponseAsync: jest.fn().mockResolvedValue(null),
  clearLastNotificationResponseAsync: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("expo-linking", () => ({
  addEventListener: jest.fn(() => ({ remove: jest.fn() })),
  getInitialURL: jest.fn().mockResolvedValue(null),
  parse: jest.fn((raw: string) => {
    const withoutScheme = raw.replace(/^moluxis:\/\//, "");
    const [host, queryString] = withoutScheme.split("?");
    const queryParams: Record<string, string> = {};
    if (queryString) {
      for (const pair of queryString.split("&")) {
        const [k, v] = pair.split("=");
        if (k) queryParams[k] = decodeURIComponent(v || "");
      }
    }
    return { hostname: host, path: "", queryParams };
  }),
}));

jest.mock("expo-constants", () => ({
  __esModule: true,
  default: {
    expoConfig: {
      extra: {
        isDevVariant: false,
      },
    },
  },
}));

jest.mock("../../services/notifications/notificationService", () => ({
  setupNotificationChannels: jest.fn().mockResolvedValue(undefined),
  requestNotificationPermission: jest.fn().mockResolvedValue(false),
  scheduleWeeklyMoleculeSpotlight: jest.fn().mockResolvedValue(undefined),
  scheduleBookmarkRetentionReminder: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("../../services/updates/backgroundUpdateTask", () => ({
  registerBackgroundUpdateTask: jest.fn().mockResolvedValue(true),
}));

jest.mock("../../services/updates/updateNoticeService", () => ({
  checkVersionAndTriggerNotice: jest.fn().mockResolvedValue({
    shouldShowModal: false,
    releaseNotes: {
      version: "2.2.1",
      releaseDate: "November 2026",
      features: [],
      improvements: [],
      fixes: [],
    },
  }),
  markCurrentVersionSeen: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("../../services/updates/appUpdateChecker", () => {
  const actual = jest.requireActual("../../services/updates/appUpdateChecker");
  return {
    ...actual,
    checkForAppUpdate: jest.fn().mockResolvedValue(null),
    checkForAppUpdateWithStatus: jest
      .fn()
      .mockResolvedValue({ status: "upToDate" }),
    notifyUpdateAvailable: jest.fn().mockResolvedValue(null),
    getInstalledAppVersion: jest.fn(() => "2.2.1"),
  };
});

describe("useNotificationsAndUpdates", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockNotificationListeners.length = 0;
    (Linking.getInitialURL as jest.Mock).mockResolvedValue(null);
    (
      Notifications.getLastNotificationResponseAsync as jest.Mock
    ).mockResolvedValue(null);
    (appUpdateChecker.getInstalledAppVersion as jest.Mock).mockReturnValue(
      "2.2.1",
    );
  });

  it("handles Linking.getInitialURL() only once even when navigation callbacks recreate on molecule switch", async () => {
    (Linking.getInitialURL as jest.Mock).mockResolvedValue(
      "moluxis://molecule?query=Caffeine",
    );

    const onSelect1 = jest.fn();
    const onSelect2 = jest.fn();
    const onOpenBookmarks = jest.fn();
    const onOpenCategory1 = jest.fn();
    const onOpenCategory2 = jest.fn();

    const { rerender } = renderHook(
      ({ onSelectMolecule, onOpenCategory }) =>
        useNotificationsAndUpdates({
          bookmarks: [],
          onSelectMolecule,
          onOpenBookmarks,
          onOpenCategory,
        }),
      {
        initialProps: {
          onSelectMolecule: onSelect1,
          onOpenCategory: onOpenCategory1,
        },
      },
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(Linking.getInitialURL).toHaveBeenCalledTimes(1);
    expect(onSelect1).toHaveBeenCalledWith("Caffeine");

    // Simulate molecule switch recreating callbacks in App.tsx
    rerender({
      onSelectMolecule: onSelect2,
      onOpenCategory: onOpenCategory2,
    });

    await act(async () => {
      await Promise.resolve();
    });

    expect(Linking.getInitialURL).toHaveBeenCalledTimes(1);
    expect(onSelect2).not.toHaveBeenCalled();
  });

  it("opens UpdateAvailableModal offline on cold-start APP_UPDATE notification tap with synchronous releaseInfoRef", async () => {
    (appUpdateChecker.checkForAppUpdate as jest.Mock).mockResolvedValueOnce(
      null,
    );
    (
      Notifications.getLastNotificationResponseAsync as jest.Mock
    ).mockResolvedValueOnce({
      notification: {
        request: {
          identifier: "update-notif-1",
          content: {
            data: {
              type: "APP_UPDATE",
              url: "moluxis://update",
              version: "2.3.0",
            },
          },
        },
      },
    });

    const { result } = renderHook(() =>
      useNotificationsAndUpdates({
        bookmarks: [],
        onSelectMolecule: jest.fn(),
        onOpenBookmarks: jest.fn(),
        onOpenCategory: jest.fn(),
      }),
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(result.current.showUpdateModal).toBe(true);
    expect(result.current.releaseInfo).toEqual(
      expect.objectContaining({
        version: "2.3.0",
        isNewer: true,
      }),
    );
    expect(appUpdateChecker.checkForAppUpdate).not.toHaveBeenCalled();
  });

  it("ignores stale cold-start APP_UPDATE notification when version is not newer than installed version", async () => {
    (
      Notifications.getLastNotificationResponseAsync as jest.Mock
    ).mockResolvedValueOnce({
      notification: {
        request: {
          identifier: "stale-update-notif",
          content: {
            data: {
              type: "APP_UPDATE",
              url: "moluxis://update",
              version: "2.2.1",
            },
          },
        },
      },
    });

    const { result } = renderHook(() =>
      useNotificationsAndUpdates({
        bookmarks: [],
        onSelectMolecule: jest.fn(),
        onOpenBookmarks: jest.fn(),
        onOpenCategory: jest.fn(),
      }),
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(result.current.showUpdateModal).toBe(false);
    expect(result.current.releaseInfo).toBeNull();
  });

  it("runLiveUpdateCheck throws on error, returns null when up-to-date, and opens modal when newer exists", async () => {
    const { result } = renderHook(() =>
      useNotificationsAndUpdates({
        bookmarks: [],
        onSelectMolecule: jest.fn(),
        onOpenBookmarks: jest.fn(),
        onOpenCategory: jest.fn(),
      }),
    );

    await act(async () => {
      await Promise.resolve();
    });

    // Offline / network error -> throws so AboutModal shows error state
    (
      appUpdateChecker.checkForAppUpdateWithStatus as jest.Mock
    ).mockResolvedValueOnce({
      status: "error",
      error: new Error("Network offline"),
    });
    await act(async () => {
      await expect(result.current.runLiveUpdateCheck()).rejects.toThrow(
        "Network offline",
      );
    });
    expect(result.current.showUpdateModal).toBe(false);

    // Up-to-date -> returns null
    (
      appUpdateChecker.checkForAppUpdateWithStatus as jest.Mock
    ).mockResolvedValueOnce({ status: "upToDate" });
    let liveResult: appUpdateChecker.AppReleaseInfo | null = null;
    await act(async () => {
      liveResult = await result.current.runLiveUpdateCheck();
    });
    expect(liveResult).toBeNull();
    expect(result.current.showUpdateModal).toBe(false);

    // Newer version -> returns info and opens modal
    const newerInfo: appUpdateChecker.AppReleaseInfo = {
      version: "2.4.0",
      releaseTitle: "Moluxis 2.4.0",
      releaseUrl: "https://github.com/ankrypht/Moluxis/releases/tag/v2.4.0",
      isNewer: true,
    };
    (
      appUpdateChecker.checkForAppUpdateWithStatus as jest.Mock
    ).mockResolvedValueOnce({
      status: "available",
      releaseInfo: newerInfo,
    });
    await act(async () => {
      liveResult = await result.current.runLiveUpdateCheck();
    });
    expect(liveResult).toEqual(newerInfo);
    expect(result.current.showUpdateModal).toBe(true);
    expect(result.current.releaseInfo).toEqual(newerInfo);
  });
});
