import React from "react";
import { Dimensions } from "react-native";
import { render } from "@testing-library/react-native";
import {
  ScaleMetricsProvider,
  ScaleMetrics,
  getScaleMetrics,
  scaleSize,
  useScaleMetrics,
  WithScaleMetrics,
} from "../scaling";

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 44, bottom: 34, left: 16, right: 12 }),
}));

describe("ScaleMetricsProvider and useScaleMetrics", () => {
  it("provides one shared memoized metrics object across consumers with non-zero safe-area insets", () => {
    const captured: ScaleMetrics[] = [];

    const Consumer = () => {
      captured.push(useScaleMetrics());
      return null;
    };

    const { rerender } = render(
      <ScaleMetricsProvider>
        <Consumer />
        <Consumer />
      </ScaleMetricsProvider>,
    );

    expect(captured).toHaveLength(2);
    expect(captured[0]).toBe(captured[1]);
    expect(captured[0].insets).toEqual({
      top: 44,
      bottom: 34,
      left: 16,
      right: 12,
    });

    // Re-rendering with unchanged dimensions/insets keeps reference identity
    const first = captured[0];
    captured.length = 0;
    rerender(
      <ScaleMetricsProvider>
        <Consumer />
        <Consumer />
      </ScaleMetricsProvider>,
    );
    expect(captured[0]).toBe(first);
    expect(captured[1]).toBe(first);
  });

  it("supports overrideInsets without mutating shared provider metrics", () => {
    let providerMetrics: ScaleMetrics | null = null;
    let overrideMetrics: ScaleMetrics | null = null;

    const Consumer = () => {
      providerMetrics = useScaleMetrics();
      overrideMetrics = useScaleMetrics({
        top: 59,
        bottom: 21,
        left: 47,
        right: 47,
      });
      return null;
    };

    render(
      <ScaleMetricsProvider>
        <Consumer />
      </ScaleMetricsProvider>,
    );

    expect(providerMetrics!.insets).toEqual({
      top: 44,
      bottom: 34,
      left: 16,
      right: 12,
    });
    expect(overrideMetrics!.insets).toEqual({
      top: 59,
      bottom: 21,
      left: 47,
      right: 47,
    });
    expect(overrideMetrics!.width).toBe(providerMetrics!.width);
    expect(overrideMetrics!.height).toBe(providerMetrics!.height);
  });

  it("exposes metrics via WithScaleMetrics render prop", () => {
    let received: ScaleMetrics | null = null;

    render(
      <ScaleMetricsProvider>
        <WithScaleMetrics>
          {(metrics) => {
            received = metrics;
            return null;
          }}
        </WithScaleMetrics>
      </ScaleMetricsProvider>,
    );

    expect(received).not.toBeNull();
    expect(received!.insets).toEqual({
      top: 44,
      bottom: 34,
      left: 16,
      right: 12,
    });
  });

  it("falls back to Dimensions.get('window') outside a provider", () => {
    const windowDims = Dimensions.get("window");
    let metrics: ScaleMetrics | null = null;

    const Standalone = () => {
      metrics = useScaleMetrics();
      return null;
    };

    render(<Standalone />);
    expect(metrics).not.toBeNull();
    expect(metrics!.width).toBe(windowDims.width);
    expect(metrics!.height).toBe(windowDims.height);
    expect(metrics!.insets).toEqual({ top: 0, bottom: 0, left: 0, right: 0 });
  });
});

describe("getScaleMetrics and scaleSize", () => {
  it("computes portrait and landscape flags and preserves non-zero insets", () => {
    const portrait = getScaleMetrics(390, 844, {
      top: 47,
      bottom: 34,
      left: 0,
      right: 0,
    });
    expect(portrait.isLandscape).toBe(false);
    expect(portrait.isPhoneLandscape).toBe(false);
    expect(portrait.insets).toEqual({
      top: 47,
      bottom: 34,
      left: 0,
      right: 0,
    });
    expect(portrait.scaleSize(16)).toBeGreaterThanOrEqual(16);
    expect(portrait.hScaleSize(100)).toBeGreaterThan(100);

    const landscape = getScaleMetrics(844, 390, {
      top: 0,
      bottom: 21,
      left: 47,
      right: 47,
    });
    expect(landscape.isLandscape).toBe(true);
    expect(landscape.isPhoneLandscape).toBe(true);
    expect(landscape.insets).toEqual({
      top: 0,
      bottom: 21,
      left: 47,
      right: 47,
    });
    expect(landscape.scaleSize(16)).toBe(scaleSize(16, 844, 390));

    const tabletLandscape = getScaleMetrics(1024, 768, {
      top: 24,
      bottom: 20,
      left: 0,
      right: 0,
    });
    expect(tabletLandscape.isLandscape).toBe(true);
    expect(tabletLandscape.isPhoneLandscape).toBe(false);
  });
});
