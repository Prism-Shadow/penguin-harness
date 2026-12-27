/**
 * What the user agreed to of an Agent's hooks and what waits for them, read once per Agent and
 * shared by the line over the composer and the Hooks sub-page. The server says when it changed
 * (`hook_consent_changed` on the user event stream); a decision's answer is the new state.
 */
import type { HookConsentView } from "@prismshadow/penguin-library-plugin/types";
import * as api from "@prismshadow/penguin-web/internal";
import {
  createReadStore,
  readKey,
  toastApiError,
  useReads,
} from "@prismshadow/penguin-web/internal";
import type { ReadStore, UserEventHandler } from "@prismshadow/penguin-web/internal";

/** The Agent whose hooks are meant: its Project, its id, and the machine it lives on. */
export interface ConsentTarget {
  projectId: string;
  agentId: string;
  /** Null for this server. */
  machineId: string | null;
}

const hookConsent: ReadStore<HookConsentView> = createReadStore<HookConsentView>({
  what: "an Agent's hook changes could not be read",
});
const keyOf = (t: ConsentTarget): string =>
  readKey(t.projectId, t.machineId, "hook-consent", t.agentId);

/** The Agent's hook consent as last answered; null before that, and from a server without it. */
export function useHookConsent(target: ConsentTarget | null): HookConsentView | null {
  const [state] = useReads(
    hookConsent,
    target === null
      ? []
      : [
          {
            key: keyOf(target),
            run: () => api.getHookConsent(target.projectId, target.agentId, target.machineId),
          },
        ],
  );
  return state?.value ?? null;
}

/**
 * Sends a decision and takes its answer. A refusal (the hook or the proposal changed since it was
 * read) is told in a toast, and the state read again. Resolves to whether it was done.
 */
export async function decideHook(
  target: ConsentTarget,
  send: () => Promise<HookConsentView>,
): Promise<boolean> {
  try {
    hookConsent.accept(keyOf(target), await send());
    return true;
  } catch (e) {
    toastApiError(e);
    hookConsent.invalidate(keyOf(target));
    return false;
  }
}

export const hookConsentEvents: UserEventHandler = {
  event(ev, source) {
    if (ev.type !== "hook_consent_changed") return;
    hookConsent.invalidate(
      keyOf({ projectId: ev.projectId, agentId: ev.agentId, machineId: source }),
    );
  },
};
