/**
 * The browser install's retry (scripts/install-playwright-browsers.sh), with stand-ins for pnpm
 * and pgrep: the first install fails and leaves an apt-get holding dpkg's lock, as one that
 * `sudo` started does when the attempt around it is stopped.
 *
 * - Given that apt-get ends while the script waits, when the install is tried again, then it
 *   finds the lock free and the script succeeds.
 * - Given that apt-get outlasts the limit, when the wait is over, then the script fails, says
 *   what it was waiting for, and does not try an install that can only fail on the lock.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, it } from "node:test";

const script = fileURLToPath(new URL("../install-playwright-browsers.sh", import.meta.url));
const timeoutMissing = spawnSync("timeout", ["1", "true"]).status !== 0;

describe("browser install", { skip: timeoutMissing && "needs coreutils' timeout" }, () => {
  let dir;
  const command = (name, body) => {
    writeFileSync(join(dir, name), `#!/bin/sh\n${body}`);
    chmodSync(join(dir, name), 0o755);
  };
  const lines = (name) => readFileSync(join(dir, name), "utf8").trim().split("\n");
  const run = (seconds) =>
    spawnSync("bash", [script, "some-package", "chromium"], {
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${dir}:${process.env.PATH}`,
        FAKES: dir,
        PLAYWRIGHT_INSTALL_SECONDS: String(seconds),
      },
    });

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "browser-install-"));
    command(
      "pnpm",
      `echo install >>"$FAKES/installs"
if [ "$(wc -l <"$FAKES/installs")" -eq 1 ]; then : >"$FAKES/lock"; exit 1; fi
if [ -e "$FAKES/lock" ]; then echo "E: Could not get lock"; exit 1; fi
`,
    );
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("tries again once the apt-get left behind has ended", () => {
    // Running when first asked, gone (and its lock with it) when asked again.
    command(
      "pgrep",
      `echo asked >>"$FAKES/asked"
[ "$(wc -l <"$FAKES/asked")" -eq 1 ] && exit 0
rm -f "$FAKES/lock"
exit 1
`,
    );
    const { status, stdout } = run(60);
    assert.equal(status, 0, stdout);
    assert.match(stdout, /installed in \d+s on attempt 2/);
    assert.doesNotMatch(stdout, /Could not get lock/);
  });

  it("gives up when that apt-get outlasts the limit", () => {
    command("pgrep", "exit 0\n");
    const { status, stdout } = run(1);
    assert.equal(status, 1);
    assert.match(stdout, /apt-get .* still running/);
    assert.equal(lines("installs").length, 1);
  });
});
