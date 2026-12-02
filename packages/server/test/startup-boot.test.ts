/**
 * The platform's startup step (src/platform.ts `Startup`) over the `StartupHooks` slot.
 *
 * `Startup` no longer names any business domain: the six domains register their own first
 * passes on the slot (runtime/startup-hooks.ts), and this component runs them. What the old
 * step pinned still holds, per hook:
 *
 * - A first pass can fire a missed slot, and a fire can reach the network before it is queued
 *   (a model's credential refresh): the boot must not wait on it, so the port is announced
 *   and local pages are served first. The one blocking hook — the stored-config migration —
 *   settles before the next hook runs, exactly as the old step awaited it.
 * - A first pass that fails is recorded (by the domain's own callback) and the boot is
 *   untouched.
 */
import { describe, expect, it } from "vitest";
import { wire } from "@prismshadow/penguin-core/kernel";
import { Startup } from "../src/platform.js";
import { StartupHooksProvider } from "../src/runtime/startup-hooks.js";

/**
 * The startup step over the real slot, with the six migrated hooks registered exactly as
 * their domains register them — same names, priorities, blocking flag and error codes —
 * over a first pass whose behavior `pass` decides.
 */
function startup(pass: () => Promise<void>) {
  const slot = new StartupHooksProvider();
  /** The hook callbacks as they fire, in fire order. */
  const events: string[] = [];
  /** The codes the domains' own callbacks recorded. */
  const codes: string[] = [];
  slot.onStart(
    "projects.config-migration",
    () => {
      events.push("projects.config-migration");
      return Promise.reject(new Error("migration failed")).catch(() =>
        codes.push("config_migration_failed"),
      );
    },
    { priority: 100, blocking: true },
  );
  slot.onStart(
    "schedules.start",
    () => {
      events.push("schedules.start");
      void pass().catch(() => codes.push("scheduler_start_failed"));
    },
    { priority: 200 },
  );
  slot.onStart(
    "company.scheduler-start",
    () => {
      events.push("company.scheduler-start");
      void pass().catch(() => codes.push("org_scheduler_start_failed"));
    },
    { priority: 300 },
  );
  slot.onStart(
    "sessions.adopt-traces",
    () => {
      events.push("sessions.adopt-traces");
      void pass().catch(() => codes.push("trace_adoption_failed"));
    },
    { priority: 400 },
  );
  slot.onStart(
    "agents.resume-deletions",
    () => {
      events.push("agents.resume-deletions");
      void pass().catch(() => codes.push("agent_purge_failed"));
    },
    { priority: 500 },
  );
  slot.onStart(
    "machines.reconnect",
    () => {
      events.push("machines.reconnect");
      void pass().catch(() => codes.push("machines_reconnect_failed"));
    },
    { priority: 600 },
  );
  const step = wire(Startup, { startupHooks: slot });
  return { step, slot, events, codes };
}

describe("the startup step", () => {
  it("runs the hooks in the migrated order and completes while non-blocking passes hang", async () => {
    const { step, events } = startup(() => new Promise<void>(() => {}));
    await step.setup();
    // The blocking migration settled; the rest fired and were left to run — the boot
    // did not wait for them, so the setup returned with their passes still pending.
    expect(events).toEqual([
      "projects.config-migration",
      "schedules.start",
      "company.scheduler-start",
      "sessions.adopt-traces",
      "agents.resume-deletions",
      "machines.reconnect",
    ]);
  });

  it("names no business domain: the step carries exactly the slot field", () => {
    const { step } = startup(async () => {});
    // `wire` assigns exactly the fields it is given; a business dependency would need a
    // second field on the class, and this is where a @Use() field would show up.
    expect(Object.getOwnPropertyNames(step)).toEqual(["startupHooks"]);
  });

  it("a pass that fails is recorded by the domain's own callback; the boot is untouched", async () => {
    const { step, codes, events } = startup(async () => {
      throw new Error("credential refresh failed");
    });
    await step.setup();
    // Let the fire-and-forget passes settle: their catches record the domain codes.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(codes).toEqual([
      "config_migration_failed",
      "scheduler_start_failed",
      "org_scheduler_start_failed",
      "trace_adoption_failed",
      "agent_purge_failed",
      "machines_reconnect_failed",
    ]);
    expect(events).toHaveLength(6);
  });
});
