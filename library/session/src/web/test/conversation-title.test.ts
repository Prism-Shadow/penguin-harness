// @vitest-environment jsdom
/**
 * The right-click menu on the conversation's title in the chat page's top bar
 * (lib/conversation-title.tsx), which the session list's module hands to the page.
 *
 * - It is the conversation's menu, with the keys its row has, and Rename opens its dialog.
 * - A company desk's title offers what a desk's row offers: its name and its end are the company's.
 * - A right-click reaches the title in the desktop app, where the bar drags the window.
 */
import { act, createElement as h, type ReactElement } from "react";
import type { ClassCtx } from "@prismshadow/penguin-core/kernel";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import {
  AuthProvider,
  LocaleProvider,
  ProjectProvider,
  S,
} from "@prismshadow/penguin-web/internal";
import { SessionListModule } from "@prismshadow/penguin-library-session/web/session-list/module";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import {
  dialogs,
  mount,
  unmountAll,
  waitFor,
  waitForMotion,
} from "@prismshadow/penguin-web/test-helpers/dom";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import { MemoryRouter } from "react-router";
import { afterEach, beforeAll, expect, it } from "vitest";
import { ConversationTitle } from "../lib/conversation-title";

const PROJECT = "proj";

beforeAll(() => new SessionListModule().setup({ contributions: {} } as ClassCtx));

afterEach(async () => {
  await unmountAll();
  localStorage.clear();
});

const session = (over: Partial<SessionInfo> = {}): SessionInfo =>
  ({
    sessionId: "session-1",
    projectId: PROJECT,
    agentId: "a1",
    title: "Tide tables",
    workspace: "/srv/harbour",
    source: "user",
    status: "idle",
    hasTrace: true,
    archived: false,
    createdAt: "2026-12-20T00:00:00.000Z",
    lastActiveAt: "2026-12-20T00:00:00.000Z",
    ...over,
  }) as SessionInfo;

const heading = () => document.querySelector<HTMLElement>("h1")!;
const entries = () =>
  [...document.querySelectorAll<HTMLElement>('[role="menu"] [data-hotkey]')].map(
    (entry) => entry.dataset.hotkey,
  );

async function openMenuOn(row: SessionInfo) {
  stubFetch(({ path }) => {
    if (path === "/api/me") return json(ADMIN_ME);
    if (path === "/api/projects") {
      const project = { projectId: PROJECT, name: "Project", role: "owner", ownerUserId: "admin" };
      return json({ projects: [{ ...project, createdAt: "2026-01-01T00:00:00Z" }] });
    }
    if (path === `/api/projects/${PROJECT}/agents`) return json({ agents: [] });
    return apiError(404, "not_found");
  });
  const providers = [MemoryRouter, LocaleProvider, AuthProvider, ProjectProvider];
  await mount(
    providers.reduceRight<ReactElement>(
      (inner, Provider) => h(Provider as typeof LocaleProvider, null, inner),
      h(ConversationTitle, { session: row }),
    ),
  );
  await waitFor(() => heading() !== null);
  const press = { bubbles: true, cancelable: true, button: 2 };
  await act(async () => void heading().dispatchEvent(new MouseEvent("contextmenu", press)));
  await waitFor(() => entries().length > 0);
}

it("opens the conversation's menu, and R renames the conversation", async () => {
  await openMenuOn(session());
  expect(heading().textContent).toBe("Tide tables");
  expect(entries()).toEqual(["p", "r", "t", "f", "c", "a", "backspace"]);
  expect(heading().hasAttribute("data-no-drag")).toBe(true);
  const menu = document.querySelector('[role="menu"]')!;
  await act(
    async () =>
      void menu.dispatchEvent(
        new KeyboardEvent("keydown", { key: "r", code: "KeyR", bubbles: true, cancelable: true }),
      ),
  );
  await waitForMotion(() => dialogs().length > 0);
  expect(dialogs()[0]!.textContent).toContain(S.chat.renameSession);
});

it("gives the focus back to the message box when renaming is left with Escape", async () => {
  const box = document.createElement("textarea");
  document.body.append(box);
  box.focus();
  await openMenuOn(session());
  const key = (target: Element, init: KeyboardEventInit) =>
    act(
      async () =>
        void target.dispatchEvent(
          new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }),
        ),
    );
  await key(document.querySelector('[role="menu"]')!, { key: "r", code: "KeyR" });
  await waitForMotion(() => document.activeElement instanceof HTMLInputElement);
  const field = document.activeElement as HTMLInputElement;
  expect(field.value.slice(field.selectionStart!, field.selectionEnd!)).toBe("Tide tables");
  await key(field, { key: "Escape" });
  await waitForMotion(() => dialogs().length === 0);
  expect(document.activeElement).toBe(box);
  box.remove();
});

it("on a company's desk offers its id and remote control alone", async () => {
  await openMenuOn(session({ orgId: "org-1", client: "org", source: "company" }));
  expect(entries()).toEqual(["t", "c"]);
});
