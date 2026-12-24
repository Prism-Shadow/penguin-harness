/** @vitest-environment jsdom */
/**
 * The Support workbench's page, run from its own files on the kit's parts.
 *
 * - With no question it is the question box alone: no search, no filter; an example fills the box
 *   and sends nothing. Search and filter come with five questions.
 * - A row says what sets it apart: a new answer until it was opened, a failure's reason.
 * - A question asks only for its text, opens on its own, follows its Session title and counts down
 *   while waiting; an estimate that expires says the research goes on, never that it is done.
 * - A follow-up is sent once and its words leave the box only after the server took them; when the
 *   service is down they stay and a readable sentence says so, never a JSON parse error.
 * - An answer with more than one source lists them under it, a file by its path and lines.
 * - "[1](address)" is a numbered source that opens onto its link; the address is not in the prose.
 * - A question being researched is followed through the page SDK: the answer as it is written, the
 *   tool in use in plain words, a subagent's records ignored, Stop, and the answer fetched as soon
 *   as the task ends. Without a loadable SDK the page polls.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { act } from "react";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { json, stubFetch } from "./helpers/fetch";

const ui = path.resolve(__dirname, "../../../plugins/penguin-support/workbenches/support/ui");
const at = "2026-10-14T00:00:00Z";
const asked = (text: string) => ({ role: "user", text, at });
const ticket = {
  id: "one",
  title: "Opening the workbench",
  status: "answered",
  sessionId: "session-0",
  createdAt: at,
  updatedAt: at,
  messages: [
    asked("How do I open it?"),
    { role: "assistant", text: "Open its tab.[1](https://penguin.ooo/docs/chat)", at },
  ],
  error: null,
};
const researching = {
  ...ticket,
  id: "live",
  title: "Where is the Support tab?",
  status: "running",
  sessionId: "session-1",
  messages: [asked("Where is the Support tab?")],
};

const copies: string[] = [];
let page: { root: { unmount: () => void } } | null = null;

// The kit is large: its first load is not the first test's to wait for.
beforeAll(() => import("@prismshadow/penguin-kit"), 120_000);
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  vi.setSystemTime(new Date(at));
  document.documentElement.lang = "en";
  document.body.innerHTML = '<div id="root"></div>';
  history.replaceState(null, "", "#/");
});
afterEach(async () => {
  await act(async () => page?.root.unmount());
  page = null;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
afterAll(() => Promise.all(copies.map((dir) => fs.rm(dir, { recursive: true, force: true }))));

const settle = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));

/** Runs a copy of the page beside an `sdk/workbench.js` of the test's own, as the server serves it. */
async function load(sdk = 'throw new Error("no such file");') {
  // Inside the workspace (in git-ignored test output): Vite loads no module from outside it.
  const scratch = path.resolve(__dirname, "../test-results");
  await fs.mkdir(scratch, { recursive: true });
  const dir = await fs.mkdtemp(path.join(scratch, "support-ui-"));
  copies.push(dir);
  await fs.cp(ui, path.join(dir, "ui"), { recursive: true });
  await fs.mkdir(path.join(dir, "sdk"));
  await fs.writeFile(path.join(dir, "sdk/workbench.js"), sdk);
  await act(async () => {
    page = await import(/* @vite-ignore */ path.join(dir, "ui/app.tsx"));
  });
  await settle();
}

const text = () => document.body.textContent!;
const button = (name: string | RegExp) => {
  const found = [...document.querySelectorAll<HTMLButtonElement>("button")].find((el) => {
    const said = el.getAttribute("aria-label") ?? el.textContent!;
    return typeof name === "string" ? said === name : name.test(said);
  });
  if (!found) throw new Error(`no button ${name} in: ${text()}`);
  return found;
};
const press = (name: string | RegExp) => act(async () => button(name).click());
const rows = () => [...document.querySelectorAll('[role="listitem"]')].map((el) => el.textContent!);
const box = () => document.querySelector("textarea")!;
const type = (field: HTMLTextAreaElement | HTMLInputElement, value: string) =>
  act(async () => {
    const proto = Object.getPrototypeOf(field);
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
const submit = () =>
  act(async () => {
    box().form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });

it("is the question box alone while there is no question; an example fills it and sends nothing", async () => {
  const { requests } = stubFetch(() => json({ tickets: [] }));
  await load();
  expect(text()).toContain("What would you like to know about PenguinHarness?");
  expect(document.querySelector('input:not([type="file"]), select, [role="combobox"]')).toBeNull();
  await press("How do I add my own model?");
  expect(box().value).toBe("How do I add my own model?");
  expect(requests.every(({ method }) => method === "GET")).toBe(true);
});

it("searches titles and answers from five questions on, and leads back from no match", async () => {
  const many = ["Tide", "Buoy", "Lamp", "Quay", "Reef"].map((title, i) => ({
    ...ticket,
    id: `t${i}`,
    title,
  }));
  let tickets = many.slice(0, 4);
  stubFetch(() => json({ tickets }));
  await load();
  const field = () =>
    document.querySelector<HTMLInputElement>('input[aria-label="Search questions"]');
  expect(rows()).toHaveLength(4);
  expect(field()).toBeNull();
  tickets = many;
  await settle(5000);
  await type(field()!, "lamp");
  expect(text()).toContain("1 of 5 questions");
  expect(rows()).toHaveLength(1);
  await type(field()!, "nowhere");
  expect(text()).toContain("No questions match “nowhere”");
  await press("Show all questions");
  expect(rows()).toHaveLength(5);
});

it("calls an answer new until it was opened, and says why a question has none", async () => {
  let tickets: Record<string, unknown>[] = [
    { ...ticket, unread: true },
    { ...ticket, id: "two", title: "Big files", status: "failed", error: "The model is busy." },
  ];
  const { requests } = stubFetch((req) => {
    if (req.method === "GET") return json({ tickets });
    tickets = [ticket, tickets[1]!];
    return json(ticket);
  });
  await load();
  expect(rows()[0]).toContain("New answer");
  expect(rows()[0]).toContain("Open its tab.");
  expect(rows()[1]).toContain("No answer");
  expect(rows()[1]).toContain("The model is busy.");
  await press(/^Opening the workbench/);
  await settle();
  expect(requests.filter(({ method }) => method === "POST").map(({ body }) => body)).toEqual([
    { action: "read" },
  ]);
  await press("All questions");
  expect(rows()[0]).not.toContain("New answer");
  expect(document.activeElement!.textContent).toContain("Opening the workbench");
});

it("submits a follow-up once and clears it only after success", async () => {
  let finish: (response: Response) => void = () => {};
  const { requests } = stubFetch((req) =>
    req.method === "POST"
      ? new Promise<Response>((resolve) => {
          finish = resolve;
        })
      : json({ tickets: [ticket] }),
  );
  await load();
  await press(/^Opening the workbench/);
  await type(box(), "One more question");
  await submit();
  await submit();
  expect(requests.filter(({ method }) => method === "POST").map(({ body }) => body)).toEqual([
    { text: "One more question" },
  ]);
  expect(box().readOnly).toBe(true);
  expect(box().value).toBe("One more question");
  await act(async () => finish(json({ ...ticket, status: "running" })));
  await settle();
  expect(box().value).toBe("");
});

it("draws a citation as a numbered source without its address in the prose", async () => {
  stubFetch(() => json({ tickets: [ticket] }));
  await load();
  await press(/^Opening the workbench/);
  expect(text()).toContain("Open its tab.");
  expect(text()).not.toContain("https://");
  await act(async () =>
    document.querySelector<HTMLElement>('[data-slot="citation-trigger"]')!.click(),
  );
  await settle(500);
  expect(document.querySelector('a[href="https://penguin.ooo/docs/chat"]')).not.toBeNull();
});

it("lists the sources under an answer that has more than one, each by its place", async () => {
  const answer =
    "Yes [1](https://penguin.ooo/docs/chat), see " +
    "[2](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/a.ts#L4-L9).";
  const messages = [ticket.messages[0], { role: "assistant", text: answer, at }];
  stubFetch(() => json({ tickets: [{ ...ticket, messages }] }));
  await load();
  await press(/^Opening the workbench/);
  await press("2 sources");
  await settle(500);
  const links = [...document.querySelectorAll<HTMLAnchorElement>("a[href]")];
  expect(links.map((link) => link.textContent)).toEqual([
    expect.stringContaining("1. docs/chat · penguin.ooo"),
    expect.stringContaining("2. packages/core/src/a.ts:4-9 · github.com"),
  ]);
  expect(links[1]!.href).toContain("a.ts#L4-L9");
});

it("asks only for a question, follows its title and keeps an honest waiting estimate", async () => {
  let current = { ...researching, title: "Session-generated title" };
  let sent = false;
  const { requests } = stubFetch((req) => {
    if (req.method === "GET") return json({ tickets: sent ? [current, ticket] : [ticket] });
    sent = true;
    return json(current);
  });
  await load();
  await press("New question");
  expect(document.activeElement).toBe(box());
  await type(box(), "Where is my workbench?");
  await submit();
  await settle();
  expect(requests.find(({ method }) => method === "POST")?.body).toEqual({
    text: "Where is my workbench?",
  });
  const title = () => document.querySelector("h1")!.textContent;
  expect(title()).toBe("Session-generated title");
  expect(text()).toContain("about 2 min");
  expect(text()).toContain("You can leave this page");
  await settle(61_000);
  expect(text()).toContain("01:01");
  expect(text()).toContain("about 1 min");
  await settle(60_000);
  expect(text()).toContain("Taking longer");
  expect(text()).not.toContain("about 1 min");
  current = { ...current, title: "Updated Session title", status: "answered" };
  await settle(5000);
  expect(title()).toBe("Updated Session title");
  expect(text()).not.toContain("Taking longer");
});

it("keeps the words when a proxy returns an empty 500, and says so in a sentence", async () => {
  stubFetch((req) =>
    req.method === "POST"
      ? new Response("", { status: 500, headers: { "content-type": "text/plain" } })
      : json({ tickets: [] }),
  );
  await load();
  await type(box(), "Please keep this question");
  await submit();
  await settle();
  expect(box().value).toBe("Please keep this question");
  expect(document.querySelector('[role="alert"]')!.textContent).toContain("HTTP 500");
  expect(text()).not.toContain("JSON");
  expect(button("Submit question").disabled).toBe(false);
});

it("keeps what was typed for each question on the way to the list and back", async () => {
  stubFetch(() => json({ tickets: [ticket] }));
  await load();
  await press(/^Opening the workbench/);
  await type(box(), "Unfinished");
  // Escape leaves typed words alone; with an empty box it goes back.
  const escape = () =>
    act(async () => {
      box().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
  await escape();
  expect(box().value).toBe("Unfinished");
  await press("All questions");
  await press(/^Opening the workbench/);
  expect(box().value).toBe("Unfinished");
  await type(box(), "");
  await escape();
  expect(rows()).toHaveLength(1);
});

it("follows a question being researched, stops it and shows the end at once", async () => {
  const listeners: Record<string, (value: unknown) => void> = {};
  const reader = {
    on: vi.fn((name: string, listener: (value: unknown) => void) => {
      listeners[name] = listener;
    }),
    close: vi.fn(),
  };
  const followSession = vi.fn((_sessionId: string, _options: unknown) => reader);
  const abortSession = vi.fn(async (_sessionId: string) => true);
  vi.stubGlobal("supportSdk", { followSession, abortSession });
  let current: Record<string, unknown> = researching;
  const { requests } = stubFetch(() => json({ tickets: [current] }));
  await load(
    "export const followSession = (...a) => globalThis.supportSdk.followSession(...a);\n" +
      "export const abortSession = (...a) => globalThis.supportSdk.abortSession(...a);\n",
  );
  await press(/^Where is the Support tab/);
  await vi.waitFor(() => expect(followSession).toHaveBeenCalledWith("session-1", { tailLimit: 1 }));
  const emit = (payload: Record<string, unknown>, origin?: string[]) =>
    listeners.event!({ record: { payload, ...(origin && { origin }) } });
  /** The page draws what it heard with the next frame. */
  const frame = () => settle(50);

  emit({ type: "task_begin" });
  emit({ type: "request_begin" });
  emit({ type: "tool_call", role: "assistant", name: "read_file", arguments: "{}" });
  await frame();
  expect(text()).toContain("Reading the documentation and code…");
  emit({ type: "request_begin" });
  emit({ type: "partial_text", role: "assistant", event_type: "start", text: "Open the " });
  emit({ type: "partial_text", role: "assistant", event_type: "start", text: "Ignore me" }, [
    "subagent",
  ]);
  emit({ type: "partial_text", role: "assistant", event_type: "delta", text: "**Support** tab." });
  await frame();
  expect(text()).toContain("Open the Support tab.");
  expect(text()).not.toContain("Ignore me");
  expect(text()).toContain("Writing the answer…");

  await press(/stop/i);
  expect(abortSession).toHaveBeenCalledWith("session-1");

  const before = requests.length;
  current = { ...researching, status: "failed", error: "Task aborted", stopped: true };
  emit({ type: "abort", error_code: "user_abort" });
  emit({ type: "task_end" });
  await settle();
  expect(requests.length).toBe(before + 1);
  expect(reader.close).toHaveBeenCalled();
  expect(text()).toContain("You stopped this before the answer was ready.");
  expect(text()).not.toContain("Task aborted");
  expect(button("Ask again").disabled).toBe(false);
});

it("keeps polling when the page SDK cannot be loaded", async () => {
  let current: Record<string, unknown> = researching;
  stubFetch(() => json({ tickets: [current] }));
  vi.stubGlobal("supportSdkTried", false);
  await load('globalThis.supportSdkTried = true;\nthrow new Error("stale build");\n');
  await press(/^Where is the Support tab/);
  await vi.waitFor(() => expect(globalThis).toHaveProperty("supportSdkTried", true));
  await vi.dynamicImportSettled();
  await settle();
  expect(text()).toContain("Checking the documentation and source code…");
  current = {
    ...researching,
    status: "answered",
    messages: [...researching.messages, { role: "assistant", text: "Open the Support tab.", at }],
  };
  await settle(5000);
  expect(text()).toContain("Open the Support tab.");
  expect(text()).not.toContain("Checking the documentation");
});

it("says the list could not be read instead of that it is loading, until a later read answers", async () => {
  let down = true;
  stubFetch(() =>
    down ? Promise.reject(new TypeError("Failed to fetch")) : json({ tickets: [] }),
  );
  const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
  await load();
  expect(text()).toContain("The questions could not be loaded.");
  expect(text()).toMatch(/Please try again/);
  down = false;
  await settle(5000);
  expect(text()).toContain("What would you like to know about PenguinHarness?");
  quiet.mockRestore();
});
