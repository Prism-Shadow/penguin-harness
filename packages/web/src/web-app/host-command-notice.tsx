/**
 * The host's suggestion, as a banner across the top of the page: the desktop shell's `penguin`
 * install when a launch found it needs administrator permission. The shell never prompts at
 * launch; this banner's button runs the same host command as the application menu item, and the
 * administrator prompt appears only then. Same shape as the initial-password banner beside it.
 *
 * Admins only, like every host command (`GET /api/command` answers 403 to anyone else). The words
 * are the host's (`HostCommandOffer.notice`); the button keeps the page's own label for a command
 * it knows, the palette's rule. Read once per page load: the shell re-announces after every
 * attempt, and a page that loaded first sees the banner next time.
 */
import { useEffect, useState } from "react";
import type { HostCommandOffer } from "@prismshadow/penguin-server/api";
import { AlertAction, AlertBanner, AlertDescription, Button } from "@prismshadow/penguin-kit";
import { TriangleAlertIcon, XIcon } from "lucide-react";
import * as api from "../api/endpoints";
import { dismissHostNotice, pickHostNotice, readDismissedHostNotices } from "../lib/host-notice";
import { toastApiError } from "../lib/toast-api-error";
import { hostCommandActions } from "../rescue/palette";
import { S } from "../lib/strings";
import { useAuth } from "../state/auth";
import { useLocale } from "../state/locale";

export function HostCommandNotice() {
  const { user } = useAuth();
  const isAdmin = user?.isAdmin === true;
  const { locale } = useLocale();
  const [offers, setOffers] = useState<HostCommandOffer[]>([]);
  const [dismissed, setDismissed] = useState(() => readDismissedHostNotices(localStorage));

  useEffect(() => {
    if (!isAdmin) {
      setOffers([]);
      return;
    }
    let cancelled = false;
    void api
      .getHostCommands()
      .then((res) => {
        if (!cancelled) setOffers(res.offers ?? []);
      })
      .catch(() => {
        // An older server without the route, or no host: nothing to suggest.
      });
    return () => {
      cancelled = true;
    };
  }, [isAdmin]);

  const picked = pickHostNotice(offers, dismissed);
  if (picked === null) return null;
  const { offer, notice } = picked;
  const label = hostCommandActions([offer], locale)[0]?.action.label() ?? offer.label;
  const close = () => {
    dismissHostNotice(localStorage, offer.command, notice);
    setDismissed(readDismissedHostNotices(localStorage));
  };
  return (
    <AlertBanner variant="warning" data-banner>
      <TriangleAlertIcon />
      <AlertDescription className="flex flex-wrap items-center gap-x-3">
        {locale === "zh" ? notice.textZh : notice.text}
        <Button
          variant="link"
          size="sm"
          className="h-auto p-0"
          onClick={() => {
            // The host answers with its own UI (the administrator prompt, then a result dialog);
            // the banner has done its job either way. Not remembered as a dismissal: a cancelled
            // prompt is recorded by the shell, which then stops suggesting it.
            setOffers((list) => list.filter((o) => o.command !== offer.command));
            void api.runHostCommand(offer.command).catch((err: unknown) => toastApiError(err));
          }}
        >
          {label}
        </Button>
      </AlertDescription>
      <AlertAction>
        <Button variant="ghost" size="icon-xs" aria-label={S.common.close} onClick={close}>
          <XIcon />
        </Button>
      </AlertAction>
    </AlertBanner>
  );
}
