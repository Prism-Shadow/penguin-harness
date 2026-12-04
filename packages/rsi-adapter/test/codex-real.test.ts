/**
 * A real-machine smoke of the `codex app-server` client against the installed CLI.
 *
 * Opt-in (`RSI_CODEX_REAL=1`) because it needs a `codex` on PATH; it never touches the user's
 * `~/.codex` — a temporary `CODEX_HOME` holds one `hooks.json`, and the assertion is that the
 * client's initialize handshake works and `hooks/list` reports that command.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { CodexAppServerClient } from "../src/drivers/codex/app-server.js";

const enabled = process.env.RSI_CODEX_REAL === "1";
const homes: string[] = [];

/** The CLI may still hold the sandbox helper for a moment after close; retry, then give up. */
function removeSoon(home: string): void {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      rmSync(home, { recursive: true, force: true });
      return;
    } catch {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200);
    }
  }
}

afterAll(() => {
  for (const home of homes.splice(0)) removeSoon(home);
});

describe.skipIf(!enabled)("a real codex app-server", () => {
  it("answers initialize and reports an untrusted hook from a temporary CODEX_HOME", async () => {
    const home = mkdtempSync(path.join(os.tmpdir(), "rsi-codex-real-"));
    homes.push(home);
    mkdirSync(path.join(home, "sessions"), { recursive: true });
    writeFileSync(
      path.join(home, "hooks.json"),
      JSON.stringify(
        {
          hooks: {
            Stop: [{ hooks: [{ type: "command", command: "echo stop", timeout: 3 }] }],
          },
        },
        null,
        2,
      ),
    );

    const client = new CodexAppServerClient({
      env: { ...process.env, CODEX_HOME: home },
      rpcTimeoutMs: 30_000,
    });
    try {
      const result = (await client.listHooks()) as {
        data: { hooks: { key: string; currentHash: string; trustStatus: string }[] }[];
      };
      const hook = result.data
        .flatMap((group) => group.hooks)
        .find((h) => h.key.includes(":stop:"));
      expect(hook).toBeDefined();
      expect(hook?.currentHash).toMatch(/^sha256:/);
      expect(hook?.trustStatus).toBe("untrusted");
    } finally {
      await client.close();
    }
  }, 60_000);
});
