import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type ScrollViewInstance,
  NativeSyntheticEvent,
  NativeScrollEvent,
} from "react-native";

export interface UseRestoreScrollOffsetOptions {
  axis: "x" | "y";
  initialOffset?: number;
  getSavedOffset: () => number;
  setSavedOffset: (offset: number) => void;
  onScrollOffsetChange?: (offset: number) => void;
}

/**
 * Tracks a ScrollView's offset on the chosen axis and restores the initial
 * offset once content reaches the target size (canceling any pending RAF on unmount).
 */
export function useRestoreScrollOffset({
  axis,
  initialOffset: propsInitialOffset,
  getSavedOffset,
  setSavedOffset,
  onScrollOffsetChange,
}: UseRestoreScrollOffsetOptions) {
  const scrollViewRef = useRef<ScrollViewInstance>(null);
  const hasRestoredScrollRef = useRef(false);
  const restoreScrollRafRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (restoreScrollRafRef.current !== null) {
        cancelAnimationFrame(restoreScrollRafRef.current);
        restoreScrollRafRef.current = null;
      }
    };
  }, []);

  const [initialScrollOffset] = useState(
    () => propsInitialOffset ?? getSavedOffset(),
  );

  const contentOffset = useMemo(
    () =>
      initialScrollOffset > 0
        ? axis === "x"
          ? { x: initialScrollOffset, y: 0 }
          : { x: 0, y: initialScrollOffset }
        : undefined,
    [axis, initialScrollOffset],
  );

  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const rawOffset =
        axis === "x"
          ? event.nativeEvent.contentOffset.x
          : event.nativeEvent.contentOffset.y;
      const offset = Math.max(0, rawOffset);
      setSavedOffset(offset);
      onScrollOffsetChange?.(offset);
    },
    [axis, setSavedOffset, onScrollOffsetChange],
  );

  const handleContentSizeChange = useCallback(
    (contentWidth: number, contentHeight: number) => {
      const contentSize = axis === "x" ? contentWidth : contentHeight;
      if (
        initialScrollOffset > 0 &&
        !hasRestoredScrollRef.current &&
        contentSize > 0
      ) {
        if (contentSize >= initialScrollOffset) {
          hasRestoredScrollRef.current = true;
        }
        if (restoreScrollRafRef.current !== null) {
          cancelAnimationFrame(restoreScrollRafRef.current);
        }
        restoreScrollRafRef.current = requestAnimationFrame(() => {
          restoreScrollRafRef.current = null;
          scrollViewRef.current?.scrollTo(
            axis === "x"
              ? { x: initialScrollOffset, animated: false }
              : { y: initialScrollOffset, animated: false },
          );
        });
      }
    },
    [axis, initialScrollOffset],
  );

  return {
    scrollViewRef,
    initialScrollOffset,
    contentOffset,
    handleScroll,
    handleContentSizeChange,
  };
}
