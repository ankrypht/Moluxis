import React, {
  useState,
  useRef,
  useEffect,
  useCallback,
  useMemo,
  forwardRef,
  useImperativeHandle,
} from "react";
import {
  View,
  Text,
  ActivityIndicator,
  TouchableOpacity,
  StyleProp,
  ViewStyle,
  AppState,
  AppStateStatus,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { WebView } from "react-native-webview";
import type { WebViewRenderProcessGoneEvent } from "react-native-webview/lib/WebViewTypes";

import {
  MoleculeInfo,
  VisualizationType,
  SavedCompoundItem,
  MeasurementMode,
  PickedAtom,
} from "../types";
import { getViewerSource } from "../constants/viewerHtml";
import { COLORS } from "../constants/colors";
import {
  MoleculeViewerStyles,
  getMoleculeViewerStyles,
} from "./MoleculeViewer.styles";
import { HomeScreen, HomeScreenStyles } from "./HomeScreen";
import { triggerImpactLight } from "../utils/haptics";
import { useScaleMetrics } from "../utils/scaling";

// In react-native-webview 14.x typings with React 19, the default generic P=undefined causes props to resolve as never
const WebViewComponent = WebView as unknown as React.ComponentType<any>;

interface WebViewReadyMessage {
  type: "WEBVIEW_READY";
}

function isWebViewReadyMessage(data: unknown): data is WebViewReadyMessage {
  return (
    typeof data === "object" &&
    data !== null &&
    (data as Record<string, unknown>).type === "WEBVIEW_READY"
  );
}

function buildLoadStructureMessage(
  moleculeData: MoleculeInfo,
  structureFormat: "3d" | "2d",
  vizStyle: VisualizationType,
  showLabels: boolean,
  animate: boolean,
): string {
  const useCif = moleculeData.useCif;
  const structureData =
    structureFormat === "2d"
      ? moleculeData.sdf2d || moleculeData.sdf3d
      : useCif
        ? moleculeData.cif
        : moleculeData.sdf3d;
  const structureFormatType =
    structureFormat === "2d" && moleculeData.sdf2d
      ? "sdf"
      : useCif
        ? "cif"
        : "sdf";

  return JSON.stringify({
    type: "LOAD_STRUCTURE",
    data: structureData,
    format: structureFormatType,
    style: vizStyle,
    labels: showLabels,
    animate,
  });
}

const UPDATE_DELAY_MS = 150;
const MAX_RENDER_RETRIES = 1;
const WEBVIEW_READY_TIMEOUT_MS = 10000;
const ORIGIN_WHITELIST = ["about:blank", "file://*"];
const NOOP = () => {};

export interface MoleculeViewerRef {
  captureSnapshot: (options?: { resolution?: "preview" | "full" }) => void;
  captureSnapshotAsync?: (options?: {
    resolution?: "preview" | "full";
    timeoutMs?: number;
  }) => Promise<string | null>;
  drawMeasurements: (
    mode: MeasurementMode,
    atoms: PickedAtom[],
    label?: string,
  ) => void;
  clearMeasurements: () => void;
  setMeasurementMode: (active: boolean, mode: MeasurementMode) => void;
}

export interface MoleculeViewerProps {
  moleculeData: MoleculeInfo | null;
  isLoading: boolean;
  structureFormat: "3d" | "2d";
  vizStyle: VisualizationType;
  showLabels: boolean;
  isAnimated: boolean;
  isInteracting?: boolean;
  isMeasuring?: boolean;
  measurementMode?: MeasurementMode;
  onAtomPicked?: (atom: PickedAtom) => void;
  containerStyle?: StyleProp<ViewStyle>;
  styles?: MoleculeViewerStyles & Partial<HomeScreenStyles>;
  onSelectMolecule?: (query: string) => void;
  topOffset?: number;
  initialScrollOffset?: number;
  onScrollOffsetChange?: (offset: number) => void;
  history?: SavedCompoundItem[];
  bookmarks?: SavedCompoundItem[];
  onOpenHistory?: (initialTab?: "history" | "bookmarks") => void;
  onOpenAbout?: () => void;
  onSnapshotCaptured?: (dataUri: string | null) => void;
}

export const MoleculeViewer = React.memo(
  forwardRef<MoleculeViewerRef, MoleculeViewerProps>(
    (
      {
        moleculeData,
        isLoading,
        structureFormat,
        vizStyle,
        showLabels,
        isAnimated,
        isInteracting = false,
        isMeasuring = false,
        measurementMode = "distance",
        onAtomPicked,
        containerStyle,
        styles: passedStyles,
        onSelectMolecule,
        topOffset,
        initialScrollOffset,
        onScrollOffsetChange,
        history,
        bookmarks,
        onOpenHistory,
        onOpenAbout,
        onSnapshotCaptured,
      },
      ref,
    ) => {
      const webViewRef = useRef<WebView>(null);
      const isWebViewReadyRef = useRef(false);
      const isAnimatedRef = useRef(isAnimated);
      const isInteractingRef = useRef(isInteracting);
      const vizStyleRef = useRef(vizStyle);
      const showLabelsRef = useRef(showLabels);
      const isMeasuringRef = useRef(isMeasuring);
      const measurementModeRef = useRef(measurementMode);
      const onAtomPickedRef = useRef(onAtomPicked);
      const onSnapshotCapturedRef = useRef(onSnapshotCaptured);
      const lastLoadedSignatureRef = useRef<string | null>(null);
      const readyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
        null,
      );
      const [webViewKey, setWebViewKey] = useState(0);
      const [isViewerReady, setIsViewerReady] = useState(false);
      const [hasRenderCrashed, setHasRenderCrashed] = useState(false);
      const metrics = useScaleMetrics();
      const ownStyles = useMemo(
        () => getMoleculeViewerStyles(metrics),
        [metrics],
      );
      const styles = passedStyles ?? ownStyles;
      const crashCountRef = useRef(0);
      const pendingSnapshotsRef = useRef<
        Map<
          string,
          {
            resolve: (uri: string | null) => void;
            timer: ReturnType<typeof setTimeout> | null;
          }
        >
      >(new Map());

      const clearReadyTimeout = useCallback(() => {
        if (readyTimeoutRef.current) {
          clearTimeout(readyTimeoutRef.current);
          readyTimeoutRef.current = null;
        }
      }, []);

      useEffect(() => {
        const pendingSnapshots = pendingSnapshotsRef.current;
        return () => {
          clearReadyTimeout();
          pendingSnapshots.forEach((pending) => {
            if (pending.timer) clearTimeout(pending.timer);
            pending.resolve(null);
          });
          pendingSnapshots.clear();
        };
      }, [clearReadyTimeout]);

      useEffect(() => {
        isAnimatedRef.current = isAnimated;
      }, [isAnimated]);

      useEffect(() => {
        isInteractingRef.current = isInteracting;
      }, [isInteracting]);

      useEffect(() => {
        vizStyleRef.current = vizStyle;
      }, [vizStyle]);

      useEffect(() => {
        showLabelsRef.current = showLabels;
      }, [showLabels]);

      useEffect(() => {
        isMeasuringRef.current = isMeasuring;
      }, [isMeasuring]);

      useEffect(() => {
        measurementModeRef.current = measurementMode;
      }, [measurementMode]);

      useEffect(() => {
        onAtomPickedRef.current = onAtomPicked;
      }, [onAtomPicked]);

      useEffect(() => {
        onSnapshotCapturedRef.current = onSnapshotCaptured;
      }, [onSnapshotCaptured]);

      const postToWebView = useCallback((message: string) => {
        if (
          webViewRef.current &&
          typeof (webViewRef.current as any).postMessage === "function"
        ) {
          webViewRef.current.postMessage(message);
        }
      }, []);

      useImperativeHandle(
        ref,
        () => ({
          captureSnapshot: (options?: { resolution?: "preview" | "full" }) => {
            if (isWebViewReadyRef.current) {
              if (options && options.resolution) {
                postToWebView(
                  JSON.stringify({
                    type: "CAPTURE_SNAPSHOT",
                    resolution: options.resolution,
                  }),
                );
              } else {
                postToWebView(JSON.stringify({ type: "CAPTURE_SNAPSHOT" }));
              }
            } else {
              onSnapshotCapturedRef.current?.(null);
            }
          },
          captureSnapshotAsync: (options?: {
            resolution?: "preview" | "full";
            timeoutMs?: number;
          }) => {
            return new Promise<string | null>((resolve) => {
              if (!isWebViewReadyRef.current) {
                resolve(null);
                return;
              }

              const resolution = options?.resolution || "full";
              const timeoutMs = options?.timeoutMs || 5000;
              const id = `snap_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

              const timer = setTimeout(() => {
                if (pendingSnapshotsRef.current.has(id)) {
                  pendingSnapshotsRef.current.delete(id);
                  resolve(null);
                }
              }, timeoutMs);

              pendingSnapshotsRef.current.set(id, { resolve, timer });

              postToWebView(
                JSON.stringify({
                  type: "CAPTURE_SNAPSHOT",
                  resolution,
                  id,
                }),
              );
            });
          },
          drawMeasurements: (
            mode: MeasurementMode,
            atoms: PickedAtom[],
            label?: string,
          ) => {
            if (isWebViewReadyRef.current) {
              postToWebView(
                JSON.stringify({
                  type: "DRAW_MEASUREMENTS",
                  mode,
                  atoms,
                  label,
                }),
              );
            }
          },
          clearMeasurements: () => {
            if (isWebViewReadyRef.current) {
              postToWebView(JSON.stringify({ type: "CLEAR_MEASUREMENTS" }));
            }
          },
          setMeasurementMode: (active: boolean, mode: MeasurementMode) => {
            if (isWebViewReadyRef.current) {
              postToWebView(
                JSON.stringify({
                  type: "SET_MEASUREMENT_MODE",
                  active,
                  mode,
                }),
              );
            }
          },
        }),
        [postToWebView],
      );

      // Synchronize measurement mode with WebView when active state or mode changes
      useEffect(() => {
        if (isWebViewReadyRef.current) {
          postToWebView(
            JSON.stringify({
              type: "SET_MEASUREMENT_MODE",
              active: Boolean(isMeasuring),
              mode: measurementMode,
            }),
          );
        }
      }, [isMeasuring, measurementMode, postToWebView]);

      const isWebViewActive = Boolean(moleculeData || isLoading);
      const webViewSource = useMemo(() => {
        if (!isWebViewActive) return undefined;
        return getViewerSource();
      }, [isWebViewActive]);

      // Fallback timeout: surface fallback card if WebView fails to signal readiness after mount or crash remount
      useEffect(() => {
        if (!isWebViewActive || isViewerReady || hasRenderCrashed) {
          clearReadyTimeout();
          return;
        }

        clearReadyTimeout();
        readyTimeoutRef.current = setTimeout(() => {
          readyTimeoutRef.current = null;
          isWebViewReadyRef.current = false;
          setIsViewerReady(false);
          lastLoadedSignatureRef.current = null;
          setHasRenderCrashed(true);
        }, WEBVIEW_READY_TIMEOUT_MS);

        return clearReadyTimeout;
      }, [
        isWebViewActive,
        isViewerReady,
        hasRenderCrashed,
        webViewKey,
        clearReadyTimeout,
      ]);

      // Pause WebGL rendering when app is backgrounded or inactive, or on unmount, to prevent RenderThread deadlocks
      useEffect(() => {
        const subscription = AppState.addEventListener(
          "change",
          (nextAppState: AppStateStatus) => {
            if (nextAppState === "active") {
              if (isAnimatedRef.current && !isInteractingRef.current) {
                postToWebView(JSON.stringify({ type: "RESUME_ANIMATION" }));
              }
            } else {
              postToWebView(JSON.stringify({ type: "PAUSE_ANIMATION" }));
            }
          },
        );

        return () => {
          subscription.remove();
          postToWebView(JSON.stringify({ type: "PAUSE_ANIMATION" }));
        };
      }, [postToWebView]);

      // Pause WebGL rendering while user is interacting with UI overlays (modals, sheets, inputs)
      useEffect(() => {
        if (!isViewerReady) return;
        if (isInteracting) {
          postToWebView(JSON.stringify({ type: "PAUSE_ANIMATION" }));
        } else if (
          isAnimatedRef.current &&
          AppState.currentState !== "background" &&
          AppState.currentState !== "inactive"
        ) {
          postToWebView(JSON.stringify({ type: "RESUME_ANIMATION" }));
        }
      }, [isInteracting, isViewerReady, postToWebView]);

      // Reset readiness and loaded signature when WebView is unmounted (e.g., returning to showcase)
      useEffect(() => {
        if (!moleculeData && !isLoading) {
          isWebViewReadyRef.current = false;
          lastLoadedSignatureRef.current = null;
          // eslint-disable-next-line react-hooks/set-state-in-effect
          setIsViewerReady(false);
          crashCountRef.current = 0;
          setHasRenderCrashed(false);
          clearReadyTimeout();
        }
      }, [moleculeData, isLoading, clearReadyTimeout]);

      const currentSignature = useMemo(() => {
        if (!moleculeData) return null;
        return `${moleculeData.cid || moleculeData.name}_${structureFormat}_${moleculeData.useCif ? "cif" : "sdf"}`;
      }, [moleculeData, structureFormat]);

      // Reset crash state whenever the active molecule or format changes
      useEffect(() => {
        crashCountRef.current = 0;
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setHasRenderCrashed(false);
      }, [currentSignature]);

      const handleRetry = useCallback(() => {
        triggerImpactLight();
        clearReadyTimeout();
        crashCountRef.current = 0;
        setHasRenderCrashed(false);
        isWebViewReadyRef.current = false;
        setIsViewerReady(false);
        lastLoadedSignatureRef.current = null;
        setWebViewKey((prev) => prev + 1);
      }, [clearReadyTimeout]);

      // Dispatch LOAD_STRUCTURE when moleculeData or structureFormat changes in an already-ready WebView
      useEffect(() => {
        if (!moleculeData || !currentSignature || !isWebViewReadyRef.current) {
          return;
        }

        // Avoid redundant LOAD_STRUCTURE if this exact structure has already been rendered in this ready WebView
        if (lastLoadedSignatureRef.current === currentSignature) {
          return;
        }

        const shouldAnimate =
          isAnimatedRef.current && !isInteractingRef.current;
        const message = buildLoadStructureMessage(
          moleculeData,
          structureFormat,
          vizStyleRef.current,
          showLabelsRef.current,
          shouldAnimate,
        );

        lastLoadedSignatureRef.current = currentSignature;
        postToWebView(message);
      }, [moleculeData, currentSignature, structureFormat, postToWebView]);

      // Track settings changes to dispatch UPDATE_SETTINGS without re-clearing the model
      const prevSettingsRef = useRef({
        vizStyle,
        showLabels,
        isAnimated,
        signature: currentSignature,
      });

      useEffect(() => {
        // If the structure itself changed, LOAD_STRUCTURE already applies style/labels/animate
        if (prevSettingsRef.current.signature !== currentSignature) {
          prevSettingsRef.current = {
            vizStyle,
            showLabels,
            isAnimated,
            signature: currentSignature,
          };
          return;
        }

        // If settings have not changed, do nothing
        if (
          prevSettingsRef.current.vizStyle === vizStyle &&
          prevSettingsRef.current.showLabels === showLabels &&
          prevSettingsRef.current.isAnimated === isAnimated
        ) {
          return;
        }

        prevSettingsRef.current = {
          vizStyle,
          showLabels,
          isAnimated,
          signature: currentSignature,
        };

        if (moleculeData && isWebViewReadyRef.current) {
          const timer = setTimeout(() => {
            const shouldAnimate = isAnimated && !isInteractingRef.current;
            const message = JSON.stringify({
              type: "UPDATE_SETTINGS",
              style: vizStyle,
              labels: showLabels,
              animate: shouldAnimate,
            });
            postToWebView(message);
          }, UPDATE_DELAY_MS);
          return () => clearTimeout(timer);
        }
      }, [
        moleculeData,
        currentSignature,
        vizStyle,
        showLabels,
        isAnimated,
        postToWebView,
      ]);

      const onWebViewMessage = useCallback(
        (event: any) => {
          try {
            const rawData = event?.nativeEvent?.data;
            const data =
              typeof rawData === "string" ? JSON.parse(rawData) : rawData;
            if (
              data &&
              data.type === "SNAPSHOT_RESULT" &&
              typeof data.dataUri === "string"
            ) {
              const id = data.id;
              if (id && pendingSnapshotsRef.current.has(id)) {
                const pending = pendingSnapshotsRef.current.get(id);
                pendingSnapshotsRef.current.delete(id);
                if (pending?.timer) clearTimeout(pending.timer);
                pending?.resolve(data.dataUri);
                return;
              }
              onSnapshotCapturedRef.current?.(data.dataUri);
              return;
            }
            if (data && data.type === "SNAPSHOT_ERROR") {
              const id = data.id;
              if (id && pendingSnapshotsRef.current.has(id)) {
                const pending = pendingSnapshotsRef.current.get(id);
                pendingSnapshotsRef.current.delete(id);
                if (pending?.timer) clearTimeout(pending.timer);
                pending?.resolve(null);
                return;
              }
              onSnapshotCapturedRef.current?.(null);
              return;
            }
            if (data && data.type === "ATOM_PICKED" && data.atom) {
              onAtomPickedRef.current?.(data.atom);
              return;
            }
            if (isWebViewReadyMessage(data)) {
              isWebViewReadyRef.current = true;
              setIsViewerReady(true);
              clearReadyTimeout();

              if (isMeasuringRef.current) {
                postToWebView(
                  JSON.stringify({
                    type: "SET_MEASUREMENT_MODE",
                    active: true,
                    mode: measurementModeRef.current,
                  }),
                );
              }

              if (
                moleculeData &&
                currentSignature &&
                lastLoadedSignatureRef.current !== currentSignature
              ) {
                const shouldAnimate =
                  isAnimatedRef.current && !isInteractingRef.current;
                const message = buildLoadStructureMessage(
                  moleculeData,
                  structureFormat,
                  vizStyleRef.current,
                  showLabelsRef.current,
                  shouldAnimate,
                );
                lastLoadedSignatureRef.current = currentSignature;
                postToWebView(message);
              }
            }
          } catch {
            // Silently handle non-JSON messages
          }
        },
        [
          moleculeData,
          currentSignature,
          structureFormat,
          postToWebView,
          clearReadyTimeout,
        ],
      );

      const handleShouldStartLoadWithRequest = useCallback(
        (request: { url?: string }) => {
          const url = request?.url || "";
          return (
            url === "about:blank" || url.startsWith("file:///android_asset/")
          );
        },
        [],
      );

      return (
        <View style={[styles.viewerContainer, containerStyle]}>
          {(moleculeData || isLoading) && !hasRenderCrashed && (
            <WebViewComponent
              key={webViewKey}
              ref={webViewRef}
              originWhitelist={ORIGIN_WHITELIST}
              onShouldStartLoadWithRequest={handleShouldStartLoadWithRequest}
              source={webViewSource}
              style={styles.webview}
              scrollEnabled={false}
              overScrollMode="never"
              androidLayerType="none"
              onLoadStart={() => {
                isWebViewReadyRef.current = false;
                setIsViewerReady(false);
                lastLoadedSignatureRef.current = null;
                pendingSnapshotsRef.current.forEach((pending) => {
                  if (pending.timer) clearTimeout(pending.timer);
                  pending.resolve(null);
                });
                pendingSnapshotsRef.current.clear();
              }}
              onRenderProcessGone={(
                syntheticEvent: WebViewRenderProcessGoneEvent,
              ) => {
                const { didCrash } = syntheticEvent.nativeEvent;
                console.warn(
                  "WebView render process gone, didCrash:",
                  didCrash,
                );
                clearReadyTimeout();
                isWebViewReadyRef.current = false;
                setIsViewerReady(false);
                lastLoadedSignatureRef.current = null;
                pendingSnapshotsRef.current.forEach((pending) => {
                  if (pending.timer) clearTimeout(pending.timer);
                  pending.resolve(null);
                });
                pendingSnapshotsRef.current.clear();

                if (crashCountRef.current < MAX_RENDER_RETRIES) {
                  crashCountRef.current += 1;
                  setWebViewKey((prev) => prev + 1);
                } else {
                  setHasRenderCrashed(true);
                }
              }}
              onMessage={onWebViewMessage}
            />
          )}
          {hasRenderCrashed && (
            <View
              style={styles.fallbackContainer}
              testID="render-fallback-card"
            >
              <View style={styles.fallbackCard}>
                <View style={styles.fallbackIconBadge}>
                  <Ionicons
                    name="alert-circle-outline"
                    size={28}
                    color={COLORS.warning}
                  />
                </View>
                <Text allowFontScaling={false} style={styles.fallbackTitle}>
                  Structure Unavailable
                </Text>
                <Text allowFontScaling={false} style={styles.fallbackMessage}>
                  {structureFormat === "3d"
                    ? "The 3D rendering process encountered an error and could not display this molecule. You can try reloading or switching to 2D view."
                    : "The rendering process encountered an error and could not display this structure. You can try reloading."}
                </Text>
                <TouchableOpacity
                  style={styles.fallbackRetryButton}
                  onPress={handleRetry}
                  activeOpacity={0.75}
                  accessibilityRole="button"
                  accessibilityLabel="Try again"
                  testID="render-fallback-retry-button"
                >
                  <Ionicons
                    name="refresh-outline"
                    size={16}
                    color={COLORS.textOnPrimary}
                  />
                  <Text
                    allowFontScaling={false}
                    style={styles.fallbackRetryText}
                  >
                    Try Again
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
          {!hasRenderCrashed &&
            ((isLoading && !moleculeData) ||
              (moleculeData && !isViewerReady)) && (
              <View style={styles.loadingOverlay} pointerEvents="none">
                <ActivityIndicator size="large" color={COLORS.primary} />
                <Text allowFontScaling={false} style={styles.loadingText}>
                  Generating 3D Structure...
                </Text>
              </View>
            )}
          {!moleculeData && !isLoading && (
            <HomeScreen
              onSelectMolecule={onSelectMolecule || NOOP}
              styles={
                passedStyles && "featuredContainer" in passedStyles
                  ? (passedStyles as Partial<HomeScreenStyles>)
                  : undefined
              }
              topOffset={topOffset}
              initialScrollOffset={initialScrollOffset}
              onScrollOffsetChange={onScrollOffsetChange}
              history={history}
              bookmarks={bookmarks}
              onOpenHistory={onOpenHistory}
              onOpenAbout={onOpenAbout}
            />
          )}
        </View>
      );
    },
  ),
);

MoleculeViewer.displayName = "MoleculeViewer";
