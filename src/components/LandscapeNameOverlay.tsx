import React, { useMemo } from "react";
import { View, Text } from "react-native";
import { OverlaysStyles, getOverlaysStyles } from "./Overlays.styles";
import { ScaleMetrics, WithScaleMetrics } from "../utils/scaling";

export interface LandscapeNameOverlayProps {
  name: string;
  styles?: OverlaysStyles;
}

const LandscapeNameOverlayInner: React.FC<
  LandscapeNameOverlayProps & { metrics?: ScaleMetrics }
> = ({ name, styles: passedStyles, metrics }) => {
  const ownStyles = useMemo(
    () => (passedStyles ? null : getOverlaysStyles(metrics!)),
    [passedStyles, metrics],
  );
  const styles = passedStyles ?? ownStyles!;

  return (
    <View style={styles.landscapeNameOverlay} pointerEvents="none">
      <Text allowFontScaling={false} style={styles.landscapeNameText}>
        {name.toUpperCase()}
      </Text>
    </View>
  );
};

export const LandscapeNameOverlay: React.FC<LandscapeNameOverlayProps> =
  React.memo((props) => {
    if (props.styles) {
      return <LandscapeNameOverlayInner {...props} />;
    }
    return (
      <WithScaleMetrics>
        {(metrics) => (
          <LandscapeNameOverlayInner {...props} metrics={metrics} />
        )}
      </WithScaleMetrics>
    );
  });

LandscapeNameOverlay.displayName = "LandscapeNameOverlay";
