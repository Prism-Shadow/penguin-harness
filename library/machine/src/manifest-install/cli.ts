/** Host-owned unattended/reinstall entrypoint (`dist/install-release.js`). */
import { runInstallReleaseCli } from "./stage.js";

runInstallReleaseCli(process.argv[2] || "").catch((error) => {
  console.error("error:", error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
