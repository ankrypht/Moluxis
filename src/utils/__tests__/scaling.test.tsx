import React from "react";
import { Dimensions } from "react-native";
import { render } from "@testing-library/react-native";
import {
  ScaleMetricsProvider,
  ScaleMetrics,
  useScaleMetrics,
} from "../scaling";

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 44, bottom: 34, left: 0, right: 0 }),
}));

describe("ScaleMetricsProvider and useScaleMetrics", () => {
  it("provides one shared memoized metrics object across consumers", () => {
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
      left: 0,
      right: 0,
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
