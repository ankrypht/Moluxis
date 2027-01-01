import { registerRootComponent } from "expo";

// Register headless background tasks (Jetpack WorkManager on Android)
import "./src/services/updates/backgroundUpdateTask";
import { ensureNotificationHandler } from "./src/services/notifications/notificationHandler";
import App from "./App";

// Guarantee foreground notification handler runs synchronously on cold start
// even when Metro inlineRequires defers notificationService.ts evaluation
ensureNotificationHandler();

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);
