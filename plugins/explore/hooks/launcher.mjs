// The one command a background agent works with: `<look folder>/look` runs look.mjs on that
// folder, `<look folder>/dig` runs dig.mjs. A launcher keeps the command short, and runs on the interpreter this hook runs on:
// in the desktop app that is Electron, and there may be no `node` on PATH.
import fs from "node:fs";
import path from "node:path";
import { visiblePath } from "./files.mjs";

export function writeLauncher(dir, name) {
  const argv = [process.execPath, path.join(import.meta.dirname, `${name}.mjs`), dir];
  const windows = process.platform === "win32";
  const file = path.join(dir, windows ? `${name}.cmd` : name);
  fs.writeFileSync(
    file,
    windows
      ? `@set ELECTRON_RUN_AS_NODE=1\r\n@set NODE_USE_ENV_PROXY=1\r\n@${argv.map((a) => `"${a}"`).join(" ")} %*\r\n`
      : `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 NODE_USE_ENV_PROXY=1 exec ${argv
          .map((a) => `'${a.replaceAll("'", "'\\''")}'`)
          .join(" ")} "$@"\n`,
  );
  if (!windows) fs.chmodSync(file, 0o755);
  const shown = visiblePath(file);
  return /^[\w@%+=:,./-]+$/.test(shown) ? shown : `"${shown}"`;
}
