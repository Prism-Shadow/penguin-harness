/**
 * Company mode says it is a beta, in the two shapes that fact takes in the shell.
 *
 * The tag — a small outline Badge reading "Beta" beside "Company" in the Development | Company
 * work-mode switch, which is the one control that names the mode itself and is in view on every
 * page of both modes. The switch folds its text into the option's accessible name, so the tag is
 * hidden from assistive technology; its hint says what the beta means.
 *
 * The notice — the sentence a person gets the first time they switch this browser into the
 * mode (company-state.tsx's `setWorkMode`), and the once-only decision behind it. The flag
 * lives in localStorage rather than in the user's preferences because it is about this
 * browser having shown a toast, not about the user: a second browser is a second first time,
 * and a preferences round trip would decide it too late to toast on the click that caused it.
 */
import { Badge, Tooltip, TooltipContent, TooltipTrigger } from "@prismshadow/penguin-kit";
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
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Badge
            aria-hidden
            variant="outline"
            className="h-4 px-1.5 text-xs font-medium text-muted-foreground"
          />
        }
      >
        {S.company.beta}
      </TooltipTrigger>
      <TooltipContent>{S.company.betaTitle}</TooltipContent>
    </Tooltip>
  );
}
