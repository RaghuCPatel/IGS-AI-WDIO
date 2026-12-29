/**
 * WebdriverIO helpers shared by the mobile app repos (Appium) and the web app repos (a desktop
 * browser). App identity (bundle IDs, app paths, base URLs, credentials) stays in each repo and
 * is passed in.
 */
export * from "./assertions";
export {
  UICommands,
  captureGenericScreenshot,
  type LoaderWaitOptions,
  type MobileScrollOptions,
  type SetValueOptions,
  type SwipeDirection,
  type SwipeOptions,
  type UIElement,
  type WaitForTextOptions,
  type WebViewMatch,
  type WindowMatch,
} from "./uiCommands";
export { getPlatform, isWebSession, type Platform } from "./platform";
export {
  getElementRecovery,
  isMissingElementError,
  setElementRecovery,
  type ElementRecovery,
} from "./elementRecovery";
export { APP_STATE, resetApp, type ResetAppOptions } from "./appReset";
export {
  configureScreenshots,
  SCREENSHOTS_ENV,
  ScreenshotManager,
  screenshotsEnabled,
  type ScreenshotSettings,
} from "./screenshots";
export { ZephyrReporter, type ZephyrReporterOptions } from "./zephyrReporter";
export { RetrySafeSoftAssertionService, softAssertionTestId } from "./softAssertions";
export {
  createWdioConfig,
  PLAN_ENV,
  type WdioConfigOptions,
  type WdioRunContext,
} from "./config/createWdioConfig";
export {
  browserCapabilities,
  createWebWdioConfig,
  parseBrowsers,
  parseHeadless,
  type WebBrowserName,
  type WebWdioConfigOptions,
} from "./config/createWebWdioConfig";
export {
  detectAndroidDevices,
  detectIosDevices,
  resolvePlatform,
  type CommandRunner,
  type DetectedDevice,
  type PlatformSelection,
} from "./config/devices";
export {
  dealRoundRobin,
  extractTests,
  type SpecTest,
  extractTestIds,
  findSpecFiles,
  splitEvenly,
  userGrep,
} from "./config/testSplit";
export { createConsoleCapture, type ConsoleCapture } from "./config/consoleCapture";
export { registerWdioLogContext, setWdioLogTest, wdioLogContext, wdioTestIdOf } from "./logContext";
