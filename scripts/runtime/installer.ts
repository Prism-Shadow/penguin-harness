/**
 * PenguinHarness standalone pinned-release installer entrypoint.
 *
 * CLI: node installer.mjs MANIFEST_FILE REGISTRY_BASE STAGE_DIR CACHE_DIR [EXPECTED_RUNTIME_VERSION EXPECTED_RUNTIME_INTEGRITY]
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { bootstrap } from "../../library/bootstrap/src/index.js";

export {
  bootstrap,
  type BootstrapOptions,
  type BootstrapResult,
} from "../../library/bootstrap/src/index.js";
export default bootstrap;

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.length !== 4 && args.length !== 6) {
    console.error(
      "usage: node installer.mjs MANIFEST_FILE REGISTRY_BASE STAGE_DIR CACHE_DIR [EXPECTED_RUNTIME_VERSION EXPECTED_RUNTIME_INTEGRITY]",
    );
    process.exit(1);
  }
  const [manifestFile, registryBase, stageDir, cacheDir, expectedVersion, expectedIntegrity] = args;
  const options =
    args.length === 6
      ? { expectedRuntime: { version: expectedVersion!, integrity: expectedIntegrity! } }
      : undefined;
  bootstrap(manifestFile!, registryBase!, stageDir!, cacheDir!, options).then(
    (result) => {
      process.stdout.write(`${result.hostVersion}\n`);
    },
    (err) => {
      console.error(`error: ${err instanceof Error ? err.message : String(err)}`);
      process.exit(1);
    },
  );
}
