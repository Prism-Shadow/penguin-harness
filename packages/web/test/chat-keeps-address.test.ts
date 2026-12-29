// @vitest-environment jsdom
/**
 * - `/chat` goes on to the last conversation, or to a new one, and keeps what stands behind it in
 *   the address: that names an open dialog, such as Project settings.
 */
import { createElement as h } from "react";
import { Route, Routes } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { ChatPage } from "@prismshadow/penguin-library-session/web/chat/chat-page";
import { CompanyProvider } from "@prismshadow/penguin-library-organization/web/company/company-state";
import { ThemeProvider } from "../src/state/theme";
import { unmountAll, waitFor } from "./helpers/dom";
import { AGENT_ID, PROJECT_ID, draftWorld, mountInWorld } from "./helpers/draft-world";

vi.mock("../test/socket-stand-in", async (importActual) => {
  const actual = await importActual<typeof import("../src/api/socket")>();
  const { socketWorld } = await import("./helpers/api-socket-world");
  return { ...actual, apiSocket: socketWorld.apiSocket };
});

afterEach(async () => {
  await unmountAll();
  localStorage.clear();
  sessionStorage.clear();
});

it.each([
  ["the last conversation", 1, "/chat/session-1"],
  ["a new one where there is none", 0, "/chat/new"],
])("keeps the dialog that the address names on the way to %s", async (_, conversations, to) => {
  draftWorld();
  for (let i = 0; i < conversations; i++) {
    await fetch(`/api/projects/${PROJECT_ID}/agents/${AGENT_ID}/sessions`, {
      method: "POST",
      body: "{}",
    });
  }
  const page = h(ChatPage);
  const router = await mountInWorld(
    h(
      ThemeProvider,
      null,
      h(
        CompanyProvider,
        null,
        h(
          Routes,
          null,
          h(Route, { path: "/chat/new", element: h("i", null, "a draft") }),
          h(Route, { path: "/chat/:sessionId?", element: page }),
        ),
      ),
    ),
    "/chat?projectSettings=security#rules",
  );
  await waitFor(() => router.state.location.pathname === to, 60);
  expect(router.state.location.search + router.state.location.hash).toBe(
    "?projectSettings=security#rules",
  );
});
