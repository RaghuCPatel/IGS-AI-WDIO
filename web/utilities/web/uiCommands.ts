// Re-export shim: UICommands, the page-object action layer (master prompt §8), lives in the shared
// @igs/mobile-wdio package (0.11.0 adds the web page commands). Page objects import it from here;
// tests never do. Self-healing heals native screens only, so it is not configured here.
export {
  UICommands,
  captureGenericScreenshot,
  type SetValueOptions,
  type UIElement,
  type WindowMatch,
} from "@igs/mobile-wdio";
