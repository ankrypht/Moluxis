const { defineConfig } = require("eslint/config");
const expoConfig = require("eslint-config-expo/flat");
const eslintPluginPrettierRecommended = require("eslint-plugin-prettier/recommended");

module.exports = defineConfig([
  expoConfig,
  eslintPluginPrettierRecommended,
  {
    files: [
      "**/__tests__/**/*.{js,ts,tsx}",
      "jest.setup.js",
      "metro.config.js",
    ],
    languageOptions: {
      globals: {
        ...require("globals").jest,
        ...require("globals").node,
      },
    },
  },
  {
    rules: {
      "prettier/prettier": [
        "error",
        {
          endOfLine: "auto",
        },
      ],
    },
  },
  {
    ignores: [
      "dist/*",
      "assets/3dmol/3Dmol-min.js",
      "src/constants/threeDmolScript.ts",
      ".agents/*",
    ],
  },
]);
