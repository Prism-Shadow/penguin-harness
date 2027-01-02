// @vitest-environment jsdom
/**
 * An Agent's sign-in to a remote MCP server, from the servers table (web/agents/mcp-sign-in.tsx).
 *
 * - The owner of a Project sees Sign in on a server that wants one; the dialog names the host that
 *   asks for the approval before any page opens, says so when the server chose another one than its
 *   own, opens the page on the click, and reports the outcome the server answers.
 * - Where no browser can come back, and wherever the owner says it didn't, the pasted address
 *   finishes the sign-in; an address that isn't this sign-in's is said and can be corrected.
 * - An Agent on a connected machine asks that machine's server. There, and where the browser is
 *   sent to another origin than the page's, the address is asked for at once.
 * - Signed in: the button opens who signed in and at which host, with Sign out; permissions that
 *   calls lacked are named and offered.
 * - A member sees the state and gets no button.
 * - A sign-in that can't start says why and what to enter where, and can be tried again.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { en, setActiveStrings, zh } from "@prismshadow/penguin-web/internal";
import {
  McpSignIn,
  useMcpSignIns,
} from "@prismshadow/penguin-library-agent/web/agents/mcp-sign-in";
import type { McpServerSignIn } from "@prismshadow/penguin-library-mcp/types";
import {
  apiError,
  json,
  stubFetch,
  type FakeFetch,
  type FetchRequest,
} from "@prismshadow/penguin-web/test-helpers/fetch";
import { buttonIn, topDialog } from "@prismshadow/penguin-web/test-helpers/agent-app";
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
  authorizeUrl: `https://login.example/authorize?state=s&redirect_uri=${encodeURIComponent(
    `${window.location.origin}/api/mcp-oauth/callback`,
  )}`,
  authorizationHost: "login.example",
  serverHost: "mcp.example",
  chosenByServer: true,
  scopes: ["mail.read"],
};

const BACK = "http://127.0.0.1:7364/api/mcp-oauth/callback?code=c&state=s";

let server: FakeFetch;
let state: McpServerSignIn;
/** Answers in place of the usual ones. */
let answer: (request: FetchRequest) => Response | undefined;
let opened: string[];

beforeAll(() => setActiveStrings(en));
afterAll(() => setActiveStrings(zh));
beforeEach(() => {
  state = { name: "mail", signedIn: false };
  answer = () => undefined;
  opened = [];
  vi.stubGlobal("open", (url: string) => void opened.push(url));
  server = stubFetch((request) => {
    const special = answer(request);
    if (special !== undefined) return special;
    if (request.path === BASE) return json({ servers: [state] });
    if (request.path.endsWith("/start")) return json(STARTED);
    if (request.method === "DELETE") return new Response(null, { status: 204 });
    return json({ status: "pending" });
  });
});
afterEach(async () => {
  await unmountAll();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function Row({ isOwner, machineId }: { isOwner: boolean; machineId: string | null }) {
  const agent = { projectId: "p1", agentId: "a1", machineId };
  const { servers, reload } = useMcpSignIns(agent);
  const mail = servers.get("mail");
  return mail === undefined
    ? null
    : h(McpSignIn, { ...agent, isOwner, server: mail, onChanged: reload });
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
    state = { name: "mail", signedIn: true };
    answer = (r) => (r.path.endsWith("/flows/f1") ? json({ status: "done" }) : undefined);
    // The wait between two questions passes at once.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }).setTimerTickMode("nextTimerAsync");
    await click(buttonIn(topDialog(), t.signIn));
    expect(opened).toEqual([STARTED.authorizeUrl]);
    await run(() => vi.advanceTimersByTimeAsync(2_000));
    await waitFor(() => dialogText().includes(t.done("mail")));
    await waitFor(() => row.textContent!.includes(t.signedIn));
    expect(dialogText()).toContain(t.title("mail"));
  });

  it("shows a sign-in that ended with the dialog closed, once the person is back", async () => {
    const row = await show();
    await click(button(t.signIn));
    await waitFor(() => dialogText().includes("login.example"));
    await click(buttonIn(topDialog(), t.signIn));
    await click(buttonIn(topDialog(), en.common.cancel));
    state = { name: "mail", signedIn: true };
    window.dispatchEvent(new Event("focus"));
    await waitFor(() => row.textContent!.includes(t.signedIn));
  });

  it("takes the pasted address when the browser didn't come back, and says when it is another", async () => {
    await show();
    await click(button(t.signIn));
    await waitFor(() => dialogText().includes("login.example"));
    await click(buttonIn(topDialog(), t.signIn));
    await click(button(t.pasteInstead));
    let wrong = true;
    answer = (r) => {
      if (!r.path.endsWith("/paste")) return undefined;
      return wrong ? apiError(400, "mcp_oauth_wrong_address") : json({ status: "done" });
    };
    await type(field(t.addressLabel), "https://elsewhere.example/");
    await click(button(t.finish));
    await waitFor(() => dialogText().includes(t.wrongAddress));
    wrong = false;
    await type(field(t.addressLabel), BACK);
    await click(button(t.finish));
    await waitFor(() => dialogText().includes(t.done("mail")));
    expect(sent("/flows/f1/paste").at(-1)!.body).toEqual({
      url: BACK,
    });
  });

  it.each([
    ["a connected machine", "m1", STARTED.authorizeUrl],
    ["another origin", null, "https://login.example/a?redirect_uri=http://127.0.0.1:1/callback"],
  ])("asks for the address at once for %s", async (_name, machine, authorizeUrl) => {
    answer = (r) => (r.path.endsWith("/start") ? json({ ...STARTED, authorizeUrl }) : undefined);
    await show(true, machine);
    await click(button(t.signIn));
    await waitFor(() => dialogText().includes("login.example"));
    expect(sent("/servers/mail/start")[0]!.machine ?? null).toBe(machine);
    await click(buttonIn(topDialog(), t.signIn));
    expect(field(t.addressLabel)).toBeDefined();
  });

  it("doesn't put a host on the server that the entry names, or that is the server's own", async () => {
    answer = (r) =>
      r.path.endsWith("/start") ? json({ ...STARTED, chosenByServer: false }) : undefined;
    await show();
    await click(button(t.signIn));
    await waitFor(() => dialogText().includes("login.example"));
    expect(dialogText()).not.toContain(t.chosenByServer);
  });

  it("says why it can't start and what the person needs, and starts again", async () => {
    const details = { value: "https://login.example/" };
    const error = { code: "mcp_oauth_issuer_needed", message: "…", details };
    answer = (r) => (r.path.endsWith("/start") ? json({ error }, 422) : undefined);
    await show();
    await click(button(t.signIn));
    await waitFor(() => dialogText().includes(t.errors.issuer_needed));
    expect(dialogText()).toContain(details.value);
    answer = () => undefined;
    await click(button(t.retry));
    await waitFor(() => dialogText().includes("mail.read"));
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
    state = { name: "mail", signedIn: true, account };
    await show();
    await click(button(t.signedIn));
    expect(dialogText()).toContain(t.penguinUser("ada"));
    expect(dialogText()).toContain("login.example");
    await click(button(t.signOut));
    await waitFor(() => dialogs().length === 0);
    expect(sent("/servers/mail").map((r) => r.method)).toEqual(["DELETE"]);
  });

  it("that has ended can be signed out of as well", async () => {
    state = { name: "mail", signedIn: false, account };
    await show();
    await click(button(t.signIn));
    await waitFor(() => dialogText().includes(t.accessEnded));
    await click(button(t.signOut));
    await waitFor(() => dialogs().length === 0);
    expect(sent("/servers/mail").map((r) => r.method)).toEqual(["DELETE"]);
  });

  it("offers the access that calls lacked", async () => {
    state = { name: "mail", signedIn: true, account, missingScopes: ["mail.send"] };
    await show();
    await click(button(t.grantMore));
    expect(dialogText()).toContain("mail.send");
    await click(buttonIn(topDialog(), t.grantMore));
    await waitFor(() => sent("/servers/mail/start").length === 1);
  });

  it("a member sees the state without a button", async () => {
    state = { name: "mail", signedIn: false, account };
    const row = await show(false);
    expect(row.textContent).toBe(t.needsSignIn);
    expect(hasButton(t.signIn)).toBe(false);
  });
});
