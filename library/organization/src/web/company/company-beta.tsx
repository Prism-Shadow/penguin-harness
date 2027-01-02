/**
 * The tag in the work-mode switch and the first-entry notice. The notice is remembered per
 * browser, not per account, so the switch can show it without waiting for preferences.
 */
import { BetaBadge } from "@prismshadow/penguin-ui";
import { S } from "@prismshadow/penguin-web/internal";

/** The localStorage key remembering that this browser has shown the beta notice. */
export const BETA_NOTICE_KEY = "penguin.companyBetaNoticeShown";

/** Minimal storage surface (the subset of localStorage used here); tests inject an in-memory one. */
export interface BetaNoticeStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/**
 * Whether the beta notice is still owed in this browser.
 *
 * Storage that is missing or refuses to answer (a Node test with no localStorage, a browser
 * with site data blocked) means no notice rather than one on every switch: the sentence also
 * stands under the admin's master switch and in the docs, so the cost of skipping the toast
 * is smaller than the cost of repeating it forever.
 */
export function shouldShowBetaNotice(storage?: BetaNoticeStorage): boolean {
  try {
    return (storage ?? localStorage).getItem(BETA_NOTICE_KEY) !== "1";
  } catch {
    return false;
  }
}

/** Remembers that the notice has been shown; a storage that refuses only costs a repeat. */
export function markBetaNoticeShown(storage?: BetaNoticeStorage): void {
  try {
    (storage ?? localStorage).setItem(BETA_NOTICE_KEY, "1");
  } catch {
    /* best-effort persistence (quota limits / private browsing) */
  }
}

/** The beta tag on the "Company" option, its tooltip saying what the beta means. */
export function CompanyBetaBadge() {
  return <BetaBadge label={S.company.beta} title={S.company.betaTitle} />;
}
