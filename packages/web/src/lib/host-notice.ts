/**
 * Which suggestion of the host's the page shows: the first offer carrying a `notice` the reader
 * has not dismissed in this browser. Today that is the desktop shell's `penguin` install when a
 * launch found it needs administrator permission (the shell never prompts at launch).
 *
 * A dismissal is remembered per browser under `penguin.hostNoticeDismissed`, keyed by the
 * command AND the words: the same suggestion stays away, a different one (new words from a
 * newer shell, another command) is shown once.
 */
import type { HostCommandNotice, HostCommandOffer } from "@prismshadow/penguin-server/api";

export const HOST_NOTICE_DISMISSED_KEY = "penguin.hostNoticeDismissed";

/** What one dismissal records. */
export function hostNoticeKey(command: string, notice: HostCommandNotice): string {
  return `${command}\n${notice.text}`;
}

/** The dismissals this browser holds; an unreadable value holds none. */
export function readDismissedHostNotices(storage: Pick<Storage, "getItem">): Set<string> {
  try {
    const raw: unknown = JSON.parse(storage.getItem(HOST_NOTICE_DISMISSED_KEY) ?? "[]");
    return new Set(Array.isArray(raw) ? raw.filter((k): k is string => typeof k === "string") : []);
  } catch {
    return new Set();
  }
}

/** Records one more dismissal; a storage that refuses the write only costs the memory of it. */
export function dismissHostNotice(
  storage: Pick<Storage, "getItem" | "setItem">,
  command: string,
  notice: HostCommandNotice,
): void {
  const keys = readDismissedHostNotices(storage);
  keys.add(hostNoticeKey(command, notice));
  try {
    storage.setItem(HOST_NOTICE_DISMISSED_KEY, JSON.stringify([...keys]));
  } catch {
    // Private mode or a full quota: the banner is already hidden for this page.
  }
}

/** The suggestion to show, with its command, or null. */
export function pickHostNotice(
  offers: readonly HostCommandOffer[],
  dismissed: ReadonlySet<string>,
): { offer: HostCommandOffer; notice: HostCommandNotice } | null {
  for (const offer of offers) {
    const notice = offer.notice;
    if (notice === undefined) continue;
    if (dismissed.has(hostNoticeKey(offer.command, notice))) continue;
    return { offer, notice };
  }
  return null;
}
