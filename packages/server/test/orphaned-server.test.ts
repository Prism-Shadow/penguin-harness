/**
 * A server whose starter is gone: a real server process whose output nobody reads any more.
 *
 * - Given a running server, when both ends of its output close (the process that started it
 *   died), then its next line ends it in order: it exits by itself within seconds, and its port
 *   file and its lock on the data root are gone, which only the ordinary shutdown removes.
 */
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { readServerLock } from "../src/lock.js";
import { makeTempRoot } from "./helpers.js";

const SERVER_DIR = fileURLToPath(new URL("..", import.meta.url));
const START_MS = 60_000;
/** Above the shutdown's own limits: 6 s for running work, 5 s for the plugins. */
const END_MS = 20_000;

it("ends in order once nobody reads its output", { timeout: START_MS + END_MS }, async () => {
  const root = await makeTempRoot();
  const portFile = path.join(root, "port");
  const child = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], {
    cwd: SERVER_DIR,
    env: {
      ...process.env,
      PENGUIN_HOME: root,
      PENGUIN_WEB_DB: path.join(root, "web.db"),
      HOST: "127.0.0.1",
      PORT: "0",
      PENGUIN_PORT_FILE: portFile,
      PENGUIN_SEED_ADMIN_PASSWORD: "orphan-test-password-1234",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const exited = once(child, "exit") as Promise<[number | null, NodeJS.Signals | null]>;
  let output = "";
  for (const stream of [child.stdout, child.stderr]) {
    stream.on("data", (chunk: Buffer) => (output += chunk.toString()));
  }
  try {
    await expect
      .poll(
        () => {
          if (child.exitCode !== null) throw new Error(`the server did not start:\n${output}`);
          return fs.existsSync(portFile);
        },
        { timeout: START_MS - 5_000 },
      )
      .toBe(true);
    const port = fs.readFileSync(portFile, "utf8").trim();
    expect(readServerLock(root)?.pid).toBe(child.pid);

    child.stdout.destroy();
    child.stderr.destroy();
    // Every request is a line of the server's log; the answer itself does not matter.
    for (let i = 0; i < 3; i++) {
      await fetch(`http://127.0.0.1:${port}/api/me`, { signal: AbortSignal.timeout(2_000) }).catch(
        () => undefined,
      );
    }

    const end = await Promise.race([
      exited,
      new Promise<string>((resolve) => setTimeout(resolve, END_MS - 5_000, "still running")),
    ]);
    expect(end).toEqual([1, null]);
    expect(fs.existsSync(portFile)).toBe(false);
    expect(readServerLock(root)).toBeNull();
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
    await exited;
  }
});
