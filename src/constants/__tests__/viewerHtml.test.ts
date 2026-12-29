import fs from "fs";
import path from "path";
import vm from "vm";
import { getViewerHtml, getViewerSource } from "../viewerHtml";
import { COLORS } from "../colors";

const VIEWER_HTML = getViewerHtml();
const ASSET_PATH = path.resolve(
  __dirname,
  "../../../assets/3dmol/3Dmol-min.js",
);

function extractViewerInlineScript(html: string): string {
  const marker = '<div id="container"></div>';
  const markerIdx = html.indexOf(marker);
  if (markerIdx === -1) {
    throw new Error("Container element not found in VIEWER_HTML");
  }
  const scriptStart = html.indexOf("<script>", markerIdx);
  const scriptEnd = html.lastIndexOf("</script>");
  if (scriptStart === -1 || scriptEnd === -1) {
    throw new Error("Inline viewer script not found in VIEWER_HTML");
  }
  return html.slice(scriptStart + "<script>".length, scriptEnd);
}

interface HarnessOptions {
  viewer?: any;
}

function createViewerRuntime(options: HarnessOptions = {}) {
  const postedMessages: any[] = [];
  const windowListeners: Record<string, ((event: any) => void)[]> = {};
  const documentListeners: Record<string, ((event: any) => void)[]> = {};
  let rafId = 0;

  const mockContainer = {
    querySelector: () => null,
  };

  const context: Record<string, any> = {
    console,
    Math,
    JSON,
    Date,
    Array,
    Object,
    Map,
    Set,
    String,
    Number,
    Boolean,
    RegExp,
    Error,
    TypeError,
    Float32Array,
    Uint8Array,
    Uint16Array,
    Int32Array,
    TextEncoder,
    TextDecoder,
    parseFloat,
    parseInt,
    isNaN,
    isFinite,
    setTimeout: jest.fn(() => 1),
    clearTimeout: jest.fn(),
    setInterval: jest.fn(() => 1),
    clearInterval: jest.fn(),
    navigator: { userAgent: "jest" },
    requestAnimationFrame: jest.fn(() => ++rafId),
    cancelAnimationFrame: jest.fn(),
    document: {
      hidden: false,
      readyState: "loading",
      getElementById: (id: string) =>
        id === "container" ? mockContainer : null,
      querySelector: () => null,
      createElement: () => ({
        width: 0,
        height: 0,
        style: {},
        getContext: () => null,
        toDataURL: () => "data:image/png;base64,mock",
      }),
      addEventListener: (type: string, cb: (event: any) => void) => {
        if (!documentListeners[type]) documentListeners[type] = [];
        documentListeners[type].push(cb);
      },
    },
    ReactNativeWebView: {
      postMessage: (msg: string) => {
        postedMessages.push(JSON.parse(msg));
      },
    },
    addEventListener: (type: string, cb: (event: any) => void) => {
      if (!windowListeners[type]) windowListeners[type] = [];
      windowListeners[type].push(cb);
    },
  };

  context.window = context;
  context.self = context;
  context.globalThis = context;

  context.$3Dmol = {
    createViewer: jest.fn(() => options.viewer),
  };

  const inlineScript = extractViewerInlineScript(VIEWER_HTML);
  vm.runInNewContext(inlineScript, context);

  return {
    context,
    postedMessages,
    viewer: options.viewer,
    dispatchMessage: (payload: Record<string, unknown>) => {
      const event = { data: JSON.stringify(payload) };
      (windowListeners.message || []).forEach((cb) => cb(event));
    },
  };
}

describe("VIEWER_HTML", () => {
  it("should be a string containing essential HTML elements via getViewerHtml", () => {
    const html = getViewerHtml();
    expect(typeof html).toBe("string");
    expect(html).toContain("<!DOCTYPE html>");
    expect(html).toContain("<html>");
    expect(html).toContain("<head>");
    expect(html).toContain("<body>");
    expect(html).toContain('<div id="container"></div>');
  });

  it("should memoize getViewerHtml and getViewerSource singletons", () => {
    const html1 = getViewerHtml();
    const html2 = getViewerHtml();
    expect(html1).toBe(html2);
    const source1 = getViewerSource();
    const source2 = getViewerSource();
    expect(source1).toBe(source2);
    expect(source1.html).toBe(html1);
    expect(source1.baseUrl).toBe("file:///android_asset/");
  });

  it("should contain the correct Content-Security-Policy allowing only local asset 3Dmol script", () => {
    expect(VIEWER_HTML).toContain('http-equiv="Content-Security-Policy"');
    expect(VIEWER_HTML).toContain("default-src 'none'");
    expect(VIEWER_HTML).toContain(
      "script-src 'self' file:///android_asset/3Dmol-min.js 'unsafe-inline' 'unsafe-eval'",
    );
    expect(VIEWER_HTML).toContain("worker-src blob:");
    expect(VIEWER_HTML).toContain("child-src blob:");
    expect(VIEWER_HTML).not.toContain("https://3Dmol.csb.pitt.edu");
  });

  it("should guard against duplicate readiness notifications and re-initialization", () => {
    expect(VIEWER_HTML).toContain("let isReadyNotified = false");
    expect(VIEWER_HTML).toContain("if (isReadyNotified) return");
    expect(VIEWER_HTML).toContain("if (viewer) return");
    expect(VIEWER_HTML).toContain("const MAX_NOTIFY_READY_RETRIES = 100");
    expect(VIEWER_HTML).toContain(
      "else if (notifyReadyRetries < MAX_NOTIFY_READY_RETRIES)",
    );
  });

  it("should reference external android_asset 3Dmol-min.js instead of inlining it in JS bundle", () => {
    expect(VIEWER_HTML).toContain(
      '<script src="file:///android_asset/3Dmol-min.js"></script>',
    );
    expect(fs.existsSync(ASSET_PATH)).toBe(true);
    expect(fs.statSync(ASSET_PATH).size).toBeGreaterThan(400000);
    expect(VIEWER_HTML.length).toBeLessThan(30000);
  });

  it("should contain key JavaScript functions and logic", () => {
    expect(VIEWER_HTML).toContain("function init()");
    expect(VIEWER_HTML).toContain("function applyStyle()");
    expect(VIEWER_HTML).toContain("function clearElementLabels()");
    expect(VIEWER_HTML).toContain("window.loadStructure = function");
    expect(VIEWER_HTML).toContain("window.updateSettings = function");
    expect(VIEWER_HTML).toContain("window.ReactNativeWebView.postMessage");
    expect(VIEWER_HTML).toContain(
      "window.addEventListener('message', messageHandler)",
    );
    expect(VIEWER_HTML).toContain("const check3Dmol = setInterval");
  });

  it("should use a 30fps throttled requestAnimationFrame animation loop instead of unthrottled spin intervals", () => {
    expect(VIEWER_HTML).toContain("function animationLoop(timestamp)");
    expect(VIEWER_HTML).toContain(
      "window.requestAnimationFrame(animationLoop)",
    );
    expect(VIEWER_HTML).toContain(
      "window.cancelAnimationFrame(animationFrameId)",
    );
    expect(VIEWER_HTML).toContain("function startAnimation()");
    expect(VIEWER_HTML).toContain("function stopAnimation()");
    expect(VIEWER_HTML).toContain("const TARGET_FPS = 30");
    expect(VIEWER_HTML).toContain("viewer.rotate(deltaAngle, 'vy')");
  });

  it("should configure 3Dmol with antialias: false to prevent offscreen FBO overhead and shader compilation stalls", () => {
    expect(VIEWER_HTML).toContain("antialias: false");
  });

  it("should handle PAUSE_ANIMATION and RESUME_ANIMATION messages safely", () => {
    expect(VIEWER_HTML).toContain("message.type === 'PAUSE_ANIMATION'");
    expect(VIEWER_HTML).toContain("stopAnimation()");
    expect(VIEWER_HTML).toContain("message.type === 'RESUME_ANIMATION'");
    expect(VIEWER_HTML).toContain("startAnimation()");
  });

  it("should handle CAPTURE_SNAPSHOT messages with offscreen canvas downscaling capped to 1440px or 256px for preview", () => {
    expect(VIEWER_HTML).toContain("message.type === 'CAPTURE_SNAPSHOT'");
    expect(VIEWER_HTML).toContain("var maxDim = 1440");
    expect(VIEWER_HTML).toContain("if (resolution === 'preview')");
    expect(VIEWER_HTML).toContain("maxDim = 256");
    expect(VIEWER_HTML).toContain("imageSmoothingQuality = 'high'");
    expect(VIEWER_HTML).toContain("offscreenCanvas.toDataURL('image/png')");
    expect(VIEWER_HTML).toContain("viewer.pngURI()");
    expect(VIEWER_HTML).toContain("type: 'SNAPSHOT_RESULT'");
  });

  it("should batch label creation across requestAnimationFrame with cancellation token", () => {
    expect(VIEWER_HTML).toContain("const LABEL_CHUNK_SIZE = 40");
    expect(VIEWER_HTML).toContain("let labelGeneration = 0");
    expect(VIEWER_HTML).toContain("function cancelLabelBatch()");
    expect(VIEWER_HTML).toContain("processLabelBatch()");
    expect(VIEWER_HTML).toContain("currentBatchId !== labelGeneration");
  });

  it("should throttle rapid atom picking with a 100ms cooldown", () => {
    expect(VIEWER_HTML).toContain("const ATOM_PICK_COOLDOWN_MS = 100");
    expect(VIEWER_HTML).toContain(
      "now - lastAtomPickTime < ATOM_PICK_COOLDOWN_MS",
    );
  });

  it("should support interactive atom picking and measurement messages with isolated labels and 3D struts", () => {
    expect(VIEWER_HTML).toContain("function setupAtomPicking(");
    expect(VIEWER_HTML).toContain("function clearMeasurementVisuals(");
    expect(VIEWER_HTML).toContain("function drawMeasurements(");
    expect(VIEWER_HTML).toContain("type: 'ATOM_PICKED'");
    expect(VIEWER_HTML).toContain("message.type === 'SET_MEASUREMENT_MODE'");
    expect(VIEWER_HTML).toContain("message.type === 'DRAW_MEASUREMENTS'");
    expect(VIEWER_HTML).toContain("message.type === 'CLEAR_MEASUREMENTS'");
    expect(VIEWER_HTML).toContain("let elementLabels = []");
    expect(VIEWER_HTML).toContain("let measurementLabels = []");
    expect(VIEWER_HTML).toContain("viewer.addCylinder");
    expect(VIEWER_HTML).toContain("function getDynamicAtomMeshRadius(");
  });

  it("should have dark theme styles", () => {
    expect(VIEWER_HTML).toContain(`background-color: ${COLORS.background}`);
  });

  describe("WebView message handler & 3Dmol lifecycle", () => {
    it("emits WEBVIEW_READY on init and preserves setupAtomPicking before applyStyle in LOAD_STRUCTURE", () => {
      const callOrder: string[] = [];
      const mockModel = {
        selectedAtoms: jest.fn(() => [
          { elem: "Ca", x: 0, y: 0, z: 0, index: 0, serial: 1 },
          { elem: "F", x: 1.36, y: 1.36, z: 1.36, index: 1, serial: 2 },
        ]),
      };
      const mockViewer = {
        addModel: jest.fn(() => mockModel),
        clear: jest.fn(),
        zoomTo: jest.fn(),
        zoom: jest.fn(),
        setStyle: jest.fn(() => callOrder.push("setStyle")),
        setClickable: jest.fn(() => callOrder.push("setClickable")),
        addLabel: jest.fn((text: string) => ({ id: text })),
        removeLabel: jest.fn(),
        addSphere: jest.fn(() => ({ id: "sphere" })),
        addCylinder: jest.fn(() => ({ id: "cyl" })),
        removeShape: jest.fn(),
        render: jest.fn(() => callOrder.push("render")),
        spin: jest.fn(),
      };

      const { postedMessages, dispatchMessage } = createViewerRuntime({
        viewer: mockViewer,
      });

      expect(postedMessages).toEqual([{ type: "WEBVIEW_READY" }]);

      // Turn measurement mode on before structure arrives
      dispatchMessage({
        type: "SET_MEASUREMENT_MODE",
        active: true,
        mode: "distance",
      });
      expect(mockViewer.setClickable).toHaveBeenCalledWith(
        {},
        true,
        expect.any(Function),
      );
      expect(mockViewer.render).toHaveBeenCalledTimes(1);

      callOrder.length = 0;
      mockViewer.render.mockClear();

      dispatchMessage({
        type: "LOAD_STRUCTURE",
        data: "cif-data",
        format: "cif",
        style: "ballStick",
        labels: true,
        animate: false,
      });

      expect(mockViewer.addModel).toHaveBeenCalledWith("cif-data", "cif", {});
      // setupAtomPicking runs BEFORE setStyle and render so intersectionShape & clickables are populated together
      expect(callOrder).toEqual(["setClickable", "setStyle", "render"]);
      expect(mockViewer.render).toHaveBeenCalledTimes(1);

      // Switching molecules explicitly disposes element labels via removeLabel before viewer.clear()
      mockViewer.removeLabel.mockClear();
      mockViewer.clear.mockClear();
      dispatchMessage({
        type: "LOAD_STRUCTURE",
        data: "sdf-data",
        format: "sdf",
        style: "ballStick",
        labels: false,
        animate: false,
      });

      expect(mockViewer.removeLabel).toHaveBeenCalledTimes(2);
      expect(mockViewer.addModel).toHaveBeenLastCalledWith(
        "sdf-data",
        "sdf",
        {},
      );
    });

    it("consolidates viewer.render() across applyStyle, drawMeasurements, and SET_MEASUREMENT_MODE", () => {
      const mockModel = {
        selectedAtoms: jest.fn(() => [
          { elem: "O", x: 0, y: 0, z: 0, index: 0, serial: 1 },
          { elem: "H", x: 0.96, y: 0, z: 0, index: 1, serial: 2 },
        ]),
      };
      const mockViewer = {
        addModel: jest.fn(() => mockModel),
        clear: jest.fn(),
        zoomTo: jest.fn(),
        zoom: jest.fn(),
        setStyle: jest.fn(),
        setClickable: jest.fn(),
        addLabel: jest.fn((text: string) => ({ id: text })),
        removeLabel: jest.fn(),
        addSphere: jest.fn(() => ({ id: "sphere" })),
        addCylinder: jest.fn(() => ({ id: "cyl" })),
        removeShape: jest.fn(),
        render: jest.fn(),
        spin: jest.fn(),
      };

      const { dispatchMessage } = createViewerRuntime({ viewer: mockViewer });

      dispatchMessage({
        type: "LOAD_STRUCTURE",
        data: "sdf-data",
        format: "sdf",
        style: "ballStick",
        labels: false,
        animate: false,
      });

      mockViewer.render.mockClear();
      dispatchMessage({
        type: "SET_MEASUREMENT_MODE",
        active: true,
        mode: "distance",
      });
      expect(mockViewer.render).toHaveBeenCalledTimes(1);

      mockViewer.render.mockClear();
      dispatchMessage({
        type: "DRAW_MEASUREMENTS",
        mode: "distance",
        atoms: [
          { serial: 1, index: 0, elem: "O", x: 0, y: 0, z: 0 },
          { serial: 2, index: 1, elem: "H", x: 0.96, y: 0, z: 0 },
        ],
        label: "0.960 Å",
      });
      expect(mockViewer.render).toHaveBeenCalledTimes(1);

      // UPDATE_SETTINGS with labels: true AND active measurement should only invoke viewer.render() once synchronously
      mockViewer.render.mockClear();
      dispatchMessage({
        type: "UPDATE_SETTINGS",
        style: "stick",
        labels: true,
        animate: false,
      });
      expect(mockViewer.render).toHaveBeenCalledTimes(1);

      // Deactivating measurement mode clears visuals + sets clickable=false in a single render
      mockViewer.render.mockClear();
      dispatchMessage({
        type: "SET_MEASUREMENT_MODE",
        active: false,
        mode: "distance",
      });
      expect(mockViewer.render).toHaveBeenCalledTimes(1);
    });
  });
});
