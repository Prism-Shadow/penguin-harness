import { makeTempRoot as createTempRoot } from "@prismshadow/penguin-testing/edges";

/**
 * A fresh directory under the OS temp directory, for one test's data root. Nothing removes it
 * here -- what a test wants gone, it removes itself.
 */
export async function makeTempRoot(): Promise<string> {
  return createTempRoot("penguin-machine-test-");
}

export { waitFor } from "@prismshadow/penguin-testing/edges";
