/**
 * Local test helpers for `library/platform`: `makeTempRoot`, `removeTempRoot`, and `waitFor`
 * delegate to `@prismshadow/penguin-testing`, and `writeTraceFile` re-exports from `library/trace`.
 */
import { makeTempRoot as createTempRoot } from "@prismshadow/penguin-testing/edges";

export { removeTempRoot, waitFor } from "@prismshadow/penguin-testing/edges";
export { writeTraceFile } from "../../trace/test/helpers.js";

/** A fresh empty directory under the OS temp root, for a test's own root. */
export async function makeTempRoot(): Promise<string> {
  return createTempRoot("penguin-platform-test-");
}
