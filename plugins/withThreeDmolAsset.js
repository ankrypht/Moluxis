const fs = require("fs");
const path = require("path");
const { withDangerousMod } = require("expo/config-plugins");

const ASSET_SOURCE_RELATIVE_PATH = path.join("assets", "3dmol", "3Dmol-min.js");
const ANDROID_ASSET_FILENAME = "3Dmol-min.js";

/**
 * Expo CNG config plugin that copies the bundled 3Dmol-min.js asset into
 * android/app/src/main/assets/ so the WebView can load it directly via
 * file:///android_asset/3Dmol-min.js without keeping 551 KB in the JS bundle.
 */
function withThreeDmolAsset(config) {
  return withDangerousMod(config, [
    "android",
    async (modConfig) => {
      const projectRoot = modConfig.modRequest.projectRoot;
      const platformProjectRoot = modConfig.modRequest.platformProjectRoot;
      const sourcePath = path.join(projectRoot, ASSET_SOURCE_RELATIVE_PATH);

      if (!fs.existsSync(sourcePath)) {
        throw new Error(
          `withThreeDmolAsset: Missing source asset at ${sourcePath}`,
        );
      }

      const targetDir = path.join(
        platformProjectRoot,
        "app",
        "src",
        "main",
        "assets",
      );
      fs.mkdirSync(targetDir, { recursive: true });

      const targetPath = path.join(targetDir, ANDROID_ASSET_FILENAME);
      fs.copyFileSync(sourcePath, targetPath);

      return modConfig;
    },
  ]);
}

module.exports = withThreeDmolAsset;
