import { renderHook, act } from "@testing-library/react-native";
import {
  AppState,
  Keyboard,
  Platform,
  type AppStateStatus,
} from "react-native";
import { NavigationBar } from "expo-navigation-bar";
import { useSystemUI } from "../useSystemUI";

jest.mock("expo-navigation-bar", () => ({
  NavigationBar: {
    setHidden: jest.fn(),
  },
}));

describe("useSystemUI", () => {
  const originalPlatformOS = Platform.OS;
  let keyboardListeners: Record<string, ((event?: any) => void) | undefined>;
  let appStateListener: ((state: AppStateStatus) => void) | undefined;
  let keyboardRemoveSpies: Record<string, jest.Mock>;
  let appStateRemoveSpy: jest.Mock;
  let keyboardSpy: jest.SpyInstance;
  let appStateSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    keyboardListeners = {};
    keyboardRemoveSpies = {};
    appStateListener = undefined;
    appStateRemoveSpy = jest.fn();

    keyboardSpy = jest
      .spyOn(Keyboard, "addListener")
      .mockImplementation((eventName, cb) => {
        keyboardListeners[eventName] = cb;
        const remove = jest.fn();
        keyboardRemoveSpies[eventName] = remove;
        return { remove } as any;
      });

    appStateSpy = jest
      .spyOn(AppState, "addEventListener")
      .mockImplementation((_eventName, cb) => {
        appStateListener = cb;
        return { remove: appStateRemoveSpy } as any;
      });

    Object.defineProperty(Platform, "OS", {
      configurable: true,
      value: "android",
    });
  });

  afterEach(() => {
    keyboardSpy.mockRestore();
    appStateSpy.mockRestore();
    Object.defineProperty(Platform, "OS", {
      configurable: true,
      value: originalPlatformOS,
    });
  });

  it("hides Android NavigationBar on mount and forces re-hide across background/active transitions", () => {
    const { unmount } = renderHook(() => useSystemUI());

    expect(NavigationBar.setHidden).toHaveBeenCalledWith(true);
    expect(appStateListener).toBeDefined();

    (NavigationBar.setHidden as jest.Mock).mockClear();

    act(() => {
      appStateListener?.("background");
    });
    expect(NavigationBar.setHidden).toHaveBeenCalledWith(false);

    act(() => {
      appStateListener?.("active");
    });
    expect(NavigationBar.setHidden).toHaveBeenCalledWith(true);

    unmount();
    expect(appStateRemoveSpy).toHaveBeenCalledTimes(1);
  });

  it("toggles NavigationBar visibility if active fires without a prior background/inactive event", () => {
    renderHook(() => useSystemUI());
    (NavigationBar.setHidden as jest.Mock).mockClear();

    act(() => {
      appStateListener?.("active");
    });

    expect((NavigationBar.setHidden as jest.Mock).mock.calls).toEqual([
      [false],
      [true],
    ]);
  });

  it("does not touch NavigationBar or AppState on non-Android platforms", () => {
    Object.defineProperty(Platform, "OS", {
      configurable: true,
      value: "ios",
    });

    renderHook(() => useSystemUI());

    expect(NavigationBar.setHidden).not.toHaveBeenCalled();
    expect(appStateSpy).not.toHaveBeenCalled();
  });

  it("resets hidden state on inactive -> active transitions", () => {
    renderHook(() => useSystemUI());
    (NavigationBar.setHidden as jest.Mock).mockClear();

    act(() => {
      appStateListener?.("inactive");
    });
    expect(NavigationBar.setHidden).toHaveBeenCalledWith(false);

    act(() => {
      appStateListener?.("active");
    });
    expect(NavigationBar.setHidden).toHaveBeenCalledWith(true);
    expect((NavigationBar.setHidden as jest.Mock).mock.calls).toEqual([
      [false],
      [true],
    ]);
  });

  it("normalizes missing or non-positive keyboard endCoordinates", () => {
    const { result } = renderHook(() => useSystemUI());

    act(() => {
      keyboardListeners.keyboardDidShow?.({
        endCoordinates: { height: 0, screenY: -10 },
      });
    });

    expect(result.current).toEqual({
      isKeyboardVisible: true,
      keyboardHeight: 0,
      keyboardTopY: null,
    });

    act(() => {
      keyboardListeners.keyboardDidShow?.({});
    });

    expect(result.current).toEqual({
      isKeyboardVisible: true,
      keyboardHeight: 0,
      keyboardTopY: null,
    });
  });

  it("tracks keyboard visibility, height, and screenY and cleans up listeners", () => {
    const { result, unmount } = renderHook(() => useSystemUI());

    expect(result.current).toEqual({
      isKeyboardVisible: false,
      keyboardHeight: 0,
      keyboardTopY: null,
    });

    act(() => {
      keyboardListeners.keyboardDidShow?.({
        endCoordinates: { height: 220, screenY: 140 },
      });
    });

    expect(result.current).toEqual({
      isKeyboardVisible: true,
      keyboardHeight: 220,
      keyboardTopY: 140,
    });

    act(() => {
      keyboardListeners.keyboardDidHide?.();
    });

    expect(result.current).toEqual({
      isKeyboardVisible: false,
      keyboardHeight: 0,
      keyboardTopY: null,
    });

    unmount();
    expect(keyboardRemoveSpies.keyboardDidShow).toHaveBeenCalledTimes(1);
    expect(keyboardRemoveSpies.keyboardDidHide).toHaveBeenCalledTimes(1);
  });
});
