import { StyleSheet } from "react-native";
import { COLORS, addOpacity } from "../constants/colors";
import {
  BREAKPOINTS,
  getResponsiveContainerMaxWidth,
  createFloatingIslandStyle,
} from "../constants/theme";
import {
  ScaleMetrics,
  Insets,
  REFERENCE_WIDTH,
  REFERENCE_HEIGHT,
} from "../utils/scaling";

export interface SuggestionsMaxHeightOptions {
  height: number;
  isLandscape: boolean;
  insets: Insets;
  scaleSize: (size: number, factor?: number) => number;
  keyboardHeight?: number;
  keyboardTopY?: number | null;
  headerBottom?: number;
}

export function computeSuggestionsMaxHeight({
  height,
  isLandscape,
  insets,
  scaleSize,
  keyboardHeight = 0,
  keyboardTopY = null,
  headerBottom = 0,
}: SuggestionsMaxHeightOptions): number {
  const defaultMaxHeight = isLandscape ? scaleSize(130) : scaleSize(180);
  const visibleBottom =
    keyboardTopY != null && keyboardTopY > 0
      ? Math.min(height, keyboardTopY)
      : keyboardHeight > 0
        ? height - keyboardHeight
        : height - insets.bottom;
  const headerReserve =
    headerBottom > 0
      ? headerBottom
      : isLandscape
        ? Math.max(insets.top, scaleSize(8)) + scaleSize(56)
        : insets.top + scaleSize(132);
  const availableHeight = visibleBottom - headerReserve - scaleSize(16);
  return Math.max(scaleSize(44), Math.min(defaultMaxHeight, availableHeight));
}

export interface FloatingHeaderStyleOptions {
  keyboardHeight?: number;
  keyboardTopY?: number | null;
  headerBottom?: number;
}

export const getFloatingHeaderStyles = (
  { isLandscape, insets, scaleSize, hScaleSize, width, height }: ScaleMetrics,
  options: FloatingHeaderStyleOptions = {},
) => {
  const safeWidth = width ?? (isLandscape ? REFERENCE_HEIGHT : REFERENCE_WIDTH);
  const safeHeight =
    height ?? (isLandscape ? REFERENCE_WIDTH : REFERENCE_HEIGHT);
  const isTablet = Math.min(safeWidth, safeHeight) >= BREAKPOINTS.TABLET;
  const isTabletLandscape = isLandscape && isTablet;
  const headerMaxWidth = getResponsiveContainerMaxWidth(
    safeWidth,
    safeHeight,
    isLandscape,
  );
  const suggestionsMaxHeight = computeSuggestionsMaxHeight({
    height: safeHeight,
    isLandscape,
    insets,
    scaleSize,
    keyboardHeight: options.keyboardHeight,
    keyboardTopY: options.keyboardTopY,
    headerBottom: options.headerBottom,
  });

  return StyleSheet.create({
    floatingHeaderContainer: {
      position: "absolute",
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      zIndex: 100,
    },
    header: {
      paddingLeft: Math.max(insets.left, hScaleSize(16)),
      paddingRight: Math.max(insets.right, hScaleSize(16)),
      paddingTop: isLandscape
        ? Math.max(insets.top, scaleSize(8))
        : insets.top + scaleSize(8),
      paddingBottom: scaleSize(8),
    },
    headerIsland: {
      ...createFloatingIslandStyle({
        scaleSize,
        bgOpacity: 0.85,
        borderRadius: 24,
        padding: 16,
      }),
      zIndex: 100,
      maxWidth: headerMaxWidth,
      alignSelf: "center",
      width: "100%",
    },
    headerIslandLandscape: {
      paddingVertical: isTabletLandscape ? scaleSize(8) : scaleSize(5),
      paddingHorizontal: isTabletLandscape ? scaleSize(10) : scaleSize(5),
      borderRadius: isTabletLandscape ? scaleSize(20) : scaleSize(18),
      maxWidth: headerMaxWidth,
      width: "100%",
      alignSelf: "center",
    },
    titleRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      marginBottom: scaleSize(12),
    },
    title: {
      fontSize: scaleSize(24),
      fontWeight: "900",
      color: COLORS.primary,
      letterSpacing: -0.5,
    },
    headerTopActions: {
      flexDirection: "row",
      alignItems: "center",
      gap: hScaleSize(8),
    },
    headerIconButton: {
      width: scaleSize(48),
      height: scaleSize(48),
      borderRadius: scaleSize(16),
      backgroundColor: addOpacity(COLORS.surfaceElevated, 0.8),
      borderWidth: 1,
      borderColor: addOpacity(COLORS.border, 0.6),
      justifyContent: "center",
      alignItems: "center",
    },
    headerIconButtonActive: {
      backgroundColor: addOpacity(COLORS.warning, 0.15),
      borderColor: addOpacity(COLORS.warning, 0.5),
    },
    headerIconButtonLandscape: {
      width: isTabletLandscape ? scaleSize(44) : scaleSize(38),
      height: isTabletLandscape ? scaleSize(44) : scaleSize(38),
      borderRadius: isTabletLandscape ? scaleSize(14) : scaleSize(13),
    },
    searchRow: {
      flexDirection: "row",
      gap: hScaleSize(12),
      alignItems: "center",
    },
    searchRowLandscape: {
      gap: isTabletLandscape ? scaleSize(10) : hScaleSize(8),
    },
    inputWrapper: {
      flex: 1,
      position: "relative",
      justifyContent: "center",
    },
    input: {
      width: "100%",
      backgroundColor: addOpacity(COLORS.surfaceElevated, 0.8),
      borderRadius: scaleSize(16),
      paddingHorizontal: hScaleSize(10),
      paddingVertical: scaleSize(12),
      fontSize: scaleSize(15),
      borderWidth: 1,
      borderColor: COLORS.border,
      color: COLORS.textPrimary,
    },
    inputWithClear: {
      paddingRight: scaleSize(40),
    },
    inputLandscape: {
      paddingVertical: isTabletLandscape ? scaleSize(10) : scaleSize(8),
      fontSize: isTabletLandscape ? scaleSize(14) : scaleSize(13),
    },
    clearButton: {
      position: "absolute",
      right: scaleSize(10),
      justifyContent: "center",
      alignItems: "center",
      zIndex: 5,
    },
    button: {
      backgroundColor: COLORS.primary,
      borderRadius: scaleSize(16),
      width: scaleSize(48),
      height: scaleSize(48),
      justifyContent: "center",
      alignItems: "center",
      shadowColor: COLORS.primary,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.3,
      shadowRadius: 8,
      elevation: 4,
    },
    buttonDisabled: {
      backgroundColor: COLORS.surfaceElevated,
      shadowOpacity: 0,
      elevation: 0,
    },
    buttonLandscape: {
      width: isTabletLandscape ? scaleSize(44) : scaleSize(38),
      height: isTabletLandscape ? scaleSize(44) : scaleSize(38),
      borderRadius: isTabletLandscape ? scaleSize(14) : scaleSize(13),
    },
    suggestionsContainer: {
      marginTop: scaleSize(6),
      alignSelf: "center",
      width: "100%",
      maxWidth: headerMaxWidth,
      backgroundColor: COLORS.surface,
      borderRadius: scaleSize(16),
      elevation: 10,
      shadowColor: COLORS.shadow,
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.3,
      shadowRadius: 12,
      zIndex: 999,
      borderWidth: 1,
      borderColor: COLORS.surfaceElevated,
      overflow: "hidden",
    },
    suggestionsContainerLandscape: {
      width: "100%",
      maxWidth: headerMaxWidth,
      marginTop: scaleSize(4),
      borderRadius: scaleSize(14),
      alignSelf: "center",
    },
    suggestionsList: {
      maxHeight: suggestionsMaxHeight,
    },
    controlsRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      paddingLeft: Math.max(insets.left, hScaleSize(16)),
      paddingRight: Math.max(insets.right, hScaleSize(16)),
      marginTop: scaleSize(12),
      zIndex: 50,
      maxWidth: headerMaxWidth,
      width: "100%",
      alignSelf: "center",
      backgroundColor: "transparent",
      borderWidth: 0,
      borderRadius: 0,
      elevation: 0,
      shadowOpacity: 0,
    },
  });
};

export type FloatingHeaderStyles = ReturnType<typeof getFloatingHeaderStyles>;
