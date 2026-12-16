// Global mock for @expo/vector-icons to prevent asset loading in Jest
jest.mock("@expo/vector-icons", () => {
  const React = require("react");
  const { View } = require("react-native");

  const createMockIcon = (name) => {
    const MockIcon = (props) => React.createElement(View, props);
    MockIcon.displayName = `MockIcon(${name})`;
    MockIcon.glyphMap = {};
    return MockIcon;
  };

  return {
    Ionicons: createMockIcon("Ionicons"),
    MaterialIcons: createMockIcon("MaterialIcons"),
    FontAwesome: createMockIcon("FontAwesome"),
    Feather: createMockIcon("Feather"),
    AntDesign: createMockIcon("AntDesign"),
    Entypo: createMockIcon("Entypo"),
    MaterialCommunityIcons: createMockIcon("MaterialCommunityIcons"),
  };
});

jest.mock("@expo/vector-icons/Ionicons", () => {
  const React = require("react");
  const { View } = require("react-native");
  const MockIcon = (props) => React.createElement(View, props);
  MockIcon.displayName = "MockIcon(Ionicons)";
  MockIcon.glyphMap = {};
  return {
    __esModule: true,
    default: MockIcon,
  };
});

// Global mock for expo-task-manager
jest.mock("expo-task-manager", () => {
  const definedTasks = new Map();
  return {
    defineTask: jest.fn((taskName, executor) => {
      definedTasks.set(taskName, executor);
    }),
    isTaskDefined: jest.fn((taskName) => definedTasks.has(taskName)),
    isTaskRegisteredAsync: jest.fn().mockResolvedValue(false),
    getTaskOptionsAsync: jest.fn().mockResolvedValue(null),
    getRegisteredTasksAsync: jest.fn().mockResolvedValue([]),
    unregisterTaskAsync: jest.fn().mockResolvedValue(undefined),
    unregisterAllTasksAsync: jest.fn().mockResolvedValue(undefined),
    isAvailableAsync: jest.fn().mockResolvedValue(true),
    _definedTasks: definedTasks,
  };
});

// Global mock for expo-background-task
jest.mock("expo-background-task", () => ({
  getStatusAsync: jest.fn().mockResolvedValue(2), // BackgroundTaskStatus.Available
  registerTaskAsync: jest.fn().mockResolvedValue(undefined),
  unregisterTaskAsync: jest.fn().mockResolvedValue(undefined),
  triggerTaskWorkerForTestingAsync: jest.fn().mockResolvedValue(true),
  addExpirationListener: jest.fn().mockReturnValue({ remove: jest.fn() }),
  BackgroundTaskStatus: {
    Restricted: 1,
    Available: 2,
  },
  BackgroundTaskResult: {
    Success: 1,
    Failed: 2,
  },
}));

// Global mock for @react-native-async-storage/async-storage
jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);

// Global mock for react-native-safe-area-context
jest.mock("react-native-safe-area-context", () => {
  const inset = { top: 0, right: 0, bottom: 0, left: 0 };
  return {
    SafeAreaProvider: ({ children }) => children,
    useSafeAreaInsets: () => inset,
  };
});

// Default mock for expo-file-system/legacy with cacheDirectory populated
jest.mock("expo-file-system/legacy", () => ({
  cacheDirectory: "file:///mock-cache/",
  documentDirectory: "file:///mock-docs/",
  makeDirectoryAsync: jest.fn().mockResolvedValue(undefined),
  writeAsStringAsync: jest.fn().mockResolvedValue(undefined),
  readAsStringAsync: jest.fn().mockResolvedValue(""),
  deleteAsync: jest.fn().mockResolvedValue(undefined),
  getInfoAsync: jest
    .fn()
    .mockResolvedValue({ exists: false, isDirectory: false }),
  readDirectoryAsync: jest.fn().mockResolvedValue([]),
  EncodingType: {
    Base64: "base64",
    UTF8: "utf8",
  },
}));
