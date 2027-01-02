/**
 * Keeps `packages/web` as a single Vitest project while grouping `node` and `jsdom` suites into
 * contiguous runs so workers under `isolate: false` avoid thrashing environment teardowns and
 * module caches between `node` and `jsdom` files. Files that call `vi.resetModules()` run last
 * within each environment group so they never split the shared module graph seen by earlier tests.
 */
import fs from "node:fs";
import { BaseSequencer } from "vitest/node";
import type { TestSpecification } from "vitest/node";

const JSDOM_DIRECTIVE = /@vitest-environment\s+jsdom\b/;
const RESET_MODULES_CALL = /\bvi\.resetModules\s*\(/;
const HEADER_BYTES = 512;

function classify(filePath: string): { jsdom: boolean; resetsModules: boolean } {
  try {
    const buf = fs.readFileSync(filePath);
    const header = buf.subarray(0, HEADER_BYTES).toString("utf8");
    const full = buf.toString("utf8");
    return {
      jsdom: JSDOM_DIRECTIVE.test(header),
      resetsModules: RESET_MODULES_CALL.test(full),
    };
  } catch {
    return { jsdom: false, resetsModules: false };
  }
}

export class EnvGroupedSequencer extends BaseSequencer {
  override async sort(files: TestSpecification[]): Promise<TestSpecification[]> {
    const sorted = await super.sort(files);
    const nodeFiles: TestSpecification[] = [];
    const jsdomFiles: TestSpecification[] = [];
    const nodeResets: TestSpecification[] = [];
    const jsdomResets: TestSpecification[] = [];
    for (const spec of sorted) {
      const { jsdom, resetsModules } = classify(spec.moduleId);
      if (jsdom) (resetsModules ? jsdomResets : jsdomFiles).push(spec);
      else (resetsModules ? nodeResets : nodeFiles).push(spec);
    }
    return [...nodeFiles, ...jsdomFiles, ...nodeResets, ...jsdomResets];
  }
}
