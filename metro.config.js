const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);
const baseGetTransformOptions = config.transformer?.getTransformOptions;

config.transformer = {
  ...config.transformer,
  getTransformOptions: async (entryPoints, options, getDependenciesOf) => {
    const baseOptions = baseGetTransformOptions
      ? await baseGetTransformOptions(entryPoints, options, getDependenciesOf)
      : {};

    return {
      ...baseOptions,
      transform: {
        experimentalImportSupport: true,
        ...baseOptions.transform,
        inlineRequires: true,
      },
    };
  },
};

module.exports = config;
