import AsyncStorage from "@react-native-async-storage/async-storage";
import pkg from "../../../../package.json";
import { getInstalledAppVersion } from "../appUpdateChecker";
import {
  CURRENT_RELEASE_NOTES,
  LAST_SEEN_VERSION_KEY,
  checkVersionAndTriggerNotice,
  markCurrentVersionSeen,
} from "../updateNoticeService";

jest.mock("@react-native-async-storage/async-storage", () => ({
  getItem: jest.fn().mockResolvedValue(null),
  setItem: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("../appUpdateChecker", () => ({
  getInstalledAppVersion: jest.fn(),
}));

describe("updateNoticeService", () => {
  const currentVersion = CURRENT_RELEASE_NOTES.version;

  beforeEach(() => {
    jest.clearAllMocks();
    (getInstalledAppVersion as jest.Mock).mockReturnValue(currentVersion);
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(null);
  });

  it("matches package.json version with CURRENT_RELEASE_NOTES.version", () => {
    expect(CURRENT_RELEASE_NOTES.version).toBe(pkg.version);
  });

  describe("checkVersionAndTriggerNotice", () => {
    it("stores current version silently on first install without showing modal", async () => {
      const res = await checkVersionAndTriggerNotice();
      expect(res.shouldShowModal).toBe(false);
      expect(AsyncStorage.setItem).toHaveBeenCalledWith(
        LAST_SEEN_VERSION_KEY,
        currentVersion,
      );
    });

    it("triggers What's New modal when lastSeenVersion differs from current version", async () => {
      (AsyncStorage.getItem as jest.Mock).mockResolvedValue("2.0.4");
      const res = await checkVersionAndTriggerNotice();
      expect(res.shouldShowModal).toBe(true);
      expect(res.releaseNotes.version).toBe(currentVersion);
    });

    it("does not trigger modal when version matches lastSeenVersion", async () => {
      (AsyncStorage.getItem as jest.Mock).mockResolvedValue(currentVersion);
      const res = await checkVersionAndTriggerNotice();
      expect(res.shouldShowModal).toBe(false);
    });

    it("persists seen version in markCurrentVersionSeen", async () => {
      await markCurrentVersionSeen(currentVersion);
      expect(AsyncStorage.setItem).toHaveBeenCalledWith(
        LAST_SEEN_VERSION_KEY,
        currentVersion,
      );
    });
  });
});
