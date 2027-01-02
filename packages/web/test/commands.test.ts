/**
 * Scenarios for the browser runtime's command registry & shortcut bridge (PRFC-0017):
 *
 * - Given a domain handler registered via `registerCommand` with structured input and output,
 *   When invoked via `executeCommand`,
 *   Then it returns `{ status: "handled", output }` and cleans up on unregister.
 * - Given a global shortcut registered via `onCommand`,
 *   When triggered by `runCommand` or `executeCommand`,
 *   Then both paths invoke the same handler and respect `when` and false-decline fallthrough.
 * - Given a federated remote provider attached via `addRemoteCommandProvider`,
 *   When a remote-only command is executed via `executeCommand`,
 *   Then execution forwards to the remote provider and returns its structured outcome.
 */
import { describe, expect, it, vi } from "vitest";
import {
  addRemoteCommandProvider,
  canExecuteCommand,
  executeCommand,
  listCommands,
  registerCommand,
} from "../src/lib/commands";
import { canRunCommand, onCommand, runCommand } from "../src/lib/shortcuts/dispatcher";

describe("web commands runtime", () => {
  it("executes registered programmatic commands with structured input and output", async () => {
    const unregister = registerCommand<{ agentId: string; text: string }, { routed: string }>(
      "test.openChat",
      {
        descriptor: { surface: "internal" },
        run: (input) => ({ routed: `${input.agentId}:${input.text}` }),
      },
    );
    try {
      expect(canExecuteCommand("test.openChat")).toBe(true);
      expect(
        await executeCommand<{ agentId: string; text: string }, { routed: string }>(
          "test.openChat",
          { agentId: "a1", text: "draft" },
        ),
      ).toEqual({
        status: "handled",
        output: { routed: "a1:draft" },
      });
    } finally {
      unregister();
    }
    expect(canExecuteCommand("test.openChat")).toBe(false);
    expect(await executeCommand("test.openChat")).toEqual({ status: "unavailable" });
  });

  it("shares one registry between shortcut onCommand/runCommand and executeCommand", async () => {
    const calls: string[] = [];
    const stopOuter = onCommand("palette.toggle", () => {
      calls.push("outer");
    });
    const stopInner = onCommand("palette.toggle", () => {
      calls.push("inner-decline");
      return false;
    });
    try {
      expect(canRunCommand("palette.toggle")).toBe(true);
      expect(runCommand("palette.toggle")).toBe(true);
      expect(calls).toEqual(["inner-decline", "outer"]);

      calls.length = 0;
      expect(await executeCommand("palette.toggle", undefined, { caller: "harness" })).toEqual({
        status: "handled",
      });
      expect(calls).toEqual(["inner-decline", "outer"]);
    } finally {
      stopInner();
      stopOuter();
    }
  });

  it("federates remote providers into listCommands and executeCommand", async () => {
    const remoteExec = vi.fn(async (id: string, input: unknown) => ({
      status: "handled" as const,
      accepted: true,
      output: { id, input },
    }));
    const detach = addRemoteCommandProvider({
      list: () => [{ id: "remote.ping", title: "Ping", surface: "palette" }],
      execute: remoteExec,
    });
    try {
      expect(listCommands().some((c) => c.id === "remote.ping" && c.origin === "remote")).toBe(
        true,
      );
      expect(await executeCommand("remote.ping", { n: 1 })).toEqual({
        status: "handled",
        accepted: true,
        output: { id: "remote.ping", input: { n: 1 } },
      });
      expect(remoteExec).toHaveBeenCalledTimes(1);
    } finally {
      detach();
    }
  });
});
