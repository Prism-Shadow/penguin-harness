/**
 * Starting the parts a restore can hold off (waiting.ts), the same way whether the platform is
 * coming up (platform.ts Startup) or the person has just enabled them from the restore report
 * (routes.ts). The schedulers are not awaited: a first pass can fire a missed slot, and a fire
 * can reach the network, which must hold up neither the boot nor the answer to the click. A
 * failure is recorded under the code the boot has always used.
 */
import type { Scheduling } from "@prismshadow/penguin-library-session";
import type { OrgScheduler } from "@prismshadow/penguin-library-organization/runtime/service";
import type { Messaging } from "@prismshadow/penguin-library-messaging/bridge";
import type { Errors } from "@prismshadow/penguin-library-observability";

/** The schedule scheduler and company mode's scheduler: the periodic pass, and one pass now. */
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

/**
 * Every enabled messaging binding, connected, as the messaging module connects them when it
 * comes up (runtime/messaging/module.ts); awaited the same way: a connection opens in the
 * background, so this waits only for the bindings to be read.
 */
export async function startMessaging(
  messaging: Pick<Messaging, "start">,
  errors: Pick<Errors, "record">,
): Promise<void> {
  await messaging.start().catch((err: unknown) => {
    errors.record({ source: "process", err, code: "messaging_start_failed" });
  });
}
