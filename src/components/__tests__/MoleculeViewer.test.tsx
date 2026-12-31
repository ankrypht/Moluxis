import React from "react";
import { render, act, fireEvent } from "@testing-library/react-native";
import { MoleculeViewer } from "../MoleculeViewer";
import { MoleculeInfo } from "../../types";

const mockPostMessage = jest.fn();
const mockReload = jest.fn();
let webViewMountCount = 0;

jest.mock("@expo/vector-icons", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { View } = require("react-native");
  return {
    Ionicons: (props: any) => <View testID="mock-icon" {...props} />,
  };
});

jest.mock("react-native-webview", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { View } = require("react-native");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require("react");

  const MockWebView = React.forwardRef((props: any, ref: any) => {
    React.useEffect(() => {
      webViewMountCount += 1;
    }, []);
    React.useImperativeHandle(ref, () => ({
      postMessage: mockPostMessage,
      reload: mockReload,
    }));
    return <View testID="molecule-webview" {...props} />;
  });

  MockWebView.displayName = "MockWebView";

  return {
    WebView: MockWebView,
  };
});

const mockStyles: any = {
  viewerContainer: {},
  webview: {},
  loadingOverlay: {},
  loadingText: {},
  fallbackContainer: {},
  fallbackCard: {},
  fallbackIconBadge: {},
  fallbackTitle: {},
  fallbackMessage: {},
  fallbackRetryButton: {},
  fallbackRetryText: {},
  showcaseContainer: {},
};

const sampleMolecule: MoleculeInfo = {
  name: "Caffeine",
  formula: "C8H10N4O2",
  molecularWeight: "194.19 g/mol",
  cid: "2519",
  sdf2d: "sdf2d-data",
  sdf3d: "sdf3d-data",
  cif: "",
  codId: null,
  useCif: false,
  synonyms: ["caffeine"],
  description: "Caffeine description",
  properties: {},
  safety: {},
};

describe("MoleculeViewer", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    webViewMountCount = 0;
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("shows showcase when moleculeData is null and isLoading is false", () => {
    const { getByText, queryByTestId } = render(
      <MoleculeViewer
        moleculeData={null}
        isLoading={false}
        structureFormat="3d"
        vizStyle="ballStick"
        showLabels={false}
        isAnimated={true}
        styles={mockStyles}
      />,
    );

    expect(getByText("Featured Molecules")).toBeTruthy();
    expect(queryByTestId("molecule-webview")).toBeNull();
  });

  it("shows loading overlay on fresh mount before WEBVIEW_READY arrives, and dispatches structure on WEBVIEW_READY", async () => {
    const { getByTestId, getByText, queryByText } = render(
      <MoleculeViewer
        moleculeData={sampleMolecule}
        isLoading={false}
        structureFormat="3d"
        vizStyle="ballStick"
        showLabels={false}
        isAnimated={true}
        styles={mockStyles}
      />,
    );

    // Initial mount: WebView mounted, but not ready yet -> shows loading overlay and does NOT post speculatively
    expect(getByTestId("molecule-webview")).toBeTruthy();
    expect(getByText("Generating 3D Structure...")).toBeTruthy();
    expect(mockPostMessage).not.toHaveBeenCalled();

    const webview = getByTestId("molecule-webview");

    // Simulate WEBVIEW_READY message from WebView
    act(() => {
      webview.props.onMessage({
        nativeEvent: {
          data: JSON.stringify({ type: "WEBVIEW_READY" }),
        },
      });
    });

    // Structure message dispatched to WebView
    expect(mockPostMessage).toHaveBeenCalledWith(
      expect.stringContaining('"type":"LOAD_STRUCTURE"'),
    );
    expect(mockPostMessage).toHaveBeenCalledWith(
      expect.stringContaining("sdf3d-data"),
    );

    // Loading overlay dismissed once ready
    expect(queryByText("Generating 3D Structure...")).toBeNull();
  });

  it("ignores duplicate WEBVIEW_READY messages and does not re-dispatch LOAD_STRUCTURE", async () => {
    const { getByTestId } = render(
      <MoleculeViewer
        moleculeData={sampleMolecule}
        isLoading={false}
        structureFormat="3d"
        vizStyle="ballStick"
        showLabels={false}
        isAnimated={true}
        styles={mockStyles}
      />,
    );

    const webview = getByTestId("molecule-webview");

    // First WEBVIEW_READY message
    act(() => {
      webview.props.onMessage({
        nativeEvent: {
          data: JSON.stringify({ type: "WEBVIEW_READY" }),
        },
      });
    });

    expect(mockPostMessage).toHaveBeenCalledWith(
      expect.stringContaining('"type":"LOAD_STRUCTURE"'),
    );

    mockPostMessage.mockClear();

    // Duplicate WEBVIEW_READY message (e.g. from interval or window load)
    act(() => {
      webview.props.onMessage({
        nativeEvent: {
          data: JSON.stringify({ type: "WEBVIEW_READY" }),
        },
      });
    });

    // Should NOT re-dispatch LOAD_STRUCTURE
    expect(mockPostMessage).not.toHaveBeenCalled();
  });

  it("waits for WEBVIEW_READY without speculative pre-ready dispatches and constructs LOAD_STRUCTURE once with latest settings", async () => {
    const { getByTestId, queryByText, rerender } = render(
      <MoleculeViewer
        moleculeData={sampleMolecule}
        isLoading={false}
        structureFormat="3d"
        vizStyle="ballStick"
        showLabels={false}
        isAnimated={true}
        styles={mockStyles}
      />,
    );

    const webview = getByTestId("molecule-webview");

    // Advance timers by 1600ms before WEBVIEW_READY arrives -> no speculative LOAD_STRUCTURE sends
    act(() => {
      jest.advanceTimersByTime(1600);
    });
    expect(mockPostMessage).not.toHaveBeenCalled();

    // User taps style/labels/animation prior to WEBVIEW_READY -> still no premature bridge dispatches
    rerender(
      <MoleculeViewer
        moleculeData={sampleMolecule}
        isLoading={false}
        structureFormat="3d"
        vizStyle="stick"
        showLabels={true}
        isAnimated={false}
        styles={mockStyles}
      />,
    );
    expect(mockPostMessage).not.toHaveBeenCalled();

    // Now WebView finishes loading and sends WEBVIEW_READY
    act(() => {
      webview.props.onMessage({
        nativeEvent: {
          data: JSON.stringify({ type: "WEBVIEW_READY" }),
        },
      });
    });

    // Structure MUST be dispatched exactly once upon WEBVIEW_READY with latest ref settings
    expect(mockPostMessage).toHaveBeenCalledTimes(1);
    const payload = JSON.parse(mockPostMessage.mock.calls[0][0]);
    expect(payload).toMatchObject({
      type: "LOAD_STRUCTURE",
      data: "sdf3d-data",
      format: "sdf",
      style: "stick",
      labels: true,
      animate: false,
    });
    expect(queryByText("Generating 3D Structure...")).toBeNull();
  });

  it("restricts WebView navigation to about:blank and file:///android_asset/", () => {
    const { getByTestId } = render(
      <MoleculeViewer
        moleculeData={sampleMolecule}
        isLoading={false}
        structureFormat="3d"
        vizStyle="ballStick"
        showLabels={false}
        isAnimated={true}
        styles={mockStyles}
      />,
    );

    const webview = getByTestId("molecule-webview");
    expect(webview.props.originWhitelist).toEqual(["about:blank", "file://*"]);
    expect(
      webview.props.onShouldStartLoadWithRequest({ url: "about:blank" }),
    ).toBe(true);
    expect(
      webview.props.onShouldStartLoadWithRequest({
        url: "file:///android_asset/3Dmol-min.js",
      }),
    ).toBe(true);
    expect(
      webview.props.onShouldStartLoadWithRequest({
        url: "file:///data/local/tmp/secret.html",
      }),
    ).toBe(false);
    expect(
      webview.props.onShouldStartLoadWithRequest({
        url: "https://example.com",
      }),
    ).toBe(false);
  });

  it("updates settings via UPDATE_SETTINGS without re-loading the structure", async () => {
    const { getByTestId, rerender } = render(
      <MoleculeViewer
        moleculeData={sampleMolecule}
        isLoading={false}
        structureFormat="3d"
        vizStyle="ballStick"
        showLabels={false}
        isAnimated={true}
        styles={mockStyles}
      />,
    );

    const webview = getByTestId("molecule-webview");

    act(() => {
      webview.props.onMessage({
        nativeEvent: {
          data: JSON.stringify({ type: "WEBVIEW_READY" }),
        },
      });
    });

    mockPostMessage.mockClear();

    // Change style to "stick"
    rerender(
      <MoleculeViewer
        moleculeData={sampleMolecule}
        isLoading={false}
        structureFormat="3d"
        vizStyle="stick"
        showLabels={false}
        isAnimated={true}
        styles={mockStyles}
      />,
    );

    act(() => {
      jest.advanceTimersByTime(200);
    });

    expect(mockPostMessage).toHaveBeenCalledWith(
      expect.stringContaining('"type":"UPDATE_SETTINGS"'),
    );
    expect(mockPostMessage).toHaveBeenCalledWith(
      expect.stringContaining('"style":"stick"'),
    );
  });

  it("pauses animation when isInteracting becomes true and resumes when isInteracting becomes false", () => {
    const { getByTestId, rerender } = render(
      <MoleculeViewer
        moleculeData={sampleMolecule}
        isLoading={false}
        structureFormat="3d"
        vizStyle="ballStick"
        showLabels={false}
        isAnimated={true}
        isInteracting={false}
        styles={mockStyles}
      />,
    );

    const webview = getByTestId("molecule-webview");

    act(() => {
      webview.props.onMessage({
        nativeEvent: {
          data: JSON.stringify({ type: "WEBVIEW_READY" }),
        },
      });
    });

    mockPostMessage.mockClear();

    // User starts interacting with search/modals/sheets
    rerender(
      <MoleculeViewer
        moleculeData={sampleMolecule}
        isLoading={false}
        structureFormat="3d"
        vizStyle="ballStick"
        showLabels={false}
        isAnimated={true}
        isInteracting={true}
        styles={mockStyles}
      />,
    );

    expect(mockPostMessage).toHaveBeenCalledWith(
      JSON.stringify({ type: "PAUSE_ANIMATION" }),
    );

    mockPostMessage.mockClear();

    // User finishes interacting
    rerender(
      <MoleculeViewer
        moleculeData={sampleMolecule}
        isLoading={false}
        structureFormat="3d"
        vizStyle="ballStick"
        showLabels={false}
        isAnimated={true}
        isInteracting={false}
        styles={mockStyles}
      />,
    );

    expect(mockPostMessage).toHaveBeenCalledWith(
      JSON.stringify({ type: "RESUME_ANIMATION" }),
    );
  });

  it("captures snapshot via ref and triggers onSnapshotCaptured when SNAPSHOT_RESULT is received", () => {
    const onSnapshotCaptured = jest.fn();
    const viewerRef = React.createRef<any>();

    const { getByTestId } = render(
      <MoleculeViewer
        ref={viewerRef}
        moleculeData={sampleMolecule}
        isLoading={false}
        structureFormat="3d"
        vizStyle="ballStick"
        showLabels={false}
        isAnimated={true}
        styles={mockStyles}
        onSnapshotCaptured={onSnapshotCaptured}
      />,
    );

    const webview = getByTestId("molecule-webview");

    act(() => {
      webview.props.onMessage({
        nativeEvent: {
          data: JSON.stringify({ type: "WEBVIEW_READY" }),
        },
      });
    });

    mockPostMessage.mockClear();

    act(() => {
      viewerRef.current?.captureSnapshot();
    });

    expect(mockPostMessage).toHaveBeenCalledWith(
      JSON.stringify({ type: "CAPTURE_SNAPSHOT" }),
    );

    act(() => {
      webview.props.onMessage({
        nativeEvent: {
          data: JSON.stringify({
            type: "SNAPSHOT_RESULT",
            dataUri: "data:image/png;base64,sample-base64",
          }),
        },
      });
    });

    expect(onSnapshotCaptured).toHaveBeenCalledWith(
      "data:image/png;base64,sample-base64",
    );
  });

  it("handles SNAPSHOT_RESULT via fallback JSON parse when payload has non-standard key ordering", () => {
    const onSnapshotCaptured = jest.fn();
    const { getByTestId } = render(
      <MoleculeViewer
        moleculeData={sampleMolecule}
        isLoading={false}
        structureFormat="3d"
        vizStyle="ballStick"
        showLabels={false}
        isAnimated={true}
        styles={mockStyles}
        onSnapshotCaptured={onSnapshotCaptured}
      />,
    );

    const webview = getByTestId("molecule-webview");
    act(() => {
      webview.props.onMessage({
        nativeEvent: {
          data: JSON.stringify({
            dataUri: "data:image/png;base64,fallback-format",
            type: "SNAPSHOT_RESULT",
          }),
        },
      });
    });

    expect(onSnapshotCaptured).toHaveBeenCalledWith(
      "data:image/png;base64,fallback-format",
    );
  });

  it("calls onSnapshotCaptured with null when SNAPSHOT_ERROR is received", () => {
    const onSnapshotCaptured = jest.fn();
    const { getByTestId } = render(
      <MoleculeViewer
        moleculeData={sampleMolecule}
        isLoading={false}
        structureFormat="3d"
        vizStyle="ballStick"
        showLabels={false}
        isAnimated={true}
        styles={mockStyles}
        onSnapshotCaptured={onSnapshotCaptured}
      />,
    );

    const webview = getByTestId("molecule-webview");

    act(() => {
      webview.props.onMessage({
        nativeEvent: {
          data: JSON.stringify({
            type: "SNAPSHOT_ERROR",
            error: "Viewer not initialized",
          }),
        },
      });
    });

    expect(onSnapshotCaptured).toHaveBeenCalledWith(null);
  });

  it("captures snapshot with resolution option and handles captureSnapshotAsync resolution", async () => {
    const onSnapshotCaptured = jest.fn();
    const viewerRef = React.createRef<any>();

    const { getByTestId } = render(
      <MoleculeViewer
        ref={viewerRef}
        moleculeData={sampleMolecule}
        isLoading={false}
        structureFormat="3d"
        vizStyle="ballStick"
        showLabels={false}
        isAnimated={true}
        styles={mockStyles}
        onSnapshotCaptured={onSnapshotCaptured}
      />,
    );

    const webview = getByTestId("molecule-webview");

    act(() => {
      webview.props.onMessage({
        nativeEvent: {
          data: JSON.stringify({ type: "WEBVIEW_READY" }),
        },
      });
    });

    mockPostMessage.mockClear();

    // 1. captureSnapshot with resolution: "preview"
    act(() => {
      viewerRef.current?.captureSnapshot({ resolution: "preview" });
    });

    expect(mockPostMessage).toHaveBeenCalledWith(
      JSON.stringify({ type: "CAPTURE_SNAPSHOT", resolution: "preview" }),
    );

    mockPostMessage.mockClear();

    // 2. captureSnapshotAsync with resolution: "full"
    let asyncPromise: Promise<string | null>;
    act(() => {
      asyncPromise = viewerRef.current?.captureSnapshotAsync({
        resolution: "full",
      });
    });

    expect(mockPostMessage).toHaveBeenCalled();
    const sentMsg = JSON.parse(mockPostMessage.mock.calls[0][0]);
    expect(sentMsg.type).toBe("CAPTURE_SNAPSHOT");
    expect(sentMsg.resolution).toBe("full");
    expect(sentMsg.id).toBeDefined();

    // Respond with matching id
    await act(async () => {
      webview.props.onMessage({
        nativeEvent: {
          data: JSON.stringify({
            type: "SNAPSHOT_RESULT",
            dataUri: "data:image/png;base64,async-full-data",
            resolution: "full",
            id: sentMsg.id,
          }),
        },
      });
    });

    const result = await asyncPromise!;
    expect(result).toBe("data:image/png;base64,async-full-data");
    // onSnapshotCaptured should NOT be called for correlated async requests
    expect(onSnapshotCaptured).not.toHaveBeenCalled();
  });

  it("calls onSnapshotCaptured with null if captureSnapshot is called before webview is ready", () => {
    const onSnapshotCaptured = jest.fn();
    const viewerRef = React.createRef<any>();

    render(
      <MoleculeViewer
        ref={viewerRef}
        moleculeData={sampleMolecule}
        isLoading={false}
        structureFormat="3d"
        vizStyle="ballStick"
        showLabels={false}
        isAnimated={true}
        styles={mockStyles}
        onSnapshotCaptured={onSnapshotCaptured}
      />,
    );

    act(() => {
      viewerRef.current?.captureSnapshot();
    });

    expect(onSnapshotCaptured).toHaveBeenCalledWith(null);
  });

  it("calls onAtomPicked callback when ATOM_PICKED message is received from WebView", () => {
    const onAtomPicked = jest.fn();
    const { getByTestId } = render(
      <MoleculeViewer
        moleculeData={sampleMolecule}
        isLoading={false}
        structureFormat="3d"
        vizStyle="ballStick"
        showLabels={false}
        isAnimated={true}
        isMeasuring={true}
        onAtomPicked={onAtomPicked}
        styles={mockStyles}
      />,
    );

    const webview = getByTestId("molecule-webview");

    act(() => {
      webview.props.onMessage({
        nativeEvent: {
          data: JSON.stringify({
            type: "ATOM_PICKED",
            atom: {
              serial: 4,
              index: 3,
              elem: "N",
              x: 1.2,
              y: -0.5,
              z: 2.1,
            },
          }),
        },
      });
    });

    expect(onAtomPicked).toHaveBeenCalledWith({
      serial: 4,
      index: 3,
      elem: "N",
      x: 1.2,
      y: -0.5,
      z: 2.1,
    });
  });

  it("dispatches measurement commands via ref methods when webview is ready", () => {
    const viewerRef = React.createRef<any>();
    const { getByTestId } = render(
      <MoleculeViewer
        ref={viewerRef}
        moleculeData={sampleMolecule}
        isLoading={false}
        structureFormat="3d"
        vizStyle="ballStick"
        showLabels={false}
        isAnimated={true}
        styles={mockStyles}
      />,
    );

    const webview = getByTestId("molecule-webview");

    // Signal webview ready
    act(() => {
      webview.props.onMessage({
        nativeEvent: {
          data: JSON.stringify({ type: "WEBVIEW_READY" }),
        },
      });
    });

    mockPostMessage.mockClear();

    // Call drawMeasurements via ref
    act(() => {
      viewerRef.current?.drawMeasurements(
        "distance",
        [
          { serial: 1, index: 0, elem: "C", x: 0, y: 0, z: 0 },
          { serial: 2, index: 1, elem: "O", x: 1.4, y: 0, z: 0 },
        ],
        "1.400 Å",
      );
    });

    expect(mockPostMessage).toHaveBeenCalledWith(
      JSON.stringify({
        type: "DRAW_MEASUREMENTS",
        mode: "distance",
        atoms: [
          { serial: 1, index: 0, elem: "C", x: 0, y: 0, z: 0 },
          { serial: 2, index: 1, elem: "O", x: 1.4, y: 0, z: 0 },
        ],
        label: "1.400 Å",
      }),
    );

    mockPostMessage.mockClear();

    // Call clearMeasurements via ref
    act(() => {
      viewerRef.current?.clearMeasurements();
    });

    expect(mockPostMessage).toHaveBeenCalledWith(
      JSON.stringify({ type: "CLEAR_MEASUREMENTS" }),
    );

    mockPostMessage.mockClear();

    // Call setMeasurementMode via ref
    act(() => {
      viewerRef.current?.setMeasurementMode(true, "angle");
    });

    expect(mockPostMessage).toHaveBeenCalledWith(
      JSON.stringify({
        type: "SET_MEASUREMENT_MODE",
        active: true,
        mode: "angle",
      }),
    );
  });

  describe("WebView Crash-and-Remount Recovery Protection", () => {
    let warnSpy: jest.SpyInstance;

    beforeEach(() => {
      warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
    });

    afterEach(() => {
      warnSpy.mockRestore();
    });

    it("remounts the WebView once without calling reload() on the first onRenderProcessGone crash and recovers on WEBVIEW_READY", () => {
      const { getByTestId, queryByTestId, queryByText } = render(
        <MoleculeViewer
          moleculeData={sampleMolecule}
          isLoading={false}
          structureFormat="3d"
          vizStyle="ballStick"
          showLabels={false}
          isAnimated={true}
          styles={mockStyles}
        />,
      );

      expect(webViewMountCount).toBe(1);
      const webview = getByTestId("molecule-webview");

      act(() => {
        webview.props.onRenderProcessGone({
          nativeEvent: { didCrash: true },
        });
      });

      // Must remount native WebView via key increment rather than calling reload() on detached renderer
      expect(mockReload).not.toHaveBeenCalled();
      expect(webViewMountCount).toBe(2);
      expect(warnSpy).toHaveBeenCalledWith(
        "WebView render process gone, didCrash:",
        true,
      );
      expect(queryByTestId("render-fallback-card")).toBeNull();

      // Remounted WebView fires WEBVIEW_READY and loads structure cleanly
      const remountedWebView = getByTestId("molecule-webview");
      act(() => {
        remountedWebView.props.onMessage({
          nativeEvent: {
            data: JSON.stringify({ type: "WEBVIEW_READY" }),
          },
        });
      });

      expect(mockPostMessage).toHaveBeenCalledWith(
        expect.stringContaining('"type":"LOAD_STRUCTURE"'),
      );
      expect(queryByText("Generating 3D Structure...")).toBeNull();
    });

    it("clears pending readiness timeout timer on onRenderProcessGone crash", () => {
      const clearTimeoutSpy = jest.spyOn(global, "clearTimeout");
      const { getByTestId } = render(
        <MoleculeViewer
          moleculeData={sampleMolecule}
          isLoading={false}
          structureFormat="3d"
          vizStyle="ballStick"
          showLabels={false}
          isAnimated={true}
          styles={mockStyles}
        />,
      );

      const webview = getByTestId("molecule-webview");

      act(() => {
        webview.props.onRenderProcessGone({
          nativeEvent: { didCrash: true },
        });
      });

      expect(clearTimeoutSpy).toHaveBeenCalled();
      clearTimeoutSpy.mockRestore();
    });

    it("surfaces render-fallback-card when WEBVIEW_READY does not arrive before timeout after crash remount", () => {
      const { getByTestId, queryByTestId, queryByText } = render(
        <MoleculeViewer
          moleculeData={sampleMolecule}
          isLoading={false}
          structureFormat="3d"
          vizStyle="ballStick"
          showLabels={false}
          isAnimated={true}
          styles={mockStyles}
        />,
      );

      const webview = getByTestId("molecule-webview");

      // First crash triggers remount
      act(() => {
        webview.props.onRenderProcessGone({
          nativeEvent: { didCrash: false },
        });
      });
      expect(webViewMountCount).toBe(2);
      expect(queryByTestId("render-fallback-card")).toBeNull();

      // Advance past WEBVIEW_READY timeout without receiving WEBVIEW_READY
      act(() => {
        jest.advanceTimersByTime(10000);
      });

      expect(getByTestId("render-fallback-card")).toBeTruthy();
      expect(queryByTestId("molecule-webview")).toBeNull();
      expect(queryByText("Generating 3D Structure...")).toBeNull();
    });

    it("stops retrying and renders graceful fallback card on second onRenderProcessGone crash", () => {
      const { getByTestId, queryByTestId, getByText, queryByText } = render(
        <MoleculeViewer
          moleculeData={sampleMolecule}
          isLoading={false}
          structureFormat="3d"
          vizStyle="ballStick"
          showLabels={false}
          isAnimated={true}
          styles={mockStyles}
        />,
      );

      const webview = getByTestId("molecule-webview");

      // First crash: triggers 1st remount retry
      act(() => {
        webview.props.onRenderProcessGone({
          nativeEvent: { didCrash: true },
        });
      });
      expect(webViewMountCount).toBe(2);
      expect(mockReload).not.toHaveBeenCalled();
      expect(warnSpy).toHaveBeenCalledWith(
        "WebView render process gone, didCrash:",
        true,
      );
      expect(queryByTestId("render-fallback-card")).toBeNull();

      // Second crash on remounted WebView: stops retrying, unmounts crashed webview, shows fallback card
      const remountedWebView = getByTestId("molecule-webview");
      act(() => {
        remountedWebView.props.onRenderProcessGone({
          nativeEvent: { didCrash: true },
        });
      });

      expect(webViewMountCount).toBe(2);
      expect(mockReload).not.toHaveBeenCalled();

      // Fallback card is shown
      expect(getByTestId("render-fallback-card")).toBeTruthy();
      expect(getByText("Structure Unavailable")).toBeTruthy();
      expect(
        getByText(
          "The 3D rendering process encountered an error and could not display this molecule. You can try reloading or switching to 2D view.",
        ),
      ).toBeTruthy();

      // Crashed webview is unmounted
      expect(queryByTestId("molecule-webview")).toBeNull();

      // Loading overlay is hidden
      expect(queryByText("Generating 3D Structure...")).toBeNull();
    });

    it("resets crash state and remounts WebView when Try Again button is pressed", () => {
      const { getByTestId, queryByTestId } = render(
        <MoleculeViewer
          moleculeData={sampleMolecule}
          isLoading={false}
          structureFormat="3d"
          vizStyle="ballStick"
          showLabels={false}
          isAnimated={true}
          styles={mockStyles}
        />,
      );

      // Crash twice to trigger fallback card
      act(() => {
        getByTestId("molecule-webview").props.onRenderProcessGone({
          nativeEvent: { didCrash: true },
        });
      });
      act(() => {
        getByTestId("molecule-webview").props.onRenderProcessGone({
          nativeEvent: { didCrash: true },
        });
      });

      expect(getByTestId("render-fallback-card")).toBeTruthy();
      expect(queryByTestId("molecule-webview")).toBeNull();

      // Press "Try Again" button
      act(() => {
        fireEvent.press(getByTestId("render-fallback-retry-button"));
      });

      // Fallback card dismissed, WebView remounted
      expect(queryByTestId("render-fallback-card")).toBeNull();
      expect(getByTestId("molecule-webview")).toBeTruthy();
      expect(webViewMountCount).toBe(3);
    });

    it("resets crash state when active molecule changes", () => {
      const differentMolecule: MoleculeInfo = {
        ...sampleMolecule,
        name: "Aspirin",
        cid: "2244",
      };

      const { getByTestId, queryByTestId, rerender } = render(
        <MoleculeViewer
          moleculeData={sampleMolecule}
          isLoading={false}
          structureFormat="3d"
          vizStyle="ballStick"
          showLabels={false}
          isAnimated={true}
          styles={mockStyles}
        />,
      );

      // Crash twice to enter error state
      act(() => {
        getByTestId("molecule-webview").props.onRenderProcessGone({
          nativeEvent: { didCrash: true },
        });
      });
      act(() => {
        getByTestId("molecule-webview").props.onRenderProcessGone({
          nativeEvent: { didCrash: true },
        });
      });

      expect(getByTestId("render-fallback-card")).toBeTruthy();

      // Change active molecule
      rerender(
        <MoleculeViewer
          moleculeData={differentMolecule}
          isLoading={false}
          structureFormat="3d"
          vizStyle="ballStick"
          showLabels={false}
          isAnimated={true}
          styles={mockStyles}
        />,
      );

      expect(queryByTestId("render-fallback-card")).toBeNull();
      expect(getByTestId("molecule-webview")).toBeTruthy();
    });

    it("resets crash state when structureFormat changes from 3d to 2d", () => {
      const { getByTestId, queryByTestId, rerender } = render(
        <MoleculeViewer
          moleculeData={sampleMolecule}
          isLoading={false}
          structureFormat="3d"
          vizStyle="ballStick"
          showLabels={false}
          isAnimated={true}
          styles={mockStyles}
        />,
      );

      // Crash twice in 3d
      act(() => {
        getByTestId("molecule-webview").props.onRenderProcessGone({
          nativeEvent: { didCrash: true },
        });
      });
      act(() => {
        getByTestId("molecule-webview").props.onRenderProcessGone({
          nativeEvent: { didCrash: true },
        });
      });

      expect(getByTestId("render-fallback-card")).toBeTruthy();

      // Switch to 2D
      rerender(
        <MoleculeViewer
          moleculeData={sampleMolecule}
          isLoading={false}
          structureFormat="2d"
          vizStyle="ballStick"
          showLabels={false}
          isAnimated={true}
          styles={mockStyles}
        />,
      );

      expect(queryByTestId("render-fallback-card")).toBeNull();
      expect(getByTestId("molecule-webview")).toBeTruthy();
    });

    it("shows loading overlay while isLoading is true even when moleculeData is already loaded and keeps WebView mounted", () => {
      const { getByTestId, getByText, queryByText, rerender } = render(
        <MoleculeViewer
          moleculeData={sampleMolecule}
          isLoading={false}
          structureFormat="3d"
          vizStyle="ballStick"
          showLabels={false}
          isAnimated={false}
          styles={mockStyles}
        />,
      );

      const webview = getByTestId("molecule-webview");
      act(() => {
        webview.props.onMessage({
          nativeEvent: { data: JSON.stringify({ type: "WEBVIEW_READY" }) },
        });
      });
      expect(queryByText("Generating 3D Structure...")).toBeNull();

      rerender(
        <MoleculeViewer
          moleculeData={sampleMolecule}
          isLoading={true}
          structureFormat="3d"
          vizStyle="ballStick"
          showLabels={false}
          isAnimated={false}
          styles={mockStyles}
        />,
      );

      expect(getByTestId("molecule-webview")).toBeTruthy();
      expect(getByText("Generating 3D Structure...")).toBeTruthy();
    });
  });
});
