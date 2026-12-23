/** Run the bundled installer with the verified runtime, before any application is loaded. */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { bootstrap } from "./stage.js";

export { bootstrap };

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.length !== 4 && args.length !== 6) {
    console.error(
      "usage: node installer.mjs MANIFEST REGISTRY STAGE CACHE [RUNTIME_VERSION INTEGRITY]",
    );
    process.exit(1);
  }
  const [file, registry, stage, cache, version, integrity] = args;
  try {
    const options =
      args.length === 6
        ? { expectedRuntime: { version: version!, integrity: integrity! } }
        : undefined;
    const release = await bootstrap(file!, registry!, stage!, cache!, options);
    console.log(release.hostVersion);
  } catch (error) {
    console.error("error:", error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
