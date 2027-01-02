/**
 * Scenarios for the symmetric CommandRegistry (PRFC-0017):
 *
 * - Given a registered handler returning a value or explicit CommandOutcome,
 *   When executed with structured input and context,
 *   Then execute resolves with status "handled" and the structured output.
 * - Given multiple scoped handlers registered for the same id,
 *   When the latest handler's `when` returns false or it returns COMMAND_DECLINED,
 *   Then execution falls through LIFO to the next available handler, and unregistering restores the outer one.
 * - Given a handler that throws a CommandError or unexpected Error,
 *   When executed,
 *   Then execute catches it and normalizes it into the matching structured outcome without rejecting.
 * - Given a handler declared with auth "admin",
 *   When listed or executed with a non-admin principal,
 *   Then discovery hides it and execution returns status "unauthorized".
 * - Given a federated RemoteCommandProvider,
 *   When a command is not handled locally but is offered by the remote provider,
 *   Then list surfaces it with origin "remote" and execute forwards the input to the provider.
 * - Given a keyboard shortcut caller using executeSync,
 *   When a local handler accepts or declines synchronously,
 *   Then executeSync returns true only when handled and never blocks on async results.
 */
import { describe, expect, it, vi } from "vitest";
import {
  COMMAND_DECLINED,
  CommandError,
  CommandRegistry,
  type CommandDescriptor,
  type RemoteCommandProvider,
} from "../src/commands/index.js";

describe("CommandRegistry", () => {
  it("runs a registered handler with structured input and normalizes plain return values", async () => {
    const registry = new CommandRegistry();
    registry.register<{ text: string }, { draftId: string }>("session.openAiChat", {
      descriptor: { surface: "internal" },
      run: (input, ctx) => ({ draftId: `${ctx.caller ?? "none"}:${input.text}` }),
    });

    const outcome = await registry.execute<{ text: string }, { draftId: string }>(
      "session.openAiChat",
      { text: "hello" },
      { caller: "harness" },
    );
    expect(outcome).toEqual({
      status: "handled",
      output: { draftId: "harness:hello" },
    });
  });

  it("dispatches LIFO across scoped registrations, skips unavailable or declined handlers, and restores on unregister", async () => {
    const registry = new CommandRegistry();
    const calls: string[] = [];

    registry.register("dock.toggle", {
      run: () => {
        calls.push("outer");
        return { layer: "outer" };
      },
    });
    let innerEnabled = true;
    const stopInner = registry.register("dock.toggle", {
      when: () => innerEnabled,
      run: () => {
        calls.push("inner");
        return { layer: "inner" };
      },
    });
    const stopDeclining = registry.register("dock.toggle", {
      run: () => {
        calls.push("declining");
        return COMMAND_DECLINED;
      },
    });

    expect(await registry.execute("dock.toggle")).toEqual({
      status: "handled",
      output: { layer: "inner" },
    });
    expect(calls).toEqual(["declining", "inner"]);

    innerEnabled = false;
    expect(await registry.execute("dock.toggle")).toEqual({
      status: "handled",
      output: { layer: "outer" },
    });

    stopDeclining();
    stopInner();
    innerEnabled = true;
    expect(await registry.execute("dock.toggle")).toEqual({
      status: "handled",
      output: { layer: "outer" },
    });
  });

  it("normalizes CommandError and generic throws into structured outcomes", async () => {
    const registry = new CommandRegistry();
    registry.register("demo.invalid", {
      run: () => {
        throw new CommandError("invalid_input", "bad_arg", "missing target");
      },
    });
    registry.register("demo.boom", {
      run: async () => {
        throw new Error("disk full");
      },
    });

    expect(await registry.execute("demo.invalid")).toEqual({
      status: "invalid_input",
      message: "missing target",
    });
    expect(await registry.execute("demo.boom")).toEqual({
      status: "failed",
      code: "command_failed",
      message: "disk full",
    });
  });

  it("enforces admin auth on both discovery and execution when a principal is provided", async () => {
    const registry = new CommandRegistry();
    const run = vi.fn(() => ({ restarted: true }));
    registry.register("server.restart", {
      descriptor: { title: "Restart", surface: "palette", auth: "admin" },
      run,
    });

    expect(registry.list({ principal: { isAdmin: false } })).toEqual([]);
    expect(registry.list({ principal: { isAdmin: true } }).map((d) => d.id)).toEqual([
      "server.restart",
    ]);

    const denied = await registry.execute("server.restart", undefined, {
      principal: { isAdmin: false },
    });
    expect(denied.status).toBe("unauthorized");
    expect(run).not.toHaveBeenCalled();

    const allowed = await registry.execute("server.restart", undefined, {
      principal: { isAdmin: true },
    });
    expect(allowed).toEqual({ status: "handled", output: { restarted: true } });
  });

  it("federates remote providers for discovery and execution without allowing remote to shadow local", async () => {
    const registry = new CommandRegistry();
    let offers: CommandDescriptor[] = [
      { id: "host.checkUpdates", title: "Check updates", surface: "palette" },
      { id: "shared.action", title: "Remote shared", surface: "palette" },
    ];
    const listeners = new Set<() => void>();
    const remoteExec = vi.fn(async (id: string, input: unknown) => ({
      status: "handled" as const,
      accepted: true,
      output: { id, input },
    }));
    const provider: RemoteCommandProvider = {
      list: () => offers,
      execute: remoteExec,
      subscribe: (fn) => {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
    };

    const watcher = vi.fn();
    registry.watch(watcher);
    const detach = registry.addRemoteProvider(provider);
    registry.register("shared.action", {
      descriptor: { title: "Local shared", surface: "palette" },
      run: () => "local-wins",
    });

    expect(registry.list().map((d) => [d.id, d.origin, d.title])).toEqual([
      ["host.checkUpdates", "remote", "Check updates"],
      ["shared.action", "local", "Local shared"],
    ]);
    expect(registry.canExecute("host.checkUpdates")).toBe(true);
    expect(registry.hasHandler("host.checkUpdates")).toBe(false);

    expect(await registry.execute("shared.action")).toEqual({
      status: "handled",
      output: "local-wins",
    });
    expect(remoteExec).not.toHaveBeenCalled();

    expect(await registry.execute("host.checkUpdates", { silent: true })).toEqual({
      status: "handled",
      accepted: true,
      output: { id: "host.checkUpdates", input: { silent: true } },
    });
    expect(remoteExec).toHaveBeenCalledTimes(1);

    // Dynamic offer removal immediately reports unavailable.
    offers = [];
    for (const fn of listeners) fn();
    expect(watcher).toHaveBeenCalled();
    expect(await registry.execute("host.checkUpdates")).toEqual({ status: "unavailable" });
    detach();
  });

  it("supports synchronous keydown dispatch through executeSync", () => {
    const registry = new CommandRegistry();
    let handled = 0;
    registry.register("palette.toggle", {
      run: () => {
        handled++;
      },
    });
    registry.register("palette.toggle", {
      run: () => COMMAND_DECLINED,
    });

    expect(registry.executeSync("palette.toggle")).toBe(true);
    expect(handled).toBe(1);
    expect(registry.executeSync("missing.command")).toBe(false);
  });
});
