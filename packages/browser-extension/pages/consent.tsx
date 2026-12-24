/**
 * The consent page a server's `read-cookies` opens: which server asks for this Chrome profile's
 * cookies, what handing them over means, and Allow or Deny. The worker holds the question
 * (cookie-export.ts); the page shows it and sends the answer, and the worker then closes the tab.
 * Allow first has Chrome grant the cookie access the import needs (cookie-access.ts), from that
 * click; if Chrome does not, the answer is a refusal and the page says why. A page whose question
 * is gone (answered, timed out, or the worker restarted) says so and offers nothing to press.
 */
import { Button, Heading, StatusIcon, Text, type RunStatus } from "@prismshadow/penguin-kit";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { requestCookieAccess } from "../src/cookie-access.js";
import type { ConsentRequest } from "../src/cookie-export.js";
import type { Strings } from "../src/strings.js";
import { openPage, useStrings } from "./page.js";

const id = new URLSearchParams(location.search).get("id") ?? "";

/** How it ended; `no-access` is an Allow that Chrome's access did not follow. */
type End = "allowed" | "denied" | "no-access" | "gone";

const ENDS: Record<End, { status: RunStatus; title: keyof Strings; text: keyof Strings }> = {
  allowed: { status: "success", title: "consentAllowedTitle", text: "consentAllowed" },
  denied: { status: "stopped", title: "consentDeniedTitle", text: "consentDenied" },
  "no-access": { status: "error", title: "consentDeniedTitle", text: "consentNoAccess" },
  gone: { status: "idle", title: "consentGoneTitle", text: "consentGone" },
};

function Consent() {
  const strings = useStrings();
  const [request, setRequest] = useState<ConsentRequest | null>(null);
  const [end, setEnd] = useState<End | null>(null);
  const [busy, setBusy] = useState(false);
  // The question has the focus when it opens, not an answer: Enter alone answers nothing.
  const question = useRef<HTMLHeadingElement>(null);
  useEffect(() => question.current?.focus(), [request]);
  useEffect(() => {
    document.title = strings.consentTitle;
  }, [strings]);
  useEffect(() => {
    void chrome.runtime
      .sendMessage({ type: "consent", id })
      .then((reply: { request?: ConsentRequest | null } | undefined) => {
        if (reply?.request) setRequest(reply.request);
        else setEnd("gone");
      })
      .catch(() => setEnd("gone"));
  }, []);

  const send = (allow: boolean) =>
    chrome.runtime.sendMessage({ type: "consent-answer", id, allow });
  /** Chrome's access is asked for before anything awaits, while the click still counts. */
  const allow = async () => {
    const asked = requestCookieAccess();
    setBusy(true);
    const granted = await asked;
    await send(granted);
    setEnd(granted ? "allowed" : "no-access");
  };
  const deny = async () => {
    setBusy(true);
    await send(false);
    setEnd("denied");
  };

  let content: ReactNode = null;
  if (end !== null)
    content = (
      <div role="status" id="outcome" className="flex gap-3">
        <StatusIcon status={ENDS[end].status} className="mt-0.5 size-5" />
        <div>
          <Heading level={5} render={<h1 />} aria-level={1}>
            {strings[ENDS[end].title] as string}
          </Heading>
          <Text variant="muted" className="mt-1">
            {strings[ENDS[end].text] as string}
          </Text>
        </div>
      </div>
    );
  else if (request !== null)
    content = (
      <>
        <Heading
          ref={question}
          tabIndex={-1}
          level={4}
          render={<h1 />}
          aria-level={1}
          className="outline-none"
        >
          {strings.consentTitle}
        </Heading>
        <p id="body" className="mt-3 text-sm wrap-anywhere">
          {strings.consentBody(request.origin)}
        </p>
        <Text variant="muted" className="mt-3">
          {strings.consentCaution}
        </Text>
        <div className="mt-6 flex flex-wrap gap-2">
          {/* Allowing gives sign-ins away: neither answer is pushed. */}
          <Button id="allow" variant="outline" disabled={busy} onClick={() => void allow()}>
            {strings.consentAllow}
          </Button>
          <Button id="deny" variant="outline" disabled={busy} onClick={() => void deny()}>
            {strings.consentDeny}
          </Button>
        </div>
      </>
    );
  return (
    <main className="mx-auto max-w-lg px-6 pt-24 pb-10">
      <p className="mb-8 flex items-center gap-2 text-sm font-medium">
        <img src="../icons/penguin-logo.svg" alt="" className="size-6" />
        {strings.appName}
      </p>
      {content}
    </main>
  );
}

openPage(<Consent />);
