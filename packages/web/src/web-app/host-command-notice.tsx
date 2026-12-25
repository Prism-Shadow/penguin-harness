/**
 * The host's suggestion, in the strip over every page (page-strip.tsx): the desktop shell's
 * `penguin` install when a launch found it needs administrator permission. The shell never prompts
 * at launch; this notice's button runs the same host command as the application menu item, and the
 * administrator prompt appears only then. It is asked for once the page is on screen, so it comes
 * later and must move nothing; it waits while the strip says something that is broken.
 *
 * Admins only, like every host command (`GET /api/command` answers 403 to anyone else). The words
 * are the host's (`HostCommandOffer.notice`); the button keeps the page's own label for a command
 * it knows, the palette's rule. A window too narrow for the words cuts them, and the "?" has them
 * whole. Read once per page load: the shell re-announces after every attempt, and a page that
 * loaded first sees the notice next time.
 */
import { useEffect, useState } from "react";
import type { HostCommandOffer } from "@prismshadow/penguin-server/api";
import { AlertTitle, Button, InfoPopover } from "@prismshadow/penguin-kit";
import { TriangleAlertIcon, XIcon } from "lucide-react";
import * as api from "../api/endpoints";
import { dismissHostNotice, pickHostNotice, readDismissedHostNotices } from "../lib/host-notice";
import { useServerReach } from "../lib/server-reach";
import { toastApiError } from "../lib/toast-api-error";
import { hostCommandActions } from "../rescue/palette";
import { S } from "../lib/strings";
import { useAuth } from "../state/auth";
import { useLocale } from "../state/locale";
import { useProject } from "../state/project";
import { PageStrip } from "./page-strip";

export function HostCommandNotice() {
  const { user } = useAuth();
  const isAdmin = user?.isAdmin === true;
  const { locale } = useLocale();
  const { currentProject } = useProject();
  const reach = useServerReach();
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
  const free = reach === "here" && currentProject?.configFault === undefined;
  const action = picked && hostCommandActions([picked.offer], locale)[0]?.action;
  const words = picked && (locale === "zh" ? picked.notice.textZh : picked.notice.text);
  return (
    <PageStrip show={picked !== null && free} variant="warning" data-host-notice="">
      {picked !== null && words !== null && (
        <>
          <TriangleAlertIcon className="shrink-0" />
          <AlertTitle className="truncate">{words}</AlertTitle>
          <InfoPopover subject={words} side="bottom" align="start">
            {words}
          </InfoPopover>
          <Button
            type="button"
            variant="link"
            size="xs"
            className="ms-auto"
            onClick={() => {
              // The host answers with its own UI (the administrator prompt, then a result dialog);
              // the notice has done its job either way. Not remembered as a dismissal: a cancelled
              // prompt is recorded by the shell, which then stops suggesting it.
              setOffers((list) => list.filter((o) => o.command !== picked.offer.command));
              void api
                .runHostCommand(picked.offer.command)
                .catch((err: unknown) => toastApiError(err));
            }}
          >
            {action?.short?.() ?? action?.label() ?? picked.offer.label}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={S.common.close}
            onClick={() => {
              dismissHostNotice(localStorage, picked.offer.command, picked.notice);
              setDismissed(readDismissedHostNotices(localStorage));
            }}
          >
            <XIcon />
          </Button>
        </>
      )}
    </PageStrip>
  );
}
