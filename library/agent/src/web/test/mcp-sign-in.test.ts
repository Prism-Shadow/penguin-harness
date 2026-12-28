// @vitest-environment jsdom
/**
 * An Agent's sign-in to a remote MCP server, from the servers table (web/agents/mcp-sign-in-*).
 *
 * - The owner of a Project sees Sign in on a server that wants one; the dialog names the host that
 *   asks for the approval before any page opens, says so when the server chose another one than its
 *   own, opens the page on the click, and reports the outcome the server answers.
 * - Where no browser can come back, and wherever the owner says it didn't, the pasted address
 *   finishes the sign-in; an address that isn't this sign-in's is said and can be corrected.
 * - An Agent on a connected machine asks that machine's server for a pasted sign-in.
 * - Signed in: the button opens who signed in and at which host, with Sign out; permissions that
 *   calls lacked are named and offered.
 * - A member sees the state and gets no button.
 * - A sign-in that can't start says why, and can be tried again; a client secret without its issuer
 *   names the line that is missing. A sign-in that is needed again says why.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement as h, useState } from "react";
import { en, setActiveStrings, zh } from "@prismshadow/penguin-web/internal";
import {
  McpSignInCell,
  useMcpSignIns,
} from "@prismshadow/penguin-library-agent/web/agents/mcp-sign-in-status";
import type { McpServerSignIn } from "@prismshadow/penguin-library-mcp/types";
import {
  apiError,
  json,
  stubFetch,
  type FakeFetch,
  type FetchRequest,
} from "@prismshadow/penguin-web/test-helpers/fetch";
import {
  button,
  click,
  dialogs,
  field,
  hasButton,
  mount,
  run,
  type,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";

const t = en.mcpAuth;
const BASE = "/api/projects/p1/agents/a1/mcp-oauth";
const STARTED = {
  flowId: "f1",
  authorizeUrl: "https://login.example/authorize?state=s",
  mode: "callback",
  authorizationHost: "login.example",
  serverHost: "mcp.example",
  redirectUri: "http://localhost:7364/api/mcp-oauth/callback",
  scopes: ["mail.read"],
  expiresAt: "2026-12-28T12:10:00.000Z",
};

let server: FakeFetch;
/** Whether the server is reached on demand. */
let onDemand = false;
let state: McpServerSignIn;
/** Answers in place of the usual ones. */
let answer: (request: FetchRequest) => Response | undefined;
let opened: string[];

beforeAll(() => setActiveStrings(en));
afterAll(() => setActiveStrings(zh));
beforeEach(() => {
  state = { name: "mail", state: "sign_in" };
  answer = () => undefined;
  opened = [];
  vi.stubGlobal("open", (url: string) => void opened.push(url));
  server = stubFetch((request) => {
    const special = answer(request);
    if (special !== undefined) return special;
    if (request.path === BASE) return json({ servers: [state] });
    if (request.path.endsWith("/start")) return json(STARTED);
    if (request.method === "DELETE") return json({ signedOut: true });
    return json({ status: "pending", server: "mail" });
  });
});
afterEach(async () => {
  await unmountAll();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function Row({ isOwner, machineId }: { isOwner: boolean; machineId: string | null }) {
  const signIns = useMcpSignIns("p1", "a1", machineId);
  const [at] = useState({ projectId: "p1", agentId: "a1", machineId, isOwner });
  const mail = signIns.of("mail");
  return mail === undefined
    ? null
    : h(McpSignInCell, { ...at, server: mail, onDemand, onChanged: signIns.reload });
}

async function show(isOwner = true, machineId: string | null = null): Promise<HTMLElement> {
  const { container } = await mount(h(Row, { isOwner, machineId }));
  await waitFor(() => container.textContent !== "");
  return container;
}
const dialogText = () => dialogs()[0]?.textContent ?? "";
const sent = (path: string) => server.requests.filter((r) => r.path === `${BASE}${path}`);

describe("signing in", () => {
  it("names the host first, opens the page on the click, and reports the outcome", async () => {
    const row = await show();
    await click(button(t.signIn));
    await waitFor(() => dialogText().includes("login.example"));
    expect(dialogText()).toContain("mcp.example");
    expect(dialogText()).toContain(t.chosenByServer);
    expect(dialogText()).toContain("mail.read");
    expect(opened).toEqual([]);
    state = { name: "mail", state: "connected" };
    answer = (r) =>
      r.path.endsWith("/flows/f1") ? json({ status: "done", server: "mail" }) : undefined;
    // The wait between two questions passes at once.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }).setTimerTickMode("nextTimerAsync");
    await click(button(t.openPage));
    expect(opened).toEqual([STARTED.authorizeUrl]);
    await run(() => vi.advanceTimersByTimeAsync(2_000));
    await waitFor(() => dialogText().includes(t.done("mail")));
    await waitFor(() => row.textContent!.includes(t.signedIn));
  });

  it("says when a running conversation can use an on-demand server", async () => {
    onDemand = true;
    try {
      await show();
      await click(button(t.signIn));
      await waitFor(() => dialogText().includes("login.example"));
      answer = (r) =>
        r.path.endsWith("/flows/f1") ? json({ status: "done", server: "mail" }) : undefined;
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }).setTimerTickMode(
        "nextTimerAsync",
      );
      await click(button(t.openPage));
      await run(() => vi.advanceTimersByTimeAsync(2_000));
      await waitFor(() => dialogText().includes(t.doneOnDemand("mail")));
      expect(dialogText()).not.toContain(t.done("mail"));
    } finally {
      onDemand = false;
    }
  });

  it("takes the pasted address when the browser didn't come back, and says when it is another", async () => {
    await show();
    await click(button(t.signIn));
    await waitFor(() => dialogText().includes("login.example"));
    await click(button(t.openPage));
    await click(button(t.pasteInstead));
    let wrong = true;
    answer = (r) => {
      if (!r.path.endsWith("/paste")) return undefined;
      return wrong
        ? apiError(400, "mcp_oauth_wrong_address")
        : json({ status: "done", server: "mail" });
    };
    await type(field(t.addressLabel), "https://elsewhere.example/");
    await click(button(t.finish));
    await waitFor(() => dialogText().includes(t.wrongAddress));
    wrong = false;
    await type(field(t.addressLabel), `${STARTED.redirectUri}?code=c&state=s`);
    await click(button(t.finish));
    await waitFor(() => dialogText().includes(t.done("mail")));
    expect(sent("/flows/f1/paste").at(-1)!.body).toEqual({
      url: `${STARTED.redirectUri}?code=c&state=s`,
    });
  });

  it("on a machine the machine's server is asked, for a pasted sign-in", async () => {
    await show(true, "m1");
    await click(button(t.signIn));
    await waitFor(() => sent("/servers/mail/start").length === 1);
    expect(sent("/servers/mail/start")[0]).toMatchObject({
      machine: "m1",
      body: { mode: "manual" },
    });
  });

  it("a server that approves on its own host has chosen nobody else", async () => {
    answer = (r) =>
      r.path.endsWith("/start") ? json({ ...STARTED, serverHost: "login.example" }) : undefined;
    await show();
    await click(button(t.signIn));
    await waitFor(() => dialogText().includes("login.example"));
    expect(dialogText()).not.toContain(t.chosenByServer);
  });

  it("a client secret without its issuer names the line to add", async () => {
    answer = (r) =>
      r.path.endsWith("/start")
        ? json(
            {
              error: {
                code: "mcp_oauth_issuer_needed",
                message: "…",
                details: { issuer: "https://login.example" },
              },
            },
            422,
          )
        : undefined;
    await show();
    await click(button(t.signIn));
    await waitFor(() => dialogText().includes(t.errors.issuer_needed));
    expect(dialogText()).toContain("issuer: https://login.example");
  });

  it("a server at a plain http address is told to use https, with nothing to report", async () => {
    answer = (r) =>
      r.path.endsWith("/start") ? apiError(422, "mcp_oauth_https_needed") : undefined;
    await show();
    await click(button(t.signIn));
    await waitFor(() => dialogText().includes(t.errors.https_needed));
  });

  it("says why a new sign-in is needed", async () => {
    state = { name: "mail", state: "sign_in_again" };
    await show();
    await click(button(t.signInAgain));
    expect(dialogText()).toContain(t.accessEnded);
  });

  it("says why it can't start, and starts again", async () => {
    answer = (r) => (r.path.endsWith("/start") ? apiError(422, "mcp_oauth_no_pkce") : undefined);
    await show();
    await click(button(t.signIn));
    await waitFor(() => dialogText().includes(t.errors.no_pkce));
    answer = () => undefined;
    await click(button(t.retry));
    await waitFor(() => dialogText().includes("login.example"));
  });
});

describe("a signed-in server", () => {
  const account = {
    issuerHost: "login.example",
    scopes: ["mail.read"],
    signedInBy: "ada",
    signedInAt: "2026-12-28T12:00:00.000Z",
  };

  it("says who signed in and at which host, and signs out", async () => {
    state = { name: "mail", state: "connected", account };
    await show();
    await click(button(t.signedIn));
    expect(dialogText()).toContain(t.penguinUser("ada"));
    expect(dialogText()).toContain(t.accountUnknown);
    expect(dialogText()).toContain("login.example");
    await click(button(t.signOut));
    await waitFor(() => dialogs().length === 0);
    expect(sent("/servers/mail").map((r) => r.method)).toEqual(["DELETE"]);
  });

  it("offers the access that calls lacked", async () => {
    state = { name: "mail", state: "connected", account, wantedScopes: ["mail.send"] };
    await show();
    await click(button(t.grantMoreShort));
    expect(dialogText()).toContain("mail.send");
  });

  it("a member sees the state without a button", async () => {
    state = { name: "mail", state: "sign_in_again", account };
    const row = await show(false);
    expect(row.textContent).toBe(t.needsSignIn);
    expect(hasButton(t.signInAgain)).toBe(false);
  });
});
