/**
 * expect-webdriverio's `SoftAssertionService`, safe under test retries (IGS review AR-165,
 * AR165-033).
 *
 * The service keeps a test's soft failures under its file, suite and title, which every attempt of
 * a mocha retry shares. An attempt that fails hard (an error before the end-of-test check) leaves
 * its soft failures behind, so the next attempt would fail on them even when it passed. This one
 * clears them when each attempt starts; otherwise it is the same service. `createWdioConfig`
 * registers it; a config of its own (e.g. a device farm's) registers it in place of
 * `SoftAssertionService`.
 */
import { SoftAssertService, SoftAssertionService } from "expect-webdriverio";

type ServiceTest = Parameters<SoftAssertionService["beforeTest"]>[0];

/** The key a test's soft failures are kept under (as expect-webdriverio 6's service builds it). */
export function softAssertionTestId(test: {
  file?: string;
  parent?: string;
  title?: string;
}): string {
  return `${test.file || ""}:${test.parent || ""}:${test.title || ""}`;
}

/** `SoftAssertionService` whose every test attempt starts with no soft failures. */
export class RetrySafeSoftAssertionService extends SoftAssertionService {
  beforeTest(test: ServiceTest): void {
    SoftAssertService.getInstance().clearFailures(
      softAssertionTestId(test as { file?: string; parent?: string; title?: string }),
    );
    super.beforeTest(test);
  }
}
