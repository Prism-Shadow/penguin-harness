/**
 * Ctrl-C during `penguin plugin install` (05 「安装从不卡住 › 中途取消」): the install names its
 * run, and the first Ctrl-C asks the server to cancel it. The command then waits for the server
 * to roll it back and says it was cancelled (exit 130); an install already past its commit point
 * is said to be finishing and is waited for; a server that cannot cancel (older, 404 `not_found`)
 * is said to carry on there, and the command exits. A second Ctrl-C exits at once.
 *
 * The cancel may reach the server before the install has registered its run (a directory still
 * uploading), so `install_not_found` is asked again until the install settles.
 */
import { randomUUID } from "node:crypto";
import { ApiError, type Messages, type ServerClient } from "@prismshadow/penguin-server/cli";

/** How often a cancel that found no run yet is asked again while the install is pending. */
const RETRY_MS = 500;

/** A fresh run id for an install. */
export const newRunId = (): string => randomUUID();

/** Where Ctrl-C comes from, and how the command leaves; the process's own unless a test stands in. */
export interface InterruptIo {
  onInterrupt: (handler: () => void) => () => void;
  say: (line: string) => void;
  exit: (code: number) => void;
}

const processIo: InterruptIo = {
  onInterrupt: (handler) => {
    process.on("SIGINT", handler);
    return () => process.off("SIGINT", handler);
  },
  say: (line) => process.stderr.write(`${line}\n`),
  exit: (code) => process.exit(code),
};

/**
 * Runs `install` with Ctrl-C cancelling run `run` of `projectId`. Answers the install's answer,
 * or null when it was cancelled (the cancel has been said, and the exit code set to 130).
 */
export async function cancellableInstall<T>(
  client: ServerClient,
  t: Messages,
  projectId: string,
  run: string,
  install: () => Promise<T>,
  io: InterruptIo = processIo,
): Promise<T | null> {
  let settled = false;
  let interrupts = 0;
  const cancel = async () => {
    io.say(t.plugin.cancelling());
    for (;;) {
      try {
        await client.request(
          "DELETE",
          `/api/projects/${encodeURIComponent(projectId)}/plugins/installed/runs/${encodeURIComponent(run)}`,
        );
        return; // 202: the install's own answer says the rest.
      } catch (err) {
        const code = err instanceof ApiError ? err.code : null;
        if (code === "install_committing") {
          io.say(t.plugin.finishing());
          return;
        }
        if (code === "install_not_found" && !settled) {
          await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
          if (settled) return;
          continue;
        }
        if (settled) return;
        // An older server has no such route: the install goes on there.
        io.say(t.plugin.cannotCancel());
        io.exit(130);
        return;
      }
    }
  };
  const off = io.onInterrupt(() => {
    interrupts += 1;
    if (interrupts > 1) return io.exit(130);
    void cancel();
  });
  try {
    return await install();
  } catch (err) {
    if (err instanceof ApiError && err.code === "install_cancelled") {
      io.say(t.plugin.cancelled());
      process.exitCode = 130;
      return null;
    }
    throw err;
  } finally {
    settled = true;
    off();
  }
}
