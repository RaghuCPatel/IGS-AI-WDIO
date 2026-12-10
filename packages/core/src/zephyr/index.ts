/**
 * Zephyr Scale: the REST client (run reporting + test-case upsert) and the run-reporting helper.
 *
 * @module @igs/mobile-core/zephyr
 */
export {
  ZEPHYR_BASE_URL,
  ZephyrClient,
  type FetchLike,
  type TestCaseFields,
  type TestStep,
  type UpsertTestCaseInput,
  type UpsertTestCaseResult,
  type ZephyrClientOptions,
  type ZephyrTestCase,
} from "./client";
export { ZephyrHelper, type TestResult, type ZephyrHelperOptions } from "./helper";
