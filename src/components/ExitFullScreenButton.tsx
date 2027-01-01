import React, { useMemo } from "react";
import { TouchableOpacity } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { COLORS } from "../constants/colors";
import { OverlaysStyles, getOverlaysStyles } from "./Overlays.styles";
import { triggerZenModeHaptic } from "../utils/haptics";
import { ScaleMetrics, WithScaleMetrics } from "../utils/scaling";

export interface ExitFullScreenButtonProps {
  onPress: () => void;
  styles?: OverlaysStyles;
}

const ExitFullScreenButtonInner: React.FC<
  ExitFullScreenButtonProps & { metrics?: ScaleMetrics }
> = ({ onPress, styles: passedStyles, metrics }) => {
  const ownStyles = useMemo(
    () => (passedStyles ? null : getOverlaysStyles(metrics!)),
    [passedStyles, metrics],
  );
  const styles = passedStyles ?? ownStyles!;

  return (
    <TouchableOpacity
      style={styles.exitFullScreenButton}
      onPress={() => {
        triggerZenModeHaptic();
        onPress();
      }}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel="Exit Zen mode"
    >
      <Ionicons
        allowFontScaling={false}
        name="contract-outline"
        size={22}
        color={COLORS.primary}
      />
    </TouchableOpacity>
  );
};

export const ExitFullScreenButton: React.FC<ExitFullScreenButtonProps> =
  React.memo((props) => {
    if (props.styles) {
      return <ExitFullScreenButtonInner {...props} />;
    }
    return (
      <WithScaleMetrics>
        {(metrics) => (
          <ExitFullScreenButtonInner {...props} metrics={metrics} />
        )}
      </WithScaleMetrics>
    );
  });

ExitFullScreenButton.displayName = "ExitFullScreenButton";
