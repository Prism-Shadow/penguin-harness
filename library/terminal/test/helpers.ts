/**
 * Test helpers: a temp directory root, delegating to `@prismshadow/penguin-testing`.
 */
import { makeTempRoot as makeTestingTempRoot } from "@prismshadow/penguin-testing/edges";

export async function makeTempRoot(prefix = "penguin-terminal-test-"): Promise<string> {
  return makeTestingTempRoot(prefix);
}
