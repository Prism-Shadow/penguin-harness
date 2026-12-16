/**
 * - On a hosted Linux runner, a blocked install can retry with apt's own transfer and lock
 *   timeouts. The temporary configuration disappears after the install.
 * - If the retry fails or the configuration cannot be written, the script fails and cleans up.
 * - Elsewhere the installer never changes host configuration.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { it } from "node:test";

const script = path.resolve(import.meta.dirname, "../install-playwright-browsers.sh");

/** Keep privileged operations in a temp directory. Read the resulting settings with apt itself. */
function install(t, env = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), "playwright-install-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const fake = (bin, body) =>
    writeFileSync(path.join(dir, bin), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  fake(
    "sudo",
    `
echo "$1" >> "$TMPDIR/privileged"
file="$TMPDIR/apt.conf"
case "$1" in
  mktemp) touch "$file" && echo "$file" ;;
  tee) [ "$2" = "$file" ] && [ "$FAIL_WRITE" != yes ] && tee "$file" ;;
  unlink) [ "$2" = "$file" ] && unlink "$file" ;;
  *) exit 1 ;;
esac`,
  );
  fake(
    "pnpm",
    `
echo "$@" >> "$TMPDIR/calls"
if [ -f "$TMPDIR/apt.conf" ]; then
  apt-config -c "$TMPDIR/apt.conf" shell transfer Acquire::http::Timeout lock DPkg::Lock::Timeout \\
    retries Acquire::Retries pipeline Acquire::http::Pipeline-Depth >> "$TMPDIR/settings" || exit 1
fi
[ "$(wc -l < "$TMPDIR/calls")" = 1 ] && exit 124
[ "$FAIL_RETRY" != yes ]`,
  );
  const result = spawnSync("bash", [script, "@test/web", "chromium", "webkit"], {
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${dir}:${process.env.PATH}`,
      TMPDIR: dir,
      RUNNER_ENVIRONMENT: "github-hosted",
      RUNNER_OS: "Linux",
      ...env,
    },
    timeout: 5000,
  });
  assert.equal(existsSync(path.join(dir, "apt.conf")), false, "left apt configuration behind");
  return { ...result, dir };
}

it("applies apt timeouts during both attempts and removes them after success", (t) => {
  const result = install(t);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const settings = readFileSync(path.join(result.dir, "settings"), "utf8");
  assert.equal(settings.match(/transfer='[1-9]\d*'/g)?.length, 2);
  assert.equal(settings.match(/lock='[1-9]\d*'/g)?.length, 2);
  assert.equal(settings.match(/retries='[1-9]\d*'/g)?.length, 2);
  assert.equal(settings.match(/pipeline='0'/g)?.length, 2);
});

it("removes the apt configuration even when the retry fails", (t) => {
  const result = install(t, { FAIL_RETRY: "yes" });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /failed.*attempt 2/);
});

it("cleans up a failed configuration write and never starts the download", (t) => {
  const result = install(t, { FAIL_WRITE: "yes" });
  assert.equal(result.status, 1);
  assert.equal(existsSync(path.join(result.dir, "calls")), false);
});

for (const env of [{ RUNNER_ENVIRONMENT: "self-hosted" }, { RUNNER_OS: "macOS" }]) {
  it(`leaves the host alone on ${Object.values(env)[0]} runners`, (t) => {
    const result = install(t, env);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.equal(existsSync(path.join(result.dir, "privileged")), false);
  });
}
