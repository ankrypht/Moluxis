import React, {
  createContext,
  createElement,
  useContext,
  useMemo,
} from "react";
import { Dimensions, PixelRatio, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BREAKPOINTS } from "../constants/theme";

// Reference dimensions from Samsung S24
export const REFERENCE_WIDTH = 360;
export const REFERENCE_HEIGHT = 736;

export interface Insets {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface ScaleMetrics {
  width: number;
  height: number;
  isLandscape: boolean;
  isPhoneLandscape: boolean;
  insets: Insets;
  scaleSize: (size: number, factor?: number) => number;
  hScaleSize: (size: number) => number;
}

export const scaleSize = (
  size: number,
  width: number,
  height: number,
  factor = 0.5,
): number => {
  const isLandscape = width > height;
  const refWidth = isLandscape ? REFERENCE_HEIGHT : REFERENCE_WIDTH;
  const refHeight = isLandscape ? REFERENCE_WIDTH : REFERENCE_HEIGHT;

  const wScale = width / refWidth;
  const hScale = height / refHeight;
  const s = Math.min(wScale, hScale);

  const scaledSize = size + (s * size - size) * factor;
  return Math.round(PixelRatio.roundToNearestPixel(scaledSize));
};

export const getScaleMetrics = (
  width: number,
  height: number,
  insets: Insets,
): ScaleMetrics => {
  const isLandscape = width > height;
  const isPhoneLandscape = isLandscape && height < BREAKPOINTS.TABLET;

  // Swap reference dimensions based on orientation to maintain the 'optimized' look
  const refWidth = isLandscape ? REFERENCE_HEIGHT : REFERENCE_WIDTH;

  const scaleSizeFn = (size: number, factor = 0.5) =>
    scaleSize(size, width, height, factor);

  const hScaleSize = (size: number) =>
    Math.round(PixelRatio.roundToNearestPixel((width / refWidth) * size));

  return {
    width,
    height,
    isLandscape,
    isPhoneLandscape,
    insets,
    scaleSize: scaleSizeFn,
    hScaleSize,
  };
};

const DEFAULT_INSETS: Insets = { top: 0, bottom: 0, left: 0, right: 0 };

const ScaleMetricsContext = createContext<ScaleMetrics | null>(null);

export const ScaleMetricsProvider = ({
  children,
}: {
  children: React.ReactNode;
}) => {
  const { width, height } = useWindowDimensions();
  const { top, bottom, left, right } = useSafeAreaInsets();

  const metrics = useMemo(
    () => getScaleMetrics(width, height, { top, bottom, left, right }),
    [width, height, top, bottom, left, right],
  );

  return createElement(
    ScaleMetricsContext.Provider,
    { value: metrics },
    children,
  );
};

export const useScaleMetrics = (overrideInsets?: Insets): ScaleMetrics => {
  const contextMetrics = useContext(ScaleMetricsContext);
  const hasOverride = overrideInsets !== undefined;
  const overrideTop = overrideInsets?.top;
  const overrideBottom = overrideInsets?.bottom;
  const overrideLeft = overrideInsets?.left;
  const overrideRight = overrideInsets?.right;

  return useMemo(() => {
    const base =
      contextMetrics ??
      (() => {
        const { width, height } = Dimensions.get("window");
        return getScaleMetrics(width, height, DEFAULT_INSETS);
      })();

    if (!hasOverride) {
      return base;
    }

    return getScaleMetrics(base.width, base.height, {
      top: overrideTop ?? 0,
      bottom: overrideBottom ?? 0,
      left: overrideLeft ?? 0,
      right: overrideRight ?? 0,
    });
  }, [
    contextMetrics,
    hasOverride,
    overrideTop,
    overrideBottom,
    overrideLeft,
    overrideRight,
  ]);
};

export const WithScaleMetrics = ({
  children,
}: {
  children: (metrics: ScaleMetrics) => React.ReactElement | null;
}) => children(useScaleMetrics());
