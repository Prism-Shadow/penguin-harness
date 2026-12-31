// @vitest-environment jsdom
/**
 * The new-company dialog closed while its request runs, and opened again before the answer
 * (library/organization/src/web/company/org-dialogs.tsx).
 *
 * - Given another company typed meanwhile, when the first is created, then the words typed stay in
 *   the form and in the kept draft.
 * - Given nothing typed since, or the dialog left closed, then the draft of the created one is gone.
 */
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi, type Mock } from "vitest";
import { createElement as h, useState, type ComponentProps } from "react";
import { CompanyProvider } from "@prismshadow/penguin-library-organization/web/company/company-state";
import { CreateOrganizationDialog } from "@prismshadow/penguin-library-organization/web/company/org-dialogs";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { ThemeProvider } from "../src/state/theme";
import "./helpers/kit-beside";
import { PROJECT_ID, agentServer, buttonIn, mountAgentApp, topDialog } from "./helpers/agent-app";
import { click, field, run, type, unmountAll, waitFor } from "./helpers/dom";
import { json } from "./helpers/fetch";

let reopen: () => void;
let created: Mock<ComponentProps<typeof CreateOrganizationDialog>["onCreated"]>;
let answer: () => void;

function Dialog() {
  const [open, setOpen] = useState(true);
  reopen = () => setOpen(true);
  return h(CreateOrganizationDialog, { open, onClose: () => setOpen(false), onCreated: created });
}

/** Names the first company, presses Create and closes the dialog before the answer comes. */
async function leaveTheFirst() {
  await waitFor(() => field(en.company.displayName) !== undefined);
  await type(field(en.company.displayName), "First");
  await type(field(en.company.mission), "Ship the site");
  await click(buttonIn(topDialog(), en.common.create));
  await click(buttonIn(topDialog(), en.common.cancel));
}

const kept = () =>
  Object.keys(localStorage)
    .filter((key) => key.startsWith("penguin.orgCreateDraft."))
    .map((key) => JSON.parse(localStorage.getItem(key)!));

beforeAll(() => setActiveStrings(en));
beforeEach(async () => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  agentServer();
  const others = globalThis.fetch;
  vi.stubGlobal("fetch", (...asked: Parameters<typeof fetch>) =>
    String(asked[0]) === `/api/projects/${PROJECT_ID}/organizations` && asked[1]?.method === "POST"
      ? new Promise<Response>((resolve) => {
          answer = () => resolve(json({ orgId: "first", name: "First", employees: [] }));
        })
      : others(...asked),
  );
  created = vi.fn();
  await mountAgentApp(h(ThemeProvider, null, h(CompanyProvider, null, h(Dialog))), {
    route: "/list",
    at: "/list",
  });
});
afterAll(() => setActiveStrings(zh));
afterEach(async () => {
  await unmountAll();
  localStorage.clear();
});

it("keeps another company typed while the first is being created", async () => {
  await leaveTheFirst();
  await run(() => reopen());
  await type(field(en.company.displayName), "Second");
  await type(field(en.company.mission), "Write the docs");
  await run(() => answer());
  await waitFor(() => created.mock.calls.length > 0);
  expect(field(en.company.displayName).value).toBe("Second");
  expect(field(en.company.mission).value).toBe("Write the docs");
  expect(kept()).toEqual([expect.objectContaining({ name: "Second", mission: "Write the docs" })]);
});

it("empties the form that still holds the created one", async () => {
  await leaveTheFirst();
  await run(() => reopen());
  expect(field(en.company.displayName).value).toBe("First");
  await run(() => answer());
  await waitFor(() => created.mock.calls.length > 0);
  expect(field(en.company.displayName).value).toBe("");
  expect(kept()).toEqual([]);
});

it("forgets the draft when the dialog stays closed", async () => {
  await leaveTheFirst();
  expect(kept()).toHaveLength(1);
  await run(() => answer());
  await waitFor(() => created.mock.calls.length > 0);
  expect(kept()).toEqual([]);
});
