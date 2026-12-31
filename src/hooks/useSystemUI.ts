import { useState, useEffect } from "react";
import { Keyboard, Platform, AppState } from "react-native";
import { NavigationBar } from "expo-navigation-bar";

export function useSystemUI() {
  const [isKeyboardVisible, setIsKeyboardVisible] = useState(false);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [keyboardTopY, setKeyboardTopY] = useState<number | null>(null);

  useEffect(() => {
    const showSub = Keyboard.addListener("keyboardDidShow", (event) => {
      const nextHeight = event?.endCoordinates?.height;
      const nextScreenY = event?.endCoordinates?.screenY;
      setIsKeyboardVisible(true);
      setKeyboardHeight(
        typeof nextHeight === "number" && nextHeight > 0 ? nextHeight : 0,
      );
      setKeyboardTopY(
        typeof nextScreenY === "number" && nextScreenY > 0 ? nextScreenY : null,
      );
    });
    const hideSub = Keyboard.addListener("keyboardDidHide", () => {
      setIsKeyboardVisible(false);
      setKeyboardHeight(0);
      setKeyboardTopY(null);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  useEffect(() => {
    // Hide navigation bar on Android only and force native re-application on resume.
    // NavigationBar.android.js caches `currentValues.hidden`, so calling setHidden(true)
    // alone on resume is a no-op after returning from Share/Store/system intents.
    if (Platform.OS === "android") {
      let didResetHidden = false;
      NavigationBar.setHidden(true);
      const subscription = AppState.addEventListener("change", (state) => {
        if (state === "background" || state === "inactive") {
          NavigationBar.setHidden(false);
          didResetHidden = true;
        } else if (state === "active") {
          if (!didResetHidden) {
            NavigationBar.setHidden(false);
          }
          didResetHidden = false;
          NavigationBar.setHidden(true);
        }
      });
      return () => subscription.remove();
    }
  }, []);

  return { isKeyboardVisible, keyboardHeight, keyboardTopY };
}
