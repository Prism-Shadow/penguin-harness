/**
 * The consent page a server's `read-cookies` opens: which server asks for this Chrome profile's
 * cookies, what handing them over means, and Allow or Deny. The worker holds the question
 * (cookie-export.ts); the page shows it and sends the answer, and the worker then closes the tab.
 * Allow first has Chrome grant the cookie access the import needs (cookie-access.ts), from that
 * click; if Chrome does not, the answer is a refusal and the page says why. A page whose question
 * is gone — answered, timed out, or the worker restarted — says so and offers nothing to press.
 */
import { requestCookieAccess } from "../src/cookie-access.js";
import type { ConsentRequest } from "../src/cookie-export.js";
import { stringsFor, type Strings } from "../src/strings.js";
import { followPreferences, setText } from "./view.js";

const id = new URLSearchParams(location.search).get("id") ?? "";
let strings: Strings = stringsFor("en");
/** Undefined until the worker answers; null when there is no open question. */
let request: ConsentRequest | null | undefined;
/** How the question was answered; `no-access` is an Allow that Chrome's access did not follow. */
let answered: "allowed" | "denied" | "no-access" | null = null;

const allow = document.getElementById("allow") as HTMLButtonElement;
const deny = document.getElementById("deny") as HTMLButtonElement;

function render(): void {
  document.title = strings.consentTitle;
  setText("heading", strings.appName);
  setText("title", strings.consentTitle);
  const open = request !== undefined && request !== null && answered === null;
  setText("body", request ? strings.consentBody(request.origin) : "");
  setText("caution", open ? strings.consentCaution : "");
  setText("allow", strings.consentAllow);
  setText("deny", strings.consentDeny);
  allow.hidden = !open;
  deny.hidden = !open;
  setText(
    "outcome",
    answered === "allowed"
      ? strings.consentAllowed
      : answered === "denied"
        ? strings.consentDenied
        : answered === "no-access"
          ? strings.consentNoAccess
          : request === null
            ? strings.consentGone
            : "",
  );
}

async function send(allowed: boolean): Promise<void> {
  await chrome.runtime.sendMessage({ type: "consent-answer", id, allow: allowed });
}

/** Allow: Chrome's access is requested before anything awaits, while the click still counts. */
async function allowImport(): Promise<void> {
  allow.disabled = true;
  deny.disabled = true;
  const granted = await requestCookieAccess();
  await send(granted);
  answered = granted ? "allowed" : "no-access";
  render();
}

async function denyImport(): Promise<void> {
  allow.disabled = true;
  deny.disabled = true;
  await send(false);
  answered = "denied";
  render();
}

allow.addEventListener("click", () => void allowImport());
deny.addEventListener("click", () => void denyImport());

void chrome.runtime
  .sendMessage({ type: "consent", id })
  .then((reply: { ok?: boolean; request?: ConsentRequest | null } | undefined) => {
    request = reply?.request ?? null;
    render();
  })
  .catch(() => {
    request = null;
    render();
  });

followPreferences((next) => {
  strings = next;
  render();
});
