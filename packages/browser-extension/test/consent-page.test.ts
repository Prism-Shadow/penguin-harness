/**
 * The cookie access an import needs, which the extension asks Chrome for only when the user
 * allows an import (src/cookie-access.ts, pages/consent.tsx). The consent page runs from its real
 * HTML against the worker's own CookieExport; Chrome's permissions follow the real manifest.
 *
 * - Given a fresh install, the extension holds no site access and no cookie access, so Chrome
 *   has nothing broad to ask for at install.
 * - Given no access yet, Allow asks Chrome for the cookies API and every site from that click,
 *   and once Chrome grants it the server gets the cookies.
 * - Given the user declines Chrome's request, the import is refused `import_declined`, no cookie
 *   is read, and the page says Chrome gave no access.
 * - Given the access was granted at an earlier import, Allow hands the cookies over without
 *   asking Chrome again.
 * - Given Deny, Chrome is never asked and nothing is sent, also when an earlier import was granted
 *   the access.
 * - Given the cookies API without every site's access, the read is refused rather than answered
 *   with the few cookies Chrome would show.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { COOKIE_ACCESS, readAllCookies } from "../src/cookie-access.js";
import { CookieExport } from "../src/cookie-export.js";
import { stringsFor } from "../src/strings.js";
import { installChrome, type FakeChrome } from "./helpers/chrome.js";
import { openPage, settled, type FakePage } from "./helpers/dom.js";

const ORIGIN = "http://127.0.0.1:4317";
/** The page's copy: these tests open it in an English Chrome. */
const copy = stringsFor("en");

let fake: FakeChrome;
let worker: CookieExport;
let pages: string[];

function cookie(domain: string, name: string): chrome.cookies.Cookie {
  return {
    domain,
    hostOnly: false,
    httpOnly: true,
    name,
    path: "/",
    sameSite: "lax",
    secure: true,
    session: true,
    storeId: "0",
    value: "v",
  } as chrome.cookies.Cookie;
}

beforeEach(() => {
  fake = installChrome();
  fake.cookieJar = [cookie(".amazon.com", "session-id"), cookie(".github.com", "user_session")];
  pages = [];
  let nextTab = 40;
  // The worker as background.ts builds it: the consent page opens per request, and the read is
  // the real one, against Chrome's permissions.
  worker = new CookieExport({
    openPage: async (id) => {
      pages.push(id);
      return nextTab++;
    },
    closePage: async () => {},
    readAll: readAllCookies,
  });
  fake.onPageMessage = (message) => {
    const m = message as { type: string; id: string; allow?: boolean };
    if (m.type === "consent") return { ok: true, request: worker.request(m.id) };
    if (m.type === "consent-answer") worker.answer(m.id, m.allow === true);
    return { ok: true };
  };
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A server's `read-cookies`, and the consent page it opens in Chrome. */
async function startImport(): Promise<{ reading: Promise<unknown>; page: FakePage }> {
  const reading = worker.read(ORIGIN);
  reading.catch(() => {});
  await settled();
  const page = await openPage("consent", { search: `?id=${encodeURIComponent(pages[0]!)}` });
  return { reading, page };
}

const answer = (page: FakePage, button: "allow" | "deny") =>
  page.press(button === "allow" ? copy.consentAllow : copy.consentDeny);

describe("cookie access, asked for only by an import the user allows", () => {
  it("holds no site access and no cookie access once installed", async () => {
    expect(await chrome.permissions.contains({ origins: ["https://example.com/*"] })).toBe(false);
    expect(await chrome.permissions.contains({ permissions: ["cookies"] })).toBe(false);
    expect(chrome.cookies).toBeUndefined();
  });

  it("pushes neither answer, and Enter alone answers nothing", async () => {
    const { page } = await startImport();
    const [allow, deny] = [page.control(copy.consentAllow), page.control(copy.consentDeny)];
    expect(allow.className).toBe(deny.className);
    expect(deny.ownerDocument.activeElement?.textContent).toBe(copy.consentTitle);
  });

  it("asks Chrome for the access from the Allow click, then hands the cookies over", async () => {
    const { reading, page } = await startImport();
    expect(page.text()).toContain(ORIGIN);
    expect(fake.prompts).toEqual([]);

    await answer(page, "allow");
    expect(fake.prompts).toEqual([COOKIE_ACCESS]);
    const { cookies } = (await reading) as { cookies: { name: string }[] };
    expect(cookies.map((c) => c.name)).toEqual(["session-id", "user_session"]);
    expect(page.text()).toContain(copy.consentAllowed);
  });

  it("refuses the import and reads nothing when the user declines Chrome's request", async () => {
    fake.promptAnswer = "decline";
    const { reading, page } = await startImport();

    await answer(page, "allow");
    await expect(reading).rejects.toThrow("import_declined");
    expect(fake.prompts).toHaveLength(1);
    expect(fake.cookieReads).toBe(0);
    expect(page.text()).toContain(copy.consentNoAccess);
    expect(page.has(copy.consentAllow)).toBe(false);
  });

  it("does not ask Chrome again once an earlier import was granted the access", async () => {
    const first = await startImport();
    await answer(first.page, "allow");
    await first.reading;
    pages.length = 0;

    const second = await startImport();
    await answer(second.page, "allow");
    expect(((await second.reading) as { cookies: unknown[] }).cookies).toHaveLength(2);
    expect(fake.prompts).toHaveLength(1);
  });

  it("never asks Chrome when the user denies", async () => {
    const { reading, page } = await startImport();
    await answer(page, "deny");
    await expect(reading).rejects.toThrow("import_declined");
    expect(fake.prompts).toEqual([]);
    expect(page.text()).toContain(copy.consentDenied);
  });

  it("sends nothing on Deny when an earlier import was granted the access", async () => {
    for (const each of COOKIE_ACCESS.permissions) fake.granted.permissions.add(each);
    for (const each of COOKIE_ACCESS.origins) fake.granted.origins.add(each);
    const { reading, page } = await startImport();
    await answer(page, "deny");
    await expect(reading).rejects.toThrow("import_declined");
    expect(fake.cookieReads).toBe(0);
  });

  it("refuses a read with the cookies API but without every site's access", async () => {
    fake.granted.permissions.add("cookies");
    fake.granted.origins.add("https://amazon.com/*");
    const reading = worker.read(ORIGIN);
    await settled();
    worker.answer(pages[0]!, true);
    await expect(reading).rejects.toThrow("import_declined");
    expect(fake.cookieReads).toBe(0);
  });
});
