/**
 * Start holds (library/setting start-holds.ts): the background parts this server does not start
 * at boot while web.db holds them, and the one way to release them.
 *
 * Boot reads the hold itself — Startup for the schedulers, the messaging module for the bots —
 * through Settings, so nothing that starts a part depends on this interface. {@link StartHolds}
 * answers what is held and releases parts, starting each one it released at once, the way the
 * boot would have, without a restart.
 */
import { Component, Interface, Use } from "@prismshadow/penguin-core/kernel";
import type { Scheduling } from "@prismshadow/penguin-library-session";
import type { OrgScheduler } from "@prismshadow/penguin-library-organization/runtime/service";
import type { Messaging } from "@prismshadow/penguin-library-messaging/bridge";
import type { Errors } from "@prismshadow/penguin-library-observability";
import type { Settings } from "@prismshadow/penguin-library-setting";
import {
  readStartHolds,
  START_HOLDS_KEY,
  startHoldsValue,
  type StartHoldPart,
  type StartHoldsValue,
} from "@prismshadow/penguin-library-setting/start-holds";

/** What is held at boot, and releasing it. */
@Interface()
export abstract class StartHolds {
  /** The parts held now; null when none is. */
  abstract held(): StartHoldsValue | null;
  /**
   * Clears the named parts and starts each one this call released (was held, is not now), as the
   * boot does; answers what stays held.
   */
  abstract release(parts: readonly StartHoldPart[]): Promise<StartHoldsValue | null>;
}

/**
 * The schedule scheduler and company mode's scheduler, started as the boot starts them: not
 * awaited, since a first pass can fire a missed slot and a fire can reach the network; a failure
 * is recorded under the code the boot has always used.
 */
export function startSchedulers(
  scheduler: Pick<Scheduling, "start">,
  orgScheduler: Pick<OrgScheduler, "start">,
  errors: Pick<Errors, "record">,
): void {
  void scheduler.start().catch((err: unknown) => {
    errors.record({ source: "process", err, code: "scheduler_start_failed" });
  });
  void orgScheduler.start().catch((err: unknown) => {
    errors.record({ source: "process", err, code: "org_scheduler_start_failed" });
  });
}

@Component()
export class StartHoldsService implements StartHolds {
  @Use() private readonly settings!: Settings;
  @Use() private readonly scheduler!: Scheduling;
  @Use() private readonly orgScheduler!: OrgScheduler;
  @Use() private readonly messaging!: Messaging;
  @Use() private readonly errors!: Errors;

  held(): StartHoldsValue | null {
    return readStartHolds(this.settings);
  }

  async release(parts: readonly StartHoldPart[]): Promise<StartHoldsValue | null> {
    const before = this.held();
    if (before === null) return null;
    const released = before.parts.filter((p) => parts.includes(p));
    const remaining = before.parts.filter((p) => !parts.includes(p));
    if (released.length === 0) return before;
    this.settings.set(START_HOLDS_KEY, startHoldsValue({ since: before.since, parts: remaining }));
    if (released.includes("schedules")) {
      startSchedulers(this.scheduler, this.orgScheduler, this.errors);
    }
    if (released.includes("messaging")) {
      // As the messaging module connects them at boot: a connection opens in the background, so
      // this waits only for the bindings to be read.
      await this.messaging.start().catch((err: unknown) => {
        this.errors.record({ source: "process", err, code: "messaging_start_failed" });
      });
    }
    return remaining.length > 0 ? { since: before.since, parts: remaining } : null;
  }
}
