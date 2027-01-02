/**
 * Runs before every test file: names the server's own package as the plugin library's host, as
 * the platform does at boot (hmr/platform.ts) — so a test that reads the library without booting
 * an App reads the one the server ships, and one that pointed the library elsewhere does not
 * leave the next file reading a fixture (this suite does not isolate modules between files).
 *
 * Delegates to `@prismshadow/penguin-testing`'s `setupLibraryHost`, which updates both the
 * Vite module graph copy of `penguin-core` and any injected snapshot copy under `.pnpm`.
 */
import { setupLibraryHost } from "@prismshadow/penguin-testing/edges";
import { serverPackageDir } from "../../src/plugin/library-host.js";

const host = serverPackageDir();
if (host !== null) {
  setupLibraryHost(host, import.meta.url);
}
