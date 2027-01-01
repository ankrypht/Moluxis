import { renderHook } from "@testing-library/react-native";
import { useAppLayoutStyles } from "../useAppLayoutStyles";

describe("useAppLayoutStyles", () => {
  const baseOptions = {
    isLandscape: false,
    isMeasuring: false,
    showInfo: false,
    showShareModal: false,
    showDisplayOptions: false,
    measurePanelSize: { width: 0, height: 0, isLandscape: false },
  };

  it("returns default portrait layout styles", () => {
    const { result } = renderHook(() => useAppLayoutStyles(baseOptions));

    expect(result.current.dynamicViewerContainerStyle).toEqual({
      right: 0,
      bottom: 0,
    });
    expect(result.current.dynamicHeaderContainerStyle).toEqual({ right: 0 });
    expect(result.current.dynamicDockContainerStyle).toEqual({
      right: 0,
      marginRight: 0,
      zIndex: 50,
    });
  });

  it("shifts viewer, header, and dock in landscape when info panel is open", () => {
    const { result } = renderHook(() =>
      useAppLayoutStyles({
        ...baseOptions,
        isLandscape: true,
        showInfo: true,
        showDisplayOptions: true,
      }),
    );

    expect(result.current.dynamicViewerContainerStyle).toEqual({
      right: "45%",
      bottom: 0,
    });
    expect(result.current.dynamicHeaderContainerStyle).toEqual({
      right: "45%",
    });
    expect(result.current.dynamicDockContainerStyle).toEqual({
      right: "45%",
      marginRight: 8,
      zIndex: 150,
    });
  });

  it("shifts dock in landscape when share modal is open without info panel", () => {
    const { result } = renderHook(() =>
      useAppLayoutStyles({
        ...baseOptions,
        isLandscape: true,
        showShareModal: true,
      }),
    );

    expect(result.current.dynamicViewerContainerStyle).toEqual({
      right: 0,
      bottom: 0,
    });
    expect(result.current.dynamicDockContainerStyle).toEqual({
      right: "52%",
      marginRight: 8,
      zIndex: 50,
    });
  });

  it("reserves measured panel height in portrait and falls back to 210 on mismatch", () => {
    const { result, rerender } = renderHook(
      (props: typeof baseOptions) => useAppLayoutStyles(props),
      {
        initialProps: {
          ...baseOptions,
          isMeasuring: true,
          measurePanelSize: { width: 390, height: 260, isLandscape: false },
        },
      },
    );

    expect(result.current.dynamicViewerContainerStyle).toEqual({
      bottom: 260,
      right: 0,
    });

    // Orientation changed but cached measurement size still belongs to landscape
    rerender({
      ...baseOptions,
      isMeasuring: true,
      isLandscape: false,
      measurePanelSize: { width: 380, height: 390, isLandscape: true },
    });

    expect(result.current.dynamicViewerContainerStyle).toEqual({
      bottom: 210,
      right: 0,
    });
  });

  it("reserves measured panel width in landscape and falls back to 360 on mismatch", () => {
    const { result, rerender } = renderHook(
      (props: typeof baseOptions) => useAppLayoutStyles(props),
      {
        initialProps: {
          ...baseOptions,
          isLandscape: true,
          isMeasuring: true,
          measurePanelSize: { width: 410, height: 390, isLandscape: true },
        },
      },
    );

    expect(result.current.dynamicViewerContainerStyle).toEqual({
      right: 410,
      bottom: 0,
    });

    // Stale portrait measurement while in landscape
    rerender({
      ...baseOptions,
      isLandscape: true,
      isMeasuring: true,
      measurePanelSize: { width: 390, height: 240, isLandscape: false },
    });

    expect(result.current.dynamicViewerContainerStyle).toEqual({
      right: 360,
      bottom: 0,
    });
  });
});
