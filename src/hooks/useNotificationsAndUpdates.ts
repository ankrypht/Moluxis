import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import * as Notifications from "expo-notifications";
import * as Linking from "expo-linking";
import Constants from "expo-constants";
import { AppReleaseInfo } from "../constants/distributions";
import { FeaturedCategoryKey } from "../constants/featuredMolecules";
import { SavedCompoundItem } from "../types";
import {
  requestNotificationPermission,
  scheduleBookmarkRetentionReminder,
  scheduleWeeklyMoleculeSpotlight,
  setupNotificationChannels,
} from "../services/notifications/notificationService";
import {
  checkForAppUpdate,
  checkForAppUpdateWithStatus,
  compareSemver,
  getInstalledAppVersion,
  notifyUpdateAvailable,
} from "../services/updates/appUpdateChecker";
import { registerBackgroundUpdateTask } from "../services/updates/backgroundUpdateTask";
import {
  ReleaseHighlight,
  checkVersionAndTriggerNotice,
  markCurrentVersionSeen,
} from "../services/updates/updateNoticeService";

export const IS_DEV_TEST_ENABLED =
  __DEV__ || Boolean(Constants.expoConfig?.extra?.isDevVariant);

function createMockReleaseInfo(): AppReleaseInfo {
  return {
    version: "9.9.0",
    releaseTitle: "Moluxis v9.9.0 (Play Store Preview)",
    releaseUrl: "https://github.com/ankrypht/Moluxis/releases/latest",
    isNewer: true,
  };
}

const VALID_CATEGORIES = new Set<FeaturedCategoryKey>([
  "biochemicals",
  "medicinal",
  "crystals",
]);

export interface UseNotificationsAndUpdatesOptions {
  bookmarks: SavedCompoundItem[];
  isLoadingStorage?: boolean;
  onSelectMolecule: (query: string) => void;
  onOpenBookmarks: () => void;
  onOpenCategory: (category: FeaturedCategoryKey) => void;
}

function getBookmarksSignature(bookmarks: SavedCompoundItem[]): string {
  if (!bookmarks.length) return "";
  return bookmarks
    .map((b) => `${b.cid || ""}:${b.name}:${b.timestamp || 0}`)
    .join("|");
}

export function useNotificationsAndUpdates({
  bookmarks,
  isLoadingStorage = false,
  onSelectMolecule,
  onOpenBookmarks,
  onOpenCategory,
}: UseNotificationsAndUpdatesOptions) {
  const [releaseInfo, setReleaseInfo] = useState<AppReleaseInfo | null>(null);
  const [showUpdateModal, setShowUpdateModal] = useState(false);

  const [whatsNewNotes, setWhatsNewNotes] = useState<ReleaseHighlight | null>(
    null,
  );
  const [showWhatsNewModal, setShowWhatsNewModal] = useState(false);

  const bookmarksRef = useRef<SavedCompoundItem[]>(bookmarks);
  useEffect(() => {
    bookmarksRef.current = bookmarks;
  }, [bookmarks]);

  const onSelectMoleculeRef = useRef(onSelectMolecule);
  const onOpenBookmarksRef = useRef(onOpenBookmarks);
  const onOpenCategoryRef = useRef(onOpenCategory);
  useEffect(() => {
    onSelectMoleculeRef.current = onSelectMolecule;
    onOpenBookmarksRef.current = onOpenBookmarks;
    onOpenCategoryRef.current = onOpenCategory;
  }, [onSelectMolecule, onOpenBookmarks, onOpenCategory]);

  const releaseInfoRef = useRef<AppReleaseInfo | null>(releaseInfo);
  useEffect(() => {
    releaseInfoRef.current = releaseInfo;
  }, [releaseInfo]);

  const handledResponseIdsRef = useRef<Set<string>>(new Set());
  const hasHandledInitialUrlRef = useRef(false);
  const lastScheduledBookmarksSigRef = useRef<string | null>(null);

  const handleDeepLinkUrl = useCallback((rawUrl: string) => {
    if (!rawUrl || typeof rawUrl !== "string") return;
    try {
      const parsed = Linking.parse(rawUrl);
      const target = (parsed.hostname || parsed.path || "").toLowerCase();
      const params = parsed.queryParams || {};

      if (target === "molecule" && params.query) {
        onSelectMoleculeRef.current(String(params.query));
        return;
      }

      if (target === "bookmarks") {
        onOpenBookmarksRef.current();
        return;
      }

      if (target === "category" && params.name) {
        const category = String(params.name).toLowerCase();
        if (VALID_CATEGORIES.has(category as FeaturedCategoryKey)) {
          onOpenCategoryRef.current(category as FeaturedCategoryKey);
        }
        return;
      }

      if (target === "update") {
        if (releaseInfoRef.current) {
          setShowUpdateModal(true);
        } else {
          checkForAppUpdate({ bypassSnooze: true, bypassCooldown: true })
            .then((info) => {
              if (info) {
                releaseInfoRef.current = info;
                setReleaseInfo(info);
                setShowUpdateModal(true);
              }
            })
            .catch(() => {});
        }
      }
    } catch (error) {
      console.warn("Failed to handle deep link:", error);
    }
  }, []);

  const handleNotificationResponse = useCallback(
    (response: Notifications.NotificationResponse | null | undefined) => {
      if (!response) return;
      const responseId = response.notification.request.identifier;
      if (handledResponseIdsRef.current.has(responseId)) {
        return;
      }
      handledResponseIdsRef.current.add(responseId);

      const data = response.notification.request.content.data as Record<
        string,
        unknown
      >;
      if (!data) return;

      if (
        IS_DEV_TEST_ENABLED &&
        data.isDevPreview === true &&
        data.type === "APP_UPDATE"
      ) {
        const mockRelease = createMockReleaseInfo();
        releaseInfoRef.current = mockRelease;
        setReleaseInfo(mockRelease);
        setShowUpdateModal(true);
        return;
      }

      if (data.type === "APP_UPDATE" && typeof data.version === "string") {
        const isActuallyNewer =
          compareSemver(data.version, getInstalledAppVersion()) > 0;
        if (!isActuallyNewer) {
          return;
        }
        if (!releaseInfoRef.current) {
          const nextReleaseInfo: AppReleaseInfo = {
            version: data.version,
            releaseTitle: `Moluxis v${data.version}`,
            releaseUrl: "https://github.com/ankrypht/Moluxis/releases/latest",
            isNewer: true,
          };
          releaseInfoRef.current = nextReleaseInfo;
          setReleaseInfo(nextReleaseInfo);
        }
      }

      if (typeof data.url === "string" && data.url.length > 0) {
        handleDeepLinkUrl(data.url);
        return;
      }

      if (data.type === "OPEN_BOOKMARKS") {
        onOpenBookmarksRef.current();
      } else if (typeof data.query === "string" && data.query.trim()) {
        onSelectMoleculeRef.current(data.query.trim());
      } else if (data.type === "APP_UPDATE") {
        handleDeepLinkUrl("moluxis://update");
      }
    },
    [handleDeepLinkUrl],
  );

  // Startup initialization: channels, permission, spotlight, What's New, and update check
  useEffect(() => {
    let isMounted = true;
    let updateTimer: ReturnType<typeof setTimeout> | null = null;
    const abortController = new AbortController();

    const initialize = async () => {
      // Setup channels, background update task, and request permissions concurrently
      const [, , granted] = await Promise.all([
        setupNotificationChannels(),
        registerBackgroundUpdateTask(),
        requestNotificationPermission(),
      ]);

      if (!isMounted) return;

      if (granted) {
        await scheduleWeeklyMoleculeSpotlight();
      }

      const notice = await checkVersionAndTriggerNotice();
      if (!isMounted) return;

      if (notice.shouldShowModal) {
        setWhatsNewNotes(notice.releaseNotes);
        setShowWhatsNewModal(true);
      }

      // Defer network-bound update check so startup and initial render are never blocked
      updateTimer = setTimeout(async () => {
        if (!isMounted) return;
        try {
          const updateInfo = await checkForAppUpdate({
            signal: abortController.signal,
          });
          if (!isMounted || !updateInfo) return;

          releaseInfoRef.current = updateInfo;
          setReleaseInfo(updateInfo);

          if (granted) {
            await notifyUpdateAvailable(updateInfo);
          }

          // Avoid stacking two modals on first launch after upgrade
          if (!notice.shouldShowModal) {
            setShowUpdateModal(true);
          }
        } catch (error) {
          console.warn("Deferred update check failed:", error);
        }
      }, 800);
    };

    initialize().catch((error) => {
      console.warn("Notification/update initialization failed:", error);
    });

    return () => {
      isMounted = false;
      abortController.abort();
      if (updateTimer) {
        clearTimeout(updateTimer);
      }
    };
  }, []);

  // Reschedule 14-day bookmark retention reminder once storage resolves and whenever bookmarks change
  useEffect(() => {
    if (isLoadingStorage) return;

    const signature = getBookmarksSignature(bookmarks);
    if (lastScheduledBookmarksSigRef.current !== signature) {
      lastScheduledBookmarksSigRef.current = signature;
      scheduleBookmarkRetentionReminder(bookmarks).catch(() => {});
    }
  }, [bookmarks, isLoadingStorage]);

  // Reset the 14-day bookmark retention timer when app returns to foreground
  useEffect(() => {
    if (isLoadingStorage) return;

    const appStateSub = AppState.addEventListener("change", (nextState) => {
      if (nextState === "active") {
        scheduleBookmarkRetentionReminder(bookmarksRef.current).catch(() => {});
      }
    });

    return () => {
      appStateSub.remove();
    };
  }, [isLoadingStorage]);

  // Listen for notification taps (foreground/background + cold start) and moluxis:// deep links
  useEffect(() => {
    let isActive = true;

    const responseSub = Notifications.addNotificationResponseReceivedListener(
      (response) => {
        handleNotificationResponse(response);
      },
    );

    Notifications.getLastNotificationResponseAsync()
      .then((lastResponse) => {
        if (!isActive) return;
        if (lastResponse) {
          handleNotificationResponse(lastResponse);
          Notifications.clearLastNotificationResponseAsync().catch(() => {});
        }
      })
      .catch(() => {});

    const linkingSub = Linking.addEventListener("url", ({ url }) => {
      handleDeepLinkUrl(url);
    });

    if (!hasHandledInitialUrlRef.current) {
      Linking.getInitialURL()
        .then((initialUrl) => {
          if (!isActive || hasHandledInitialUrlRef.current) return;
          hasHandledInitialUrlRef.current = true;
          if (initialUrl) {
            handleDeepLinkUrl(initialUrl);
          }
        })
        .catch(() => {});
    }

    return () => {
      isActive = false;
      responseSub.remove();
      linkingSub.remove();
    };
    // Callbacks read latest references via refs so initial URL is never replayed on state updates
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Dev & programmatic controls
  const openPreviewUpdateModal = useCallback(() => {
    const mockRelease = createMockReleaseInfo();
    releaseInfoRef.current = mockRelease;
    setReleaseInfo(mockRelease);
    setShowUpdateModal(true);
  }, []);

  const openPreviewWhatsNewModal = useCallback((notes: ReleaseHighlight) => {
    setWhatsNewNotes(notes);
    setShowWhatsNewModal(true);
  }, []);

  const runLiveUpdateCheck = useCallback(async () => {
    const result = await checkForAppUpdateWithStatus({
      bypassSnooze: true,
      bypassCooldown: true,
    });
    if (result.status === "error") {
      throw result.error;
    }
    if (result.status === "available") {
      releaseInfoRef.current = result.releaseInfo;
      setReleaseInfo(result.releaseInfo);
      setShowUpdateModal(true);
      return result.releaseInfo;
    }
    return null;
  }, []);

  const refreshVersionNotice = useCallback(async () => {
    const result = await checkVersionAndTriggerNotice();
    if (result.shouldShowModal) {
      setWhatsNewNotes(result.releaseNotes);
      setShowWhatsNewModal(true);
    }
    return result;
  }, []);

  const dismissUpdateModal = useCallback(() => {
    setShowUpdateModal(false);
  }, []);

  const dismissWhatsNewModal = useCallback(() => {
    if (whatsNewNotes?.version) {
      markCurrentVersionSeen(whatsNewNotes.version).catch(() => {});
    }
    setShowWhatsNewModal(false);
  }, [whatsNewNotes]);

  return {
    releaseInfo,
    showUpdateModal,
    dismissUpdateModal,
    whatsNewNotes,
    showWhatsNewModal,
    dismissWhatsNewModal,
    openPreviewUpdateModal,
    openPreviewWhatsNewModal,
    runLiveUpdateCheck,
    refreshVersionNotice,
  };
}
