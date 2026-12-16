/**
 * - Given a timed-out install, when apt still holds the lock, the retry waits and finishes
 *   once apt releases it.
 * - Given an unrelated error on retry, even a lock permission error, the install fails with
 *   the diagnostic and makes no further requests.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { it } from "node:test";

const script = path.resolve(import.meta.dirname, "../install-playwright-browsers.sh");

/** Script the installer's external commands without downloading browsers or touching apt. */
function install(t, replies) {
  const dir = mkdtempSync(path.join(tmpdir(), "playwright-install-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const fake = (bin, body) =>
    writeFileSync(path.join(dir, bin), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  fake("sleep", "exit 0");
  fake(
    "pnpm",
    `echo "$@" >> "$TMPDIR/calls"
case "$(wc -l < "$TMPDIR/calls")" in
${replies.map((reply, index) => `  ${index + 1}) ${reply} ;;`).join("\n")}
  *) exit 99 ;;
esac`,
  );
  return spawnSync("bash", [script, "@test/web", "chromium", "webkit"], {
    encoding: "utf8",
    env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, TMPDIR: dir },
    timeout: 5_000,
  });
}

it("finishes the retry once apt releases its lock", (t) => {
  const busy =
    'echo "E: Could not get lock /var/lib/dpkg/lock-frontend. It is held by process 42 (apt-get)" >&2; exit 1';
  const result = install(t, ["exit 124", busy, busy, "exit 0"]);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /chromium webkit.*installed.*attempt 2/);
});

it("reports a permission error on retry without trying again", (t) => {
  const denied =
    'echo "E: Could not open lock file /var/lib/dpkg/lock-frontend - Permission denied" >&2; exit 1';
  const result = install(t, ["exit 124", denied, "exit 0"]);
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stdout, /Permission denied/);
});
