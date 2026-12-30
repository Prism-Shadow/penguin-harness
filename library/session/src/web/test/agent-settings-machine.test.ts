// @vitest-environment jsdom
/**
 * Whose settings a conversation's message box shows and changes (session/use-agent-settings.ts):
 * the thinking level and the compaction threshold are those of the Agent the conversation runs
 * on, on its machine. The Agent of the same id on another server is another Agent.
 *
 * - Read, changed and put back over there; nothing of it reaches this server's Agent.
 * - Given the page moving between a conversation here and one on a machine, no draw of the box
 *   shows the other server's values: none until its own answered, then what that one last said.
 * - Given Undo after the page moved on, the change is put back where it was made, and the
 *   conversation on screen keeps its own values.
 * - Given the machine out of reach, the box shows neither value, or what it last said once it
 *   was read, and a change fails with an error.
 * - Given the machine coming back, its values are read without a visit or a focus.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { Route, Routes, useNavigate } from "react-router";
import type { NavigateFunction } from "react-router";

import type { ServerEvent } from "@prismshadow/penguin-server/api";
import { ChatPage } from "@prismshadow/penguin-library-session/web/chat/chat-page";
import {
  CompanyContext,
  S,
  ThemeProvider,
  machineForSession,
  scopeKey,
} from "@prismshadow/penguin-web/internal";
import type { CompanyContextValue } from "@prismshadow/penguin-web/internal";
import { lastAgentSettings } from "@prismshadow/penguin-library-session/web/chat/session/last-read";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import { socketWorld } from "@prismshadow/penguin-web/test-helpers/api-socket-world";
import { Toaster } from "@prismshadow/penguin-kit";
import { hearToasts } from "@prismshadow/penguin-web/test-helpers/toasts";
import { click, run, settle, unmountAll, waitFor } from "@prismshadow/penguin-web/test-helpers/dom";
import {
  AGENT_ID,
  MACHINE,
  PROJECT_ID,
  draftWorld,
  mountInWorld,
} from "@prismshadow/penguin-web/test-helpers/draft-world";
import type { DraftWorld } from "@prismshadow/penguin-web/test-helpers/draft-world";
import { apiError, json } from "@prismshadow/penguin-web/test-helpers/fetch";

/** What the page hands its message box, at every draw of it. */
interface Box {
  sessionId: string;
  turnThinkingLevel: string;
  compactionLimit?: number;
  onChangeCompactionLimit: (tokens: number) => Promise<void>;
}
const drawn = vi.hoisted(() => [] as unknown[]) as Box[];

vi.mock("@prismshadow/penguin-library-session/web/chat/chat-input", async (importActual) => ({
  ...(await importActual<object>()),
  ChatInput: (props: Box) => {
    drawn.push(props);
    return null;
  },
}));
vi.mock("@prismshadow/penguin-web/test/socket-stand-in", async (importActual) => {
  const actual =
    await importActual<typeof import("@prismshadow/penguin-web/test/socket-stand-in")>();
  const { socketWorld } = await import("@prismshadow/penguin-web/test-helpers/api-socket-world");
  return { ...actual, apiSocket: socketWorld.apiSocket };
});

const HERE = "session-1";
const THERE = "session-2";
const CONFIG = `/api/projects/${PROJECT_ID}/agents/${AGENT_ID}/config`;

/** Each server's Agent: this one's under "here". */
let held: Record<string, { level: string; limit: number }>;
let away: boolean;
let world: DraftWorld;
let navigate: NavigateFunction;

const box = () => drawn.at(-1);
const shown = () => [box()?.sessionId, box()?.turnThinkingLevel, box()?.compactionLimit];
/** Every pair of values a box of `sessionId` was drawn with. */
const everShown = (sessionId: string) => [
  ...new Set(
    drawn
      .filter((props) => props.sessionId === sessionId)
      .map((props) => `${props.turnThinkingLevel || "-"} ${props.compactionLimit ?? "-"}`),
  ),
];
const configCalls = (method: string) =>
  world.fetch.requests
    .filter((r) => r.path === CONFIG && r.method === method)
    .map((r) => r.machine ?? "here");
const undo = () =>
  click(
    [...document.querySelectorAll("button")].find((b) => b.textContent.startsWith(S.common.undo))!,
  );

function Way() {
  navigate = useNavigate();
  return null;
}

async function open(sessionId: string) {
  await mountInWorld(
    h(
      ThemeProvider,
      null,
      h(
        CompanyContext.Provider,
        { value: { workMode: "development" } as unknown as CompanyContextValue },
        h(Toaster),
        h(Way),
        h(Routes, null, h(Route, { path: "/chat/:sessionId?", element: h(ChatPage) })),
      ),
    ),
    `/chat/${sessionId}`,
  );
  await waitFor(() => box()?.sessionId === sessionId);
  await settle();
}
const goTo = async (sessionId: string) => {
  await run(() => navigate(`/chat/${sessionId}`));
  await waitFor(() => box()?.sessionId === sessionId);
  await settle();
};

beforeEach(async () => {
  localStorage.clear();
  drawn.length = 0;
  away = false;
  held = { here: { level: "low", limit: 100_000 }, [MACHINE]: { level: "high", limit: 250_000 } };
  world = draftWorld({
    extra: (request) => {
      if (request.path !== CONFIG) return undefined;
      if (request.machine !== null && away) return apiError(503, "not_connected");
      const agent = held[request.machine ?? "here"]!;
      if (request.method === "PUT") {
        const { config } = request.body as { config: { compaction: { maxContextLength: number } } };
        agent.limit = config.compaction.maxContextLength;
      }
      return json({
        config: {
          model: { thinkingLevel: agent.level },
          compaction: { maxContextLength: agent.limit },
        },
      });
    },
  });
  for (const server of ["", `/server/${MACHINE}`]) {
    await fetch(`${server}/api/projects/${PROJECT_ID}/agents/${AGENT_ID}/sessions`, {
      method: "POST",
      body: "{}",
    });
  }
});
afterEach(async () => {
  await unmountAll();
  for (const machine of [null, MACHINE]) {
    const agent = scopeKey(PROJECT_ID, AGENT_ID, machine)!;
    lastAgentSettings.forget(ADMIN_ME.user.userId, agent);
  }
});

it("reads, changes and puts back the settings of the Agent on the conversation's machine", async () => {
  await open(THERE);
  expect(machineForSession(THERE)).toBe(MACHINE);
  expect(shown()).toEqual([THERE, "high", 250_000]);

  await run(() => box()!.onChangeCompactionLimit(175_000));
  await settle();
  expect(shown()).toEqual([THERE, "high", 175_000]);
  expect(held).toMatchObject({ here: { limit: 100_000 }, [MACHINE]: { limit: 175_000 } });

  await undo();
  await settle();
  expect(shown()).toEqual([THERE, "high", 250_000]);
  expect(held).toMatchObject({ here: { limit: 100_000 }, [MACHINE]: { limit: 250_000 } });
  expect(new Set([...configCalls("GET"), ...configCalls("PUT")])).toEqual(new Set([MACHINE]));
});

it("never draws one server's values in a conversation on the other", async () => {
  await open(HERE);
  expect(shown()).toEqual([HERE, "low", 100_000]);
  await goTo(THERE);
  expect(shown()).toEqual([THERE, "high", 250_000]);
  await goTo(HERE);
  await goTo(THERE);
  expect(everShown(HERE).filter((pair) => pair !== "- -")).toEqual(["low 100000"]);
  expect(everShown(THERE).filter((pair) => pair !== "- -")).toEqual(["high 250000"]);
});

it("puts a change back where it was made, after the page moved on", async () => {
  await open(THERE);
  await run(() => box()!.onChangeCompactionLimit(175_000));
  await goTo(HERE);
  await undo();
  await settle();
  expect(held).toMatchObject({ here: { limit: 100_000 }, [MACHINE]: { limit: 250_000 } });
  expect(shown()).toEqual([HERE, "low", 100_000]);
  drawn.length = 0;
  await goTo(THERE);
  expect(everShown(THERE)).toEqual(["high 250000"]);
});

it("shows neither value of a machine out of reach, and a change there fails", async () => {
  away = true;
  await open(THERE);
  expect(shown()).toEqual([THERE, "", undefined]);
  away = false;
  await goTo(HERE);
  await goTo(THERE);
  expect(shown()).toEqual([THERE, "high", 250_000]);

  away = true;
  const toasts = hearToasts();
  await run(() => expect(box()!.onChangeCompactionLimit(175_000)).rejects.toThrow());
  expect(toasts.map(([kind]) => kind)).toEqual(["error"]);
  expect(shown()).toEqual([THERE, "high", 250_000]);
  expect(held).toMatchObject({ here: { limit: 100_000 }, [MACHINE]: { limit: 250_000 } });
});

it("reads the values of a machine that comes back", async () => {
  let connected = true;
  const says = async (on: boolean) => {
    connected = on;
    away = !on;
    await run(() => socketWorld.push("/api/events", { type: "machines_changed" } as ServerEvent));
    await settle();
  };
  const answer = globalThis.fetch;
  vi.stubGlobal("fetch", async (...asked: Parameters<typeof fetch>) => {
    const response = await answer(...asked);
    if (connected || String(asked[0]) !== `/api/projects/${PROJECT_ID}/machines`) return response;
    const { machines, ...rest } = await response.json();
    return json({
      ...rest,
      machines: machines.map((m: { local: boolean }) => (m.local ? m : { ...m, connection: null })),
    });
  });
  await open(HERE);
  await says(false);
  await goTo(THERE);
  expect(shown()).toEqual([THERE, "", undefined]);
  expect(configCalls("GET")).toEqual(["here"]);

  await says(true);
  await waitFor(() => box()?.compactionLimit !== undefined);
  expect(shown()).toEqual([THERE, "high", 250_000]);
  expect(configCalls("GET")).toEqual(["here", MACHINE]);
});
