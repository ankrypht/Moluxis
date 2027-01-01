import { render, fireEvent, waitFor, act } from "@testing-library/react-native";
import { Keyboard, BackHandler } from "react-native";
import * as SplashScreen from "expo-splash-screen";
import App from "../App";
import {
  resetShowcaseScrollOffset,
  resetSavedFeaturedCategory,
  resetCategoryTabsScrollOffset,
} from "../src/components/HomeScreen";
import { clearMoleculeCache } from "../src/hooks/useMoleculeSearch";
import { Alert } from "../src/components/CustomAlert";

// Mock dependencies
jest.mock("react-native-safe-area-context", () => {
  const inset = { top: 0, right: 0, bottom: 0, left: 0 };
  return {
    SafeAreaProvider: ({ children }: any) => children,
    useSafeAreaInsets: () => inset,
  };
});

jest.mock("expo-navigation-bar", () => ({
  NavigationBar: {
    setHidden: jest.fn(),
  },
}));

jest.mock("expo-splash-screen", () => ({
  preventAutoHideAsync: jest.fn().mockResolvedValue(true),
  hideAsync: jest.fn().mockResolvedValue(true),
  setOptions: jest.fn(),
  hide: jest.fn(),
}));

jest.mock("@react-native-async-storage/async-storage", () => ({
  getItem: jest.fn().mockResolvedValue(null),
  setItem: jest.fn().mockResolvedValue(undefined),
  removeItem: jest.fn().mockResolvedValue(undefined),
  multiRemove: jest.fn().mockResolvedValue(undefined),
  clear: jest.fn().mockResolvedValue(undefined),
}));

const mockNotificationResponseListeners = new Set<(response: any) => void>();
const mockLinkingListeners = new Set<(event: { url: string }) => void>();

jest.mock("expo-notifications", () => ({
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn().mockResolvedValue(null),
  getPermissionsAsync: jest.fn().mockResolvedValue({ status: "granted" }),
  requestPermissionsAsync: jest.fn().mockResolvedValue({ status: "granted" }),
  scheduleNotificationAsync: jest.fn().mockResolvedValue("mock-notif-id"),
  cancelScheduledNotificationAsync: jest.fn().mockResolvedValue(undefined),
  cancelAllScheduledNotificationsAsync: jest.fn().mockResolvedValue(undefined),
  getAllScheduledNotificationsAsync: jest.fn().mockResolvedValue([]),
  getLastNotificationResponseAsync: jest.fn().mockResolvedValue(null),
  clearLastNotificationResponseAsync: jest.fn().mockResolvedValue(undefined),
  addNotificationResponseReceivedListener: jest.fn((cb) => {
    mockNotificationResponseListeners.add(cb);
    return {
      remove: jest.fn(() => {
        mockNotificationResponseListeners.delete(cb);
      }),
    };
  }),
  AndroidImportance: {
    LOW: 2,
    DEFAULT: 3,
    HIGH: 4,
  },
  SchedulableTriggerInputTypes: {
    TIME_INTERVAL: "timeInterval",
    WEEKLY: "weekly",
    CALENDAR: "calendar",
  },
}));

jest.mock("expo-application", () => ({
  nativeApplicationVersion: "2.2.1",
  getInstallReferrerAsync: jest
    .fn()
    .mockRejectedValue(
      new Error("ERR_APPLICATION_INSTALL_REFERRER_UNAVAILABLE"),
    ),
}));

jest.mock("expo-constants", () => ({
  __esModule: true,
  default: {
    expoConfig: {
      extra: {
        isDevVariant: true,
        disableUpdateCheck: true,
      },
    },
  },
}));

jest.mock("expo-linking", () => ({
  parse: jest.fn((url: string) => {
    const cleaned = url.replace(/^moluxis:\/\//, "");
    const [hostPart, queryPart] = cleaned.split("?");
    const queryParams: Record<string, string> = {};
    if (queryPart) {
      queryPart.split("&").forEach((pair) => {
        const [k, v] = pair.split("=");
        if (k) queryParams[decodeURIComponent(k)] = decodeURIComponent(v || "");
      });
    }
    return { hostname: hostPart, path: hostPart, queryParams };
  }),
  addEventListener: jest.fn((_event, cb) => {
    mockLinkingListeners.add(cb);
    return {
      remove: jest.fn(() => {
        mockLinkingListeners.delete(cb);
      }),
    };
  }),
  getInitialURL: jest.fn().mockResolvedValue(null),
}));

const mockWebViewPostMessage = jest.fn();
let mockWebViewThrowError: Error | null = null;

jest.mock("react-native-webview", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { View } = require("react-native");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require("react");
  const MockWebView = React.forwardRef((props: any, ref: any) => {
    if (mockWebViewThrowError) {
      throw mockWebViewThrowError;
    }
    React.useImperativeHandle(ref, () => ({
      postMessage: mockWebViewPostMessage,
      reload: jest.fn(),
    }));
    return <View testID="molecule-webview" {...props} />;
  });
  MockWebView.displayName = "MockWebView";
  return {
    WebView: MockWebView,
  };
});

jest.mock("../src/services/share/shareService", () => ({
  getCompoundPubChemUrl: jest.fn((cid) =>
    cid ? `https://pubchem.ncbi.nlm.nih.gov/compound/${cid}` : null,
  ),
  shareCompoundDetails: jest.fn().mockResolvedValue(true),
  sharePubChemLink: jest.fn().mockResolvedValue(true),
  shareNameAndFormula: jest.fn().mockResolvedValue(true),
  shareSnapshotImage: jest.fn().mockResolvedValue(true),
}));

const mockFetchAutocomplete = jest.fn().mockResolvedValue([]);
const mockFetchCompoundByName = jest.fn();
const mockFetchMoleculeStructure = jest.fn();
const mockFetchMoleculeMetadata = jest.fn();

jest.mock("../src/services/pubchem/api", () => ({
  fetchAutocomplete: (...args: any[]) => mockFetchAutocomplete(...args),
  fetchCompoundByName: (...args: any[]) => mockFetchCompoundByName(...args),
  fetchMoleculeStructure: (...args: any[]) =>
    mockFetchMoleculeStructure(...args),
  fetchMoleculeMetadata: (...args: any[]) => mockFetchMoleculeMetadata(...args),
}));

const mockSearchMolecule = jest.fn();
const mockSelectSuggestion = jest.fn();
const mockClearMolecule = jest.fn();
const mockUpdateMoleculeData = jest.fn();
let mockMoleculeData: any = null;
let mockUseRealMoleculeSearch = false;

jest.mock("../src/hooks/useMoleculeSearch", () => {
  const actual = jest.requireActual("../src/hooks/useMoleculeSearch");
  return {
    ...actual,
    useMoleculeSearch: () => {
      if (mockUseRealMoleculeSearch) {
        return actual.useMoleculeSearch();
      }
      return {
        isLoading: false,
        moleculeData: mockMoleculeData,
        searchMolecule: mockSearchMolecule,
        selectSuggestion: mockSelectSuggestion,
        clearMolecule: mockClearMolecule,
        updateMoleculeData: mockUpdateMoleculeData,
      };
    },
  };
});

describe("App Info Panel Dismissal", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Keyboard, "dismiss").mockImplementation(() => {});
    mockMoleculeData = {
      name: "Water",
      formula: "H2O",
      molecularWeight: "18.015",
      cid: "962",
      sdf2d: "sdf2d-data",
      sdf3d: "sdf3d-data",
      properties: {
        iupacName: "oxidane",
        commonName: "water",
      },
      safety: {},
    };
  });

  it("blurs input and dismisses keyboard when search is executed", async () => {
    const { getByPlaceholderText } = render(<App />);
    const input = getByPlaceholderText("Search by name or formula");

    await act(async () => {
      fireEvent(input, "submitEditing");
    });

    expect(Keyboard.dismiss).toHaveBeenCalled();
    expect(mockSearchMolecule).toHaveBeenCalled();
  });

  it("opens info panel and dismisses it cleanly with the close button", async () => {
    const { getByText, getByLabelText, queryByLabelText } = render(<App />);

    // Lazy-mounted: MoleculeInfoSheet should not mount before Info is opened
    expect(queryByLabelText("Close info panel")).toBeNull();

    // Tap "Info" chip on the dock
    const infoChip = getByText("Info");
    await act(async () => {
      fireEvent.press(infoChip);
    });

    // The close button should now be accessible
    await waitFor(() => {
      expect(getByLabelText("Close info panel")).toBeTruthy();
    });

    // Dismiss info panel with the close button
    const closeBtn = getByLabelText("Close info panel");
    await act(async () => {
      fireEvent.press(closeBtn);
    });

    // Stays mounted for slide-out while remaining on the same molecule
    expect(queryByLabelText("Close info panel")).toBeTruthy();

    // Verify keyboard was dismissed and close action worked
    expect(Keyboard.dismiss).toHaveBeenCalled();

    // Clearing back to showcase unmounts the info sheet
    const clearBtn = getByLabelText("Clear and back to showcase");
    await act(async () => {
      fireEvent.press(clearBtn);
    });
    expect(queryByLabelText("Close info panel")).toBeNull();
  });
});

describe("Featured Molecules on First Launch", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Keyboard, "dismiss").mockImplementation(() => {});
    mockMoleculeData = null; // empty state on first launch
    resetShowcaseScrollOffset();
    resetCategoryTabsScrollOffset();
    resetSavedFeaturedCategory();
  });

  it("displays featured molecules on launch and allows immediate search by tapping a chip", async () => {
    const { getByText, getByTestId } = render(<App />);

    // Header & Showcase are visible on first launch
    expect(getByText("Featured Molecules")).toBeTruthy();
    expect(getByText("Curated Showcase")).toBeTruthy();

    // Tapping a featured chip triggers immediate search
    const caffeineChip = getByTestId("featured-chip-caffeine");
    await act(async () => {
      fireEvent.press(caffeineChip);
    });

    expect(Keyboard.dismiss).toHaveBeenCalled();
    expect(mockSelectSuggestion).toHaveBeenCalledWith("Caffeine");

    // Switch to crystals tab and tap fluorite chip
    const crystalsTab = getByTestId("category-tab-crystals");
    await act(async () => {
      fireEvent.press(crystalsTab);
    });

    const fluoriteChip = getByTestId("featured-chip-fluorite");
    await act(async () => {
      fireEvent.press(fluoriteChip);
    });

    expect(mockSelectSuggestion).toHaveBeenCalledWith("Fluorite");
  });

  it("returns to showcase when clear button in search input is pressed", async () => {
    // With molecule data or search text active
    mockMoleculeData = {
      name: "Caffeine",
      formula: "C8H10N4O2",
      molecularWeight: "194.19",
      cid: "2519",
      sdf2d: "sdf2d-data",
      sdf3d: "sdf3d-data",
      properties: {},
      safety: {},
    };

    const { getByTestId } = render(<App />);
    const clearBtn = getByTestId("clear-search-button");

    await act(async () => {
      fireEvent.press(clearBtn);
    });

    expect(mockClearMolecule).toHaveBeenCalled();
  });

  it("returns to showcase when Moluxis title logo is pressed", async () => {
    mockMoleculeData = {
      name: "Caffeine",
      formula: "C8H10N4O2",
      molecularWeight: "194.19",
      cid: "2519",
      sdf2d: "sdf2d-data",
      sdf3d: "sdf3d-data",
      properties: {},
      safety: {},
    };

    const { getByLabelText } = render(<App />);
    const homeBtn = getByLabelText("Moluxis Home");

    await act(async () => {
      fireEvent.press(homeBtn);
    });

    expect(mockClearMolecule).toHaveBeenCalled();
  });

  it("remembers scroll position in showcase area when scrolling and returning", async () => {
    const { getByTestId, rerender } = render(<App />);

    const scrollView = getByTestId("featured-molecules-scroll");
    fireEvent.scroll(scrollView, {
      nativeEvent: {
        contentOffset: { y: 420 },
      },
    });

    // Tap a chip to view compound
    const caffeineChip = getByTestId("featured-chip-caffeine");
    await act(async () => {
      fireEvent.press(caffeineChip);
    });

    // Simulate compound loaded
    mockMoleculeData = {
      name: "Caffeine",
      formula: "C8H10N4O2",
      molecularWeight: "194.19",
      cid: "2519",
      sdf2d: "sdf2d-data",
      sdf3d: "sdf3d-data",
      properties: {},
      safety: {},
    };
    await act(async () => {
      rerender(<App />);
    });

    // Clear back to showcase
    mockMoleculeData = null;
    await act(async () => {
      rerender(<App />);
    });

    // Check that ScrollView rendered with remembered scroll offset
    const restoredScrollView = getByTestId("featured-molecules-scroll");
    expect(restoredScrollView.props.contentOffset).toEqual({ x: 0, y: 420 });
  });

  it("remembers selected featured category chip when clearing back to showcase", async () => {
    const { getByTestId, queryByTestId, getByText, queryByText, rerender } =
      render(<App />);

    // Default category is Biochemicals (Caffeine visible)
    expect(getByText("Caffeine")).toBeTruthy();
    expect(queryByText("Aspirin")).toBeNull();

    // Switch to Medicinal tab
    await act(async () => {
      fireEvent.press(getByTestId("category-tab-medicinal"));
    });

    // Medicinal items are now visible
    expect(getByText("Aspirin")).toBeTruthy();
    expect(queryByText("Caffeine")).toBeNull();

    // Select a molecule to transition to 3D view
    mockMoleculeData = {
      name: "Aspirin",
      formula: "C9H8O4",
      molecularWeight: "180.16",
      cid: "2244",
      sdf2d: "sdf2d-data",
      sdf3d: "sdf3d-data",
      properties: {},
      safety: {},
    };
    await act(async () => {
      rerender(<App />);
    });

    // Click clear / return to showcase
    mockMoleculeData = null;
    await act(async () => {
      rerender(<App />);
    });

    // The chosen category (Medicinal) is remembered
    expect(getByTestId("featured-chip-aspirin")).toBeTruthy();
    expect(getByTestId("featured-chip-paracetamol")).toBeTruthy();
    expect(queryByTestId("featured-chip-caffeine")).toBeNull();
  });
});

describe("Recent Searches & Favorites", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Keyboard, "dismiss").mockImplementation(() => {});
    mockMoleculeData = {
      name: "Caffeine",
      formula: "C8H10N4O2",
      molecularWeight: "194.19",
      cid: "2519",
      sdf2d: "sdf2d-data",
      sdf3d: "sdf3d-data",
      properties: {},
      safety: {},
    };
  });

  it("allows opening and closing the History / Bookmarks modal from the header", async () => {
    const { getByTestId, queryByTestId } = render(<App />);

    const historyBtn = getByTestId("header-history-button");
    await act(async () => {
      fireEvent.press(historyBtn);
    });

    expect(getByTestId("tab-toggle-history")).toBeTruthy();
    expect(getByTestId("tab-toggle-bookmarks")).toBeTruthy();

    const closeBtn = getByTestId("close-history-modal");
    await act(async () => {
      fireEvent.press(closeBtn);
    });

    expect(queryByTestId("tab-toggle-history")).toBeNull();
  });

  it("toggles bookmark on active molecule from header", async () => {
    const { getByTestId, queryByTestId } = render(<App />);

    const headerBookmarkBtn = getByTestId("header-bookmark-button");
    await act(async () => {
      fireEvent.press(headerBookmarkBtn);
    });

    // Save button should not be in floating dock
    expect(queryByTestId("dock-bookmark-chip")).toBeNull();
  });

  it("revisits compound with one tap when selected from history modal", async () => {
    const { getByTestId, getByText } = render(<App />);

    // Open history modal
    const historyBtn = getByTestId("header-history-button");
    await act(async () => {
      fireEvent.press(historyBtn);
    });

    // The currently inspected compound (Caffeine) is in history
    await waitFor(() => {
      expect(getByText("Caffeine")).toBeTruthy();
    });

    // Tap to revisit with one tap
    await act(async () => {
      fireEvent.press(getByText("Caffeine"));
    });

    expect(mockSelectSuggestion).toHaveBeenCalledWith("Caffeine");
  });

  it("listens to keyboard events to pause animation during text input", async () => {
    let showCallback: any;
    let hideCallback: any;
    const addListenerSpy = jest
      .spyOn(Keyboard, "addListener")
      .mockImplementation((event: any, cb: any) => {
        if (event === "keyboardDidShow") showCallback = cb;
        if (event === "keyboardDidHide") hideCallback = cb;
        return { remove: jest.fn() } as any;
      });

    render(<App />);

    await waitFor(() => {
      expect(addListenerSpy).toHaveBeenCalledWith(
        "keyboardDidShow",
        expect.any(Function),
      );
      expect(addListenerSpy).toHaveBeenCalledWith(
        "keyboardDidHide",
        expect.any(Function),
      );
    });

    // Simulate keyboard show and hide
    act(() => {
      if (showCallback) showCallback();
    });
    act(() => {
      if (hideCallback) hideCallback();
    });
  });

  it("keeps animation active when info panel or style menu is opened", async () => {
    const { getByLabelText, getByText, getByTestId } = render(<App />);

    const webview = getByTestId("molecule-webview");
    act(() => {
      webview.props.onMessage({
        nativeEvent: {
          data: JSON.stringify({ type: "WEBVIEW_READY" }),
        },
      });
    });

    // Enable rotation animation first
    const animSwitch = getByLabelText("Toggle rotation animation");
    await act(async () => {
      fireEvent(animSwitch, "valueChange", true);
    });

    mockWebViewPostMessage.mockClear();

    // Open display and style menu -> animation remains active (no PAUSE_ANIMATION)
    const styleBtn = getByLabelText("Toggle display and style options");
    await act(async () => {
      fireEvent.press(styleBtn);
    });

    expect(getByText("Ball & Stick")).toBeTruthy();
    expect(mockWebViewPostMessage).not.toHaveBeenCalledWith(
      JSON.stringify({ type: "PAUSE_ANIMATION" }),
    );

    // Open info sheet -> animation remains active (no PAUSE_ANIMATION)
    const infoBtn = getByLabelText("Toggle molecule information");
    await act(async () => {
      fireEvent.press(infoBtn);
    });

    expect(getByText("Formula")).toBeTruthy();
    expect(mockWebViewPostMessage).not.toHaveBeenCalledWith(
      JSON.stringify({ type: "PAUSE_ANIMATION" }),
    );
    await act(async () => {});
  });

  it("initializes with 3D spin animation off by default and allows toggling", async () => {
    const { getByLabelText } = render(<App />);

    const animSwitch = getByLabelText("Toggle rotation animation");
    expect(animSwitch.props.accessibilityState).toMatchObject({
      checked: false,
    });

    await act(async () => {
      fireEvent(animSwitch, "valueChange", true);
    });

    expect(animSwitch.props.accessibilityState).toMatchObject({
      checked: true,
    });
  });

  it("resets animation to off by default when switching to another molecule", async () => {
    mockMoleculeData = {
      name: "Water",
      formula: "H2O",
      molecularWeight: "18.015",
      cid: "962",
      sdf2d: "sdf2d-data",
      sdf3d: "sdf3d-data",
      properties: {},
      safety: {},
    };

    const { getByLabelText, rerender } = render(<App />);

    const animSwitch = getByLabelText("Toggle rotation animation");
    expect(animSwitch.props.accessibilityState).toMatchObject({
      checked: false,
    });

    // Turn animation ON
    await act(async () => {
      fireEvent(animSwitch, "valueChange", true);
    });

    expect(animSwitch.props.accessibilityState).toMatchObject({
      checked: true,
    });

    // Switch to another molecule (e.g. Caffeine)
    mockMoleculeData = {
      name: "Caffeine",
      formula: "C8H10N4O2",
      molecularWeight: "194.19",
      cid: "2519",
      sdf2d: "sdf2d-data",
      sdf3d: "sdf3d-data",
      properties: {},
      safety: {},
    };

    await act(async () => {
      rerender(<App />);
    });

    // Animation should be reset to off
    const updatedAnimSwitch = getByLabelText("Toggle rotation animation");
    expect(updatedAnimSwitch.props.accessibilityState).toMatchObject({
      checked: false,
    });
  });

  it("resets animation to off when a new search is initiated", async () => {
    mockMoleculeData = {
      name: "Water",
      formula: "H2O",
      molecularWeight: "18.015",
      cid: "962",
      sdf2d: "sdf2d-data",
      sdf3d: "sdf3d-data",
      properties: {},
      safety: {},
    };

    const { getByLabelText, getByPlaceholderText } = render(<App />);

    const animSwitch = getByLabelText("Toggle rotation animation");
    // Turn animation ON
    await act(async () => {
      fireEvent(animSwitch, "valueChange", true);
    });
    expect(animSwitch.props.accessibilityState).toMatchObject({
      checked: true,
    });

    // Trigger search
    const input = getByPlaceholderText("Search by name or formula");
    await act(async () => {
      fireEvent(input, "submitEditing");
    });

    expect(animSwitch.props.accessibilityState).toMatchObject({
      checked: false,
    });
  });
});

describe("Export & Share Feature", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Keyboard, "dismiss").mockImplementation(() => {});
    mockMoleculeData = {
      name: "Caffeine",
      formula: "C8H10N4O2",
      molecularWeight: "194.19",
      cid: "2519",
      sdf2d: "sdf2d-data",
      sdf3d: "sdf3d-data",
      properties: {},
      safety: {},
    };
  });

  it("opens Share modal from Floating Header and closes it cleanly", async () => {
    const { getByTestId, queryByTestId, getAllByText } = render(<App />);

    // Bottom dock should no longer have share chip
    expect(queryByTestId("dock-share-chip")).toBeNull();

    const headerShareBtn = getByTestId("header-share-button");
    await act(async () => {
      fireEvent.press(headerShareBtn);
    });

    expect(getByTestId("share-preview-card")).toBeTruthy();
    expect(getAllByText("CAFFEINE").length).toBeGreaterThan(0);
    expect(getByTestId("share-card-snapshot")).toBeTruthy();
    expect(getByTestId("share-card-details")).toBeTruthy();

    const closeBtn = getByTestId("close-share-modal");
    await act(async () => {
      fireEvent.press(closeBtn);
    });

    expect(queryByTestId("share-preview-card")).toBeNull();
  });

  it("opens Share modal from header share button", async () => {
    const { getByTestId } = render(<App />);

    const headerShareBtn = getByTestId("header-share-button");
    await act(async () => {
      fireEvent.press(headerShareBtn);
    });

    expect(getByTestId("share-preview-card")).toBeTruthy();
  });

  it("opens Share modal from info sheet share button", async () => {
    const { getByTestId, getByText } = render(<App />);

    // Open info sheet first
    const infoChip = getByText("Info");
    await act(async () => {
      fireEvent.press(infoChip);
    });

    const sheetShareBtn = getByTestId("sheet-share-button");
    await act(async () => {
      fireEvent.press(sheetShareBtn);
    });

    expect(getByTestId("share-preview-card")).toBeTruthy();
  });

  it("automatically initiates snapshot capturing when share is opened from header without clicking reload", async () => {
    const { getByTestId, getByText } = render(<App />);

    // Signal webview is ready
    const webview = getByTestId("molecule-webview");
    act(() => {
      webview.props.onMessage({
        nativeEvent: {
          data: JSON.stringify({ type: "WEBVIEW_READY" }),
        },
      });
    });

    const headerShareBtn = getByTestId("header-share-button");
    await act(async () => {
      fireEvent.press(headerShareBtn);
    });

    // Share modal is opened and shows capturing state automatically
    expect(getByTestId("share-preview-card")).toBeTruthy();
    expect(getByText("Capturing...")).toBeTruthy();

    // When snapshot arrives from 3Dmol viewer, it automatically displays
    act(() => {
      webview.props.onMessage({
        nativeEvent: {
          data: JSON.stringify({
            type: "SNAPSHOT_RESULT",
            dataUri: "data:image/png;base64,auto-captured-snap",
          }),
        },
      });
    });

    expect(getByTestId("snapshot-preview-image")).toBeTruthy();
  });
});

describe("App SplashScreen Lifecycle", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("hides native splash screen when App component mounts", async () => {
    render(<App />);
    await waitFor(() => {
      expect(SplashScreen.hideAsync).toHaveBeenCalled();
    });
  });
});

describe("Interactive Atom Picking and Measurement Mode", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockMoleculeData = {
      name: "Water",
      formula: "H2O",
      molecularWeight: "18.015",
      cid: "962",
      sdf2d: "sdf2d-data",
      sdf3d: "sdf3d-data",
      properties: {},
      safety: {},
    };
  });

  it("toggles measurement mode and calculates bond distance when 2 atoms are picked", async () => {
    const { getByText, getByTestId, queryByText } = render(<App />);

    // Signal webview ready
    const webview = getByTestId("molecule-webview");
    act(() => {
      webview.props.onMessage({
        nativeEvent: {
          data: JSON.stringify({ type: "WEBVIEW_READY" }),
        },
      });
    });

    // Press "Measure" chip on dock
    const measureChip = getByText("Measure");
    await act(async () => {
      fireEvent.press(measureChip);
    });

    // Verify MeasurementPanel is visible with initial prompt
    expect(getByText("Tap 2 atoms to measure bond distance")).toBeTruthy();

    // Pick Atom 1 (Oxygen)
    act(() => {
      webview.props.onMessage({
        nativeEvent: {
          data: JSON.stringify({
            type: "ATOM_PICKED",
            atom: { serial: 1, index: 0, elem: "O", x: 0, y: 0, z: 0 },
          }),
        },
      });
    });

    expect(getByText("Select 1 more atom on the model...")).toBeTruthy();
    expect(getByText("O")).toBeTruthy();
    expect(queryByText("#1")).toBeNull();

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 110));
    });

    // Pick Atom 2 (Hydrogen at distance 0.96 Angstroms)
    act(() => {
      webview.props.onMessage({
        nativeEvent: {
          data: JSON.stringify({
            type: "ATOM_PICKED",
            atom: { serial: 2, index: 1, elem: "H", x: 0.96, y: 0, z: 0 },
          }),
        },
      });
    });

    // Measurement is computed and displayed
    expect(getByText("d(O1 — H2)")).toBeTruthy();
    expect(getByText("0.960 Å")).toBeTruthy();
    expect(getByText("Distance")).toBeTruthy();

    // Close measurement mode with "Done"
    const doneBtn = getByText("Done");
    await act(async () => {
      fireEvent.press(doneBtn);
    });

    // Measurement panel is closed
    expect(queryByText("d(O1 — H2)")).toBeNull();
  });

  it("calculates bond angle when 3 atoms are picked in angle mode", async () => {
    const { getByText, getByTestId } = render(<App />);

    const webview = getByTestId("molecule-webview");
    act(() => {
      webview.props.onMessage({
        nativeEvent: {
          data: JSON.stringify({ type: "WEBVIEW_READY" }),
        },
      });
    });

    // Open measure mode
    const measureChip = getByText("Measure");
    await act(async () => {
      fireEvent.press(measureChip);
    });

    // Switch to Angle mode
    const angleTab = getByText("Angle (3)");
    await act(async () => {
      fireEvent.press(angleTab);
    });

    expect(getByText("Tap 3 atoms (second atom is the vertex)")).toBeTruthy();

    // Pick H1, O (vertex), H2
    act(() => {
      webview.props.onMessage({
        nativeEvent: {
          data: JSON.stringify({
            type: "ATOM_PICKED",
            atom: { serial: 1, index: 0, elem: "H", x: 0.757, y: 0.586, z: 0 },
          }),
        },
      });
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 110));
    });
    act(() => {
      webview.props.onMessage({
        nativeEvent: {
          data: JSON.stringify({
            type: "ATOM_PICKED",
            atom: { serial: 2, index: 1, elem: "O", x: 0, y: 0, z: 0 },
          }),
        },
      });
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 110));
    });
    act(() => {
      webview.props.onMessage({
        nativeEvent: {
          data: JSON.stringify({
            type: "ATOM_PICKED",
            atom: { serial: 3, index: 2, elem: "H", x: -0.757, y: 0.586, z: 0 },
          }),
        },
      });
    });

    // Angle computed
    expect(getByText("∠(H1 — O2 — H3)")).toBeTruthy();
    expect(getByText("Angle")).toBeTruthy();
  });

  it("hides other UI elements during measurement mode and restores them when closed", async () => {
    const { getByText, queryByText, getByTestId } = render(<App />);

    const webview = getByTestId("molecule-webview");
    act(() => {
      webview.props.onMessage({
        nativeEvent: {
          data: JSON.stringify({ type: "WEBVIEW_READY" }),
        },
      });
    });

    // Structure controls and dock are initially visible
    expect(getByText("2D")).toBeTruthy();
    expect(getByText("Display")).toBeTruthy();

    // Enter measurement mode
    const measureChip = getByText("Measure");
    await act(async () => {
      fireEvent.press(measureChip);
    });
    expect(getByText("Tap 2 atoms to measure bond distance")).toBeTruthy();

    // Verify other UI elements (controls, dock) are hidden
    expect(queryByText("2D")).toBeNull();
    expect(queryByText("Display")).toBeNull();

    // Exit measurement mode via Done
    const doneBtn = getByText("Done");
    await act(async () => {
      fireEvent.press(doneBtn);
    });

    // Measurement panel should be closed and other UI elements restored
    expect(queryByText("Tap 2 atoms to measure bond distance")).toBeNull();
    expect(getByText("2D")).toBeTruthy();
    expect(getByText("Display")).toBeTruthy();
  });

  it("exits measurement mode when close button is pressed and restores controls", async () => {
    const { getByText, queryByText, getByLabelText } = render(<App />);

    // Enter measurement mode
    const measureChip = getByText("Measure");
    await act(async () => {
      fireEvent.press(measureChip);
    });
    expect(getByText("Tap 2 atoms to measure bond distance")).toBeTruthy();
    expect(queryByText("Display")).toBeNull();

    // Close measurement panel via close button
    const closeBtn = getByLabelText("Close measurement tool");
    await act(async () => {
      fireEvent.press(closeBtn);
    });

    // Measurement panel is closed and dock is restored
    expect(queryByText("Tap 2 atoms to measure bond distance")).toBeNull();
    expect(getByText("Display")).toBeTruthy();
  });

  it("exits measurement mode on hardware back press and restores controls", async () => {
    const backSpy = jest.spyOn(BackHandler, "addEventListener");

    try {
      const { getByText, queryByText } = render(<App />);

      const callsBefore = backSpy.mock.calls.length;
      const measureChip = getByText("Measure");
      await act(async () => {
        fireEvent.press(measureChip);
      });
      expect(getByText("Tap 2 atoms to measure bond distance")).toBeTruthy();
      expect(queryByText("Display")).toBeNull();

      const measureBackCall = backSpy.mock.calls
        .slice(callsBefore)
        .filter(([event]) => event === "hardwareBackPress")
        .pop();
      expect(measureBackCall).toBeDefined();

      let handled: boolean | null | undefined;
      act(() => {
        handled = measureBackCall?.[1]({
          type: "hardwareBackPress",
          timeStamp: 0,
        });
      });

      expect(handled).toBe(true);
      expect(queryByText("Tap 2 atoms to measure bond distance")).toBeNull();
      expect(getByText("Display")).toBeTruthy();
    } finally {
      backSpy.mockRestore();
    }
  });

  it("keeps 2D structure format selected on 2D-only molecules when entering measurement mode", async () => {
    mockMoleculeData = {
      name: "Water",
      formula: "H2O",
      molecularWeight: "18.015",
      cid: "962",
      sdf2d: "sdf2d-data",
      sdf3d: "",
      useCif: false,
      properties: {},
      safety: {},
    };

    const { getByText, queryByText, getByLabelText } = render(<App />);

    expect(
      getByLabelText("2D Structure").props.accessibilityState.selected,
    ).toBe(true);

    const measureChip = getByText("Measure");
    await act(async () => {
      fireEvent.press(measureChip);
    });
    expect(getByText("Tap 2 atoms to measure bond distance")).toBeTruthy();

    const doneBtn = getByText("Done");
    await act(async () => {
      fireEvent.press(doneBtn);
    });

    expect(queryByText("Tap 2 atoms to measure bond distance")).toBeNull();
    expect(
      getByLabelText("2D Structure").props.accessibilityState.selected,
    ).toBe(true);
  });

  it("clears measurement mode and picked atoms when switching compounds and returning", async () => {
    const { getByText, queryByText, getByTestId, rerender } = render(<App />);

    const webview = getByTestId("molecule-webview");
    act(() => {
      webview.props.onMessage({
        nativeEvent: {
          data: JSON.stringify({ type: "WEBVIEW_READY" }),
        },
      });
    });

    // Enter measurement mode on Water and pick 1 atom
    await act(async () => {
      fireEvent.press(getByText("Measure"));
    });
    expect(getByText("Tap 2 atoms to measure bond distance")).toBeTruthy();

    act(() => {
      webview.props.onMessage({
        nativeEvent: {
          data: JSON.stringify({
            type: "ATOM_PICKED",
            atom: { serial: 1, index: 0, elem: "O", x: 0, y: 0, z: 0 },
          }),
        },
      });
    });
    expect(getByText("Select 1 more atom on the model...")).toBeTruthy();

    // Switch to Caffeine
    const waterData = mockMoleculeData;
    mockMoleculeData = {
      name: "Caffeine",
      formula: "C8H10N4O2",
      molecularWeight: "194.19",
      cid: "2519",
      sdf2d: "sdf2d-data",
      sdf3d: "sdf3d-data",
      properties: {},
      safety: {},
    };
    await act(async () => {
      rerender(<App />);
    });

    expect(queryByText("Select 1 more atom on the model...")).toBeNull();
    expect(queryByText("Tap 2 atoms to measure bond distance")).toBeNull();

    // Return to Water -> measurement mode must remain closed with no stale picks
    mockMoleculeData = waterData;
    await act(async () => {
      rerender(<App />);
    });

    expect(queryByText("Select 1 more atom on the model...")).toBeNull();
    expect(queryByText("Tap 2 atoms to measure bond distance")).toBeNull();
    await act(async () => {});
  });
});

describe("Hardware Back Press Navigation", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("navigates to home screen on hardware back press when viewing a molecule", async () => {
    mockMoleculeData = {
      name: "Water",
      formula: "H2O",
      molecularWeight: "18.015",
      cid: "962",
      sdf2d: "sdf2d-data",
      sdf3d: "sdf3d-data",
      properties: {},
      safety: {},
    };

    const backSpy = jest.spyOn(BackHandler, "addEventListener");

    try {
      render(<App />);

      const backCall = backSpy.mock.calls
        .filter(([event]) => event === "hardwareBackPress")
        .pop();
      expect(backCall).toBeDefined();

      let handled: boolean | null | undefined;
      act(() => {
        handled = backCall?.[1]({
          type: "hardwareBackPress",
          timeStamp: 0,
        });
      });

      expect(handled).toBe(true);
      expect(mockClearMolecule).toHaveBeenCalled();
      await act(async () => {});
    } finally {
      backSpy.mockRestore();
    }
  });

  it("does not intercept hardware back press on home screen with nothing open", async () => {
    mockMoleculeData = null;
    const backSpy = jest.spyOn(BackHandler, "addEventListener");

    try {
      render(<App />);

      const backCalls = backSpy.mock.calls.filter(
        ([event]) => event === "hardwareBackPress",
      );
      expect(backCalls.length).toBe(0);
      await act(async () => {});
    } finally {
      backSpy.mockRestore();
    }
  });

  it("dismisses info panel first on hardware back press, keeping the molecule", async () => {
    mockMoleculeData = {
      name: "Water",
      formula: "H2O",
      molecularWeight: "18.015",
      cid: "962",
      sdf2d: "sdf2d-data",
      sdf3d: "sdf3d-data",
      properties: {},
      safety: {},
    };

    const backSpy = jest.spyOn(BackHandler, "addEventListener");

    try {
      const { getByText } = render(<App />);

      const infoBtn = getByText("Info");
      await act(async () => {
        fireEvent.press(infoBtn);
      });

      const callsAfterInfo = backSpy.mock.calls
        .filter(([event]) => event === "hardwareBackPress")
        .pop();
      expect(callsAfterInfo).toBeDefined();

      let handled: boolean | null | undefined;
      act(() => {
        handled = callsAfterInfo?.[1]({
          type: "hardwareBackPress",
          timeStamp: 0,
        });
      });

      expect(handled).toBe(true);
      expect(mockClearMolecule).not.toHaveBeenCalled();
    } finally {
      backSpy.mockRestore();
    }
  });

  it("exits zen mode on hardware back press", async () => {
    mockMoleculeData = {
      name: "Water",
      formula: "H2O",
      molecularWeight: "18.015",
      cid: "962",
      sdf2d: "sdf2d-data",
      sdf3d: "sdf3d-data",
      properties: {},
      safety: {},
    };

    const backSpy = jest.spyOn(BackHandler, "addEventListener");

    try {
      const { getByText, queryByLabelText, getByLabelText } = render(<App />);

      const zenBtn = getByText("Zen");
      await act(async () => {
        fireEvent.press(zenBtn);
      });

      expect(getByLabelText("Exit Zen mode")).toBeTruthy();

      const backCall = backSpy.mock.calls
        .filter(([event]) => event === "hardwareBackPress")
        .pop();
      expect(backCall).toBeDefined();

      let handled: boolean | null | undefined;
      act(() => {
        handled = backCall?.[1]({
          type: "hardwareBackPress",
          timeStamp: 0,
        });
      });

      expect(handled).toBe(true);
      expect(queryByLabelText("Exit Zen mode")).toBeNull();
      expect(mockClearMolecule).not.toHaveBeenCalled();
    } finally {
      backSpy.mockRestore();
    }
  });

  it("dismisses search history modal on hardware back press", async () => {
    mockMoleculeData = {
      name: "Water",
      formula: "H2O",
      molecularWeight: "18.015",
      cid: "962",
      sdf2d: "sdf2d-data",
      sdf3d: "sdf3d-data",
      properties: {},
      safety: {},
    };

    const backSpy = jest.spyOn(BackHandler, "addEventListener");

    try {
      const { getByTestId } = render(<App />);

      const historyBtn = getByTestId("header-history-button");
      await act(async () => {
        fireEvent.press(historyBtn);
      });

      const backCall = backSpy.mock.calls
        .filter(([event]) => event === "hardwareBackPress")
        .pop();
      expect(backCall).toBeDefined();

      let handled: boolean | null | undefined;
      act(() => {
        handled = backCall?.[1]({
          type: "hardwareBackPress",
          timeStamp: 0,
        });
      });

      expect(handled).toBe(true);
      expect(mockClearMolecule).not.toHaveBeenCalled();
    } finally {
      backSpy.mockRestore();
    }
  });

  it("dismisses DevTestModal on hardware back press without clearing molecule", async () => {
    mockMoleculeData = {
      name: "Water",
      formula: "H2O",
      molecularWeight: "18.015",
      cid: "962",
      sdf2d: "sdf2d-data",
      sdf3d: "sdf3d-data",
      properties: {},
      safety: {},
    };

    const backSpy = jest.spyOn(BackHandler, "addEventListener");

    try {
      const { getByTestId, queryByTestId } = render(<App />);

      const titleBtn = getByTestId("header-moluxis-home-button");
      await act(async () => {
        fireEvent(titleBtn, "longPress");
      });

      expect(getByTestId("dev-test-modal")).toBeTruthy();

      const backCall = backSpy.mock.calls
        .filter(([event]) => event === "hardwareBackPress")
        .pop();
      expect(backCall).toBeDefined();

      let handled: boolean | null | undefined;
      act(() => {
        handled = backCall?.[1]({
          type: "hardwareBackPress",
          timeStamp: 0,
        });
      });

      expect(handled).toBe(true);
      expect(queryByTestId("dev-test-modal")).toBeNull();
      expect(mockClearMolecule).not.toHaveBeenCalled();
    } finally {
      backSpy.mockRestore();
    }
  });

  it("dismisses UpdateAvailableModal on hardware back press without clearing molecule", async () => {
    mockMoleculeData = {
      name: "Water",
      formula: "H2O",
      molecularWeight: "18.015",
      cid: "962",
      sdf2d: "sdf2d-data",
      sdf3d: "sdf3d-data",
      properties: {},
      safety: {},
    };

    const backSpy = jest.spyOn(BackHandler, "addEventListener");

    try {
      const { getByTestId, queryByTestId } = render(<App />);

      const titleBtn = getByTestId("header-moluxis-home-button");
      await act(async () => {
        fireEvent(titleBtn, "longPress");
      });

      await act(async () => {
        fireEvent.press(getByTestId("dev-preview-update-modal"));
      });

      expect(getByTestId("update-available-modal")).toBeTruthy();

      const backCall = backSpy.mock.calls
        .filter(([event]) => event === "hardwareBackPress")
        .pop();
      expect(backCall).toBeDefined();

      let handled: boolean | null | undefined;
      act(() => {
        handled = backCall?.[1]({
          type: "hardwareBackPress",
          timeStamp: 0,
        });
      });

      expect(handled).toBe(true);
      expect(queryByTestId("update-available-modal")).toBeNull();
      expect(mockClearMolecule).not.toHaveBeenCalled();
    } finally {
      backSpy.mockRestore();
    }
  });

  it("dismisses WhatsNewModal on hardware back press without clearing molecule", async () => {
    mockMoleculeData = {
      name: "Water",
      formula: "H2O",
      molecularWeight: "18.015",
      cid: "962",
      sdf2d: "sdf2d-data",
      sdf3d: "sdf3d-data",
      properties: {},
      safety: {},
    };

    const backSpy = jest.spyOn(BackHandler, "addEventListener");

    try {
      const { getByTestId, queryByTestId } = render(<App />);

      const titleBtn = getByTestId("header-moluxis-home-button");
      await act(async () => {
        fireEvent(titleBtn, "longPress");
      });

      await act(async () => {
        fireEvent.press(getByTestId("dev-preview-whats-new"));
      });

      expect(getByTestId("whats-new-modal")).toBeTruthy();

      const backCall = backSpy.mock.calls
        .filter(([event]) => event === "hardwareBackPress")
        .pop();
      expect(backCall).toBeDefined();

      let handled: boolean | null | undefined;
      act(() => {
        handled = backCall?.[1]({
          type: "hardwareBackPress",
          timeStamp: 0,
        });
      });

      expect(handled).toBe(true);
      expect(queryByTestId("whats-new-modal")).toBeNull();
      expect(mockClearMolecule).not.toHaveBeenCalled();
    } finally {
      backSpy.mockRestore();
    }
  });

  it("dismisses active CustomAlert on hardware back press without dismissing history modal or clearing molecule", async () => {
    mockMoleculeData = {
      name: "Water",
      formula: "H2O",
      molecularWeight: "18.015",
      cid: "962",
      sdf2d: "sdf2d-data",
      sdf3d: "sdf3d-data",
      properties: {},
      safety: {},
    };

    const backSpy = jest.spyOn(BackHandler, "addEventListener");

    try {
      const { getByTestId } = render(<App />);

      const historyBtn = getByTestId("header-history-button");
      await act(async () => {
        fireEvent.press(historyBtn);
      });

      expect(getByTestId("close-history-modal")).toBeTruthy();

      const onCancelMock = jest.fn();
      act(() => {
        Alert.alert("Clear History", "Are you sure?", [
          { text: "Cancel", style: "cancel", onPress: onCancelMock },
        ]);
      });

      expect(getByTestId("custom-alert-card")).toBeTruthy();

      const backCall = backSpy.mock.calls
        .filter(([event]) => event === "hardwareBackPress")
        .pop();
      expect(backCall).toBeDefined();

      let handled: boolean | null | undefined;
      act(() => {
        handled = backCall?.[1]({
          type: "hardwareBackPress",
          timeStamp: 0,
        });
      });

      expect(handled).toBe(true);
      expect(onCancelMock).toHaveBeenCalledTimes(1);
      // History modal must STILL be open
      expect(getByTestId("close-history-modal")).toBeTruthy();
      expect(mockClearMolecule).not.toHaveBeenCalled();
    } finally {
      act(() => {
        Alert.dismiss();
      });
      backSpy.mockRestore();
    }
  });
});

describe("Notifications, Deep Links & Dev Test Lab Integration", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockNotificationResponseListeners.clear();
    mockLinkingListeners.clear();
    mockMoleculeData = null;
  });

  it("handles moluxis://molecule deep link URLs", async () => {
    render(<App />);

    await waitFor(() => {
      expect(mockLinkingListeners.size).toBeGreaterThan(0);
    });

    await act(async () => {
      mockLinkingListeners.forEach((cb) =>
        cb({ url: "moluxis://molecule?query=Benzene" }),
      );
    });

    expect(mockSelectSuggestion).toHaveBeenCalledWith("Benzene");
  });

  it("opens Bookmarks modal when a bookmark retention notification is tapped", async () => {
    const { getByTestId } = render(<App />);

    await waitFor(() => {
      expect(mockNotificationResponseListeners.size).toBeGreaterThan(0);
    });

    await act(async () => {
      mockNotificationResponseListeners.forEach((cb) =>
        cb({
          notification: {
            request: {
              identifier: "notif-bookmarks-1",
              content: {
                data: {
                  type: "OPEN_BOOKMARKS",
                  url: "moluxis://bookmarks",
                },
              },
            },
          },
        }),
      );
    });

    await waitFor(() => {
      expect(getByTestId("tab-toggle-bookmarks")).toBeTruthy();
    });
  });

  it("opens Dev Notification & Update Lab by long-pressing the Moluxis header title", async () => {
    const { getByTestId, queryByTestId } = render(<App />);

    const titleBtn = getByTestId("header-moluxis-home-button");
    await act(async () => {
      fireEvent(titleBtn, "longPress");
    });

    await waitFor(() => {
      expect(getByTestId("dev-test-modal")).toBeTruthy();
    });

    await act(async () => {
      fireEvent.press(getByTestId("dev-test-close-button"));
    });

    expect(queryByTestId("dev-test-modal")).toBeNull();
  });
});

describe("About Moluxis Modal & Top Showcase Banner", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Keyboard, "dismiss").mockImplementation(() => {});
    mockMoleculeData = null;
    resetShowcaseScrollOffset();
    resetCategoryTabsScrollOffset();
    resetSavedFeaturedCategory();
  });

  it("shows top showcase banner without a redundant header info button and opens What's New from About", async () => {
    const { getByTestId, queryByTestId } = render(<App />);

    expect(getByTestId("showcase-about-banner")).toBeTruthy();
    expect(queryByTestId("header-about-button")).toBeNull();

    await act(async () => {
      fireEvent.press(getByTestId("showcase-about-button"));
    });

    expect(getByTestId("about-modal")).toBeTruthy();

    // Open What's New directly from About modal
    await act(async () => {
      fireEvent.press(getByTestId("about-whats-new-row"));
    });

    expect(queryByTestId("about-modal")).toBeNull();
    expect(getByTestId("whats-new-modal")).toBeTruthy();

    await act(async () => {
      fireEvent.press(getByTestId("whats-new-dismiss-button"));
    });
    expect(queryByTestId("whats-new-modal")).toBeNull();
  });

  it("opens About modal from the top showcase banner and closes cleanly", async () => {
    const { getByTestId, queryByTestId } = render(<App />);

    await act(async () => {
      fireEvent.press(getByTestId("showcase-about-button"));
    });

    expect(getByTestId("about-modal")).toBeTruthy();

    await act(async () => {
      fireEvent.press(getByTestId("close-about-modal"));
    });

    expect(queryByTestId("about-modal")).toBeNull();
  });
});

describe("Batch 4 Overlay Transitions, Autocomplete Persistence & Display/Info Mutual Exclusion", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Keyboard, "dismiss").mockImplementation(() => {});
    mockMoleculeData = {
      name: "Caffeine",
      formula: "C8H10N4O2",
      molecularWeight: "194.19",
      cid: "2519",
      sdf2d: "sdf2d-data",
      sdf3d: "sdf3d-data",
      properties: {
        iupacName: "1,3,7-trimethylpurine-2,6-dione",
      },
      safety: {},
    };
  });

  it("closes active overlays and exits Zen mode on molecule deep-link selection (#16)", async () => {
    const { getByText, getByTestId, queryByTestId, queryByLabelText } = render(
      <App />,
    );

    // Open Share modal
    await act(async () => {
      fireEvent.press(getByTestId("header-share-button"));
    });
    expect(getByTestId("share-preview-card")).toBeTruthy();

    // Trigger deep link while Share modal is open
    const linkingListener = Array.from(mockLinkingListeners)[0];
    expect(linkingListener).toBeDefined();
    await act(async () => {
      linkingListener({ url: "moluxis://molecule?query=Aspirin" });
    });

    expect(mockSelectSuggestion).toHaveBeenCalledWith("Aspirin");
    expect(queryByTestId("share-preview-card")).toBeNull();

    // Enter Zen mode and verify deep link exits Zen mode
    await act(async () => {
      fireEvent.press(getByText("Zen"));
    });
    expect(queryByTestId("header-share-button")).toBeNull();

    await act(async () => {
      linkingListener({ url: "moluxis://molecule?query=Ethanol" });
    });
    expect(mockSelectSuggestion).toHaveBeenCalledWith("Ethanol");
    expect(getByTestId("header-share-button")).toBeTruthy();
    expect(queryByLabelText("Exit Zen mode")).toBeNull();
  });

  it("preserves search input text across Zen and Measure transitions (#18)", async () => {
    const { getByPlaceholderText, getByText, getByLabelText } = render(<App />);

    const input = getByPlaceholderText("Search by name or formula");
    await act(async () => {
      fireEvent.changeText(input, "dopamine");
    });
    expect(input.props.value).toBe("dopamine");

    // Enter and exit Zen mode
    await act(async () => {
      fireEvent.press(getByText("Zen"));
    });
    await act(async () => {
      fireEvent.press(getByLabelText("Exit Zen mode"));
    });
    expect(getByPlaceholderText("Search by name or formula").props.value).toBe(
      "dopamine",
    );

    // Enter and exit Measure mode
    await act(async () => {
      fireEvent.press(getByLabelText("Toggle measurement mode"));
    });
    await act(async () => {
      fireEvent.press(getByLabelText("Close measurement tool"));
    });
    expect(getByPlaceholderText("Search by name or formula").props.value).toBe(
      "dopamine",
    );
  });

  it("closes Info sheet when opening Display options (#19a)", async () => {
    const { getByLabelText, queryByLabelText, getByText } = render(<App />);

    // Open Info sheet
    await act(async () => {
      fireEvent.press(getByLabelText("Toggle molecule information"));
    });
    expect(
      getByLabelText("Toggle molecule information").props.accessibilityState
        .selected,
    ).toBe(true);

    // Open Display options
    await act(async () => {
      fireEvent.press(getByLabelText("Toggle display and style options"));
    });

    expect(getByText("Display Options")).toBeTruthy();
    expect(
      queryByLabelText("Toggle molecule information")?.props.accessibilityState
        .selected,
    ).toBe(false);
  });
});

describe("App <-> useMoleculeSearch Real Integration & ErrorBoundary", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Keyboard, "dismiss").mockImplementation(() => {});
    mockUseRealMoleculeSearch = true;
    mockWebViewThrowError = null;
    clearMoleculeCache();
    resetShowcaseScrollOffset();
    resetCategoryTabsScrollOffset();
    resetSavedFeaturedCategory();
  });

  afterEach(() => {
    mockUseRealMoleculeSearch = false;
    mockWebViewThrowError = null;
    act(() => {
      Alert.dismiss();
    });
  });

  it("loads a bundled featured molecule with zero PubChem network calls and clears back to showcase", async () => {
    const { getByTestId, getByText, queryByText, getByLabelText } = render(
      <App />,
    );

    expect(getByText("Featured Molecules")).toBeTruthy();

    await act(async () => {
      fireEvent.press(getByTestId("featured-chip-caffeine"));
    });

    await waitFor(() => {
      expect(getByTestId("molecule-webview")).toBeTruthy();
      expect(getByLabelText("Toggle molecule information")).toBeTruthy();
    });
    expect(mockFetchCompoundByName).not.toHaveBeenCalled();

    // Open info sheet to confirm real bundled metadata populated
    await act(async () => {
      fireEvent.press(getByLabelText("Toggle molecule information"));
    });
    expect(getByText("194.19 g/mol")).toBeTruthy();

    // Clear back to showcase
    await act(async () => {
      fireEvent.press(getByTestId("clear-search-button"));
    });
    await waitFor(() => {
      expect(getByText("Featured Molecules")).toBeTruthy();
    });
    expect(queryByText("194.19 g/mol")).toBeNull();
  });

  it("fetches from PubChem on search, hydrates metadata, and serves repeat search from RAM cache", async () => {
    const mockSdf = "header\n".repeat(15) + "M  END\n$$$$\n";
    mockFetchCompoundByName.mockResolvedValue({
      PC_Compounds: [
        {
          id: { id: { cid: 241 } },
          props: [
            { urn: { label: "Molecular Formula" }, value: { sval: "C6H6" } },
            { urn: { label: "Molecular Weight" }, value: { sval: "78.11" } },
          ],
        },
      ],
    });
    mockFetchMoleculeStructure.mockResolvedValue({
      sdfText3d: mockSdf,
      sdfText2d: mockSdf,
      cifText: "",
      codId: null,
      useCif: false,
    });
    mockFetchMoleculeMetadata.mockResolvedValue({
      propsJson: null,
      ghsJson: null,
      synonymsJson: {
        InformationList: { Information: [{ Synonym: ["benzene"] }] },
      },
      descJson: {
        InformationList: {
          Information: [{ Description: "An aromatic hydrocarbon." }],
        },
      },
    });

    const { getByPlaceholderText, getByTestId, getByText } = render(<App />);
    const input = getByPlaceholderText("Search by name or formula");

    await act(async () => {
      fireEvent.changeText(input, "benzene");
    });
    await act(async () => {
      fireEvent(input, "submitEditing");
    });

    await waitFor(() => {
      expect(getByTestId("molecule-webview")).toBeTruthy();
      expect(mockFetchCompoundByName).toHaveBeenCalledTimes(1);
    });

    // Clear back to showcase and search again (case-insensitive) -> hits RAM cache
    await act(async () => {
      fireEvent.press(getByTestId("clear-search-button"));
    });
    await waitFor(() => {
      expect(getByText("Featured Molecules")).toBeTruthy();
    });

    const nextInput = getByPlaceholderText("Search by name or formula");
    await act(async () => {
      fireEvent.changeText(nextInput, "BENZENE");
    });
    await act(async () => {
      fireEvent(nextInput, "submitEditing");
    });

    await waitFor(() => {
      expect(getByTestId("molecule-webview")).toBeTruthy();
    });
    expect(mockFetchCompoundByName).toHaveBeenCalledTimes(1);
  });

  it("displays CustomAlert on PubChem Not Found error without leaving the showcase", async () => {
    const consoleSpy = jest
      .spyOn(console, "error")
      .mockImplementation(() => {});
    mockFetchCompoundByName.mockResolvedValueOnce({ PC_Compounds: [] });

    const { getByPlaceholderText, getByText, getByTestId } = render(<App />);
    const input = getByPlaceholderText("Search by name or formula");

    await act(async () => {
      fireEvent.changeText(input, "NonExistentChemXYZ");
    });
    await act(async () => {
      fireEvent(input, "submitEditing");
    });

    await waitFor(() => {
      expect(getByTestId("custom-alert-card")).toBeTruthy();
      expect(getByText("Not Found")).toBeTruthy();
      expect(
        getByText("Could not find a molecule with that name."),
      ).toBeTruthy();
    });

    // Still safely on the showcase screen
    expect(getByText("Featured Molecules")).toBeTruthy();
    consoleSpy.mockRestore();
  });

  it("catches a child render error in ErrorBoundary and recovers on Try Again", async () => {
    const consoleSpy = jest
      .spyOn(console, "error")
      .mockImplementation(() => {});
    mockWebViewThrowError = new Error("Simulated WebGL render crash");

    const { getByTestId, queryByTestId, getByText } = render(<App />);

    // Load a bundled molecule so MoleculeViewer mounts the WebView and throws
    await act(async () => {
      fireEvent.press(getByTestId("featured-chip-caffeine"));
    });

    await waitFor(() => {
      expect(getByTestId("error-boundary-fallback")).toBeTruthy();
      expect(getByText("Something went wrong")).toBeTruthy();
    });

    // Clear the injected failure and press Try Again
    mockWebViewThrowError = null;
    await act(async () => {
      fireEvent.press(getByTestId("error-boundary-retry-button"));
    });

    await waitFor(() => {
      expect(queryByTestId("error-boundary-fallback")).toBeNull();
      expect(getByText("Featured Molecules")).toBeTruthy();
    });

    consoleSpy.mockRestore();
  });
});
