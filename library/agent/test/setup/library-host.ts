/**
 * Provides one empty plugin-library host package per Vitest worker (matching
 * `packages/core/test/setup/library-host.ts`) so concurrent test worlds never mutate or
 * clear each other's process-wide `useLibraryHost` binding.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll } from "vitest";
import { useLibraryHost } from "@prismshadow/penguin-core";
import { setupLibraryHost } from "@prismshadow/penguin-testing/edges";

const host = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-library-test-host-"));
fs.writeFileSync(
  path.join(host, "package.json"),
  JSON.stringify({ name: "library-test-empty-host", private: true, dependencies: {} }),
);
setupLibraryHost(host, import.meta.url);

afterAll(() => {
  useLibraryHost(null);
  fs.rmSync(host, { recursive: true, force: true });
});
