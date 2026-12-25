// @vitest-environment jsdom
/**
 * The Agent in the row under an open conversation's message box (body/session-details.tsx). Its
 * place shows the Agent's name or no words, never the id.
 *
 * - Given the Agents are not read yet, a bar holds the place; the name takes it once they are.
 * - Given they are read and this one is not among them, the place is given up.
 * - Given the conversation runs on a machine, the Agent has the name it was last seen with there.
 * - Given a conversation of the open organization, a desk or a ticket's, it has the employee's name
 *   at once, before the Agents are read.
 */
import { createElement as h } from "react";
import { afterEach, expect, it } from "vitest";
import type { AgentSummary, SessionInfo } from "@prismshadow/penguin-server/api";
import { SessionDetails } from "@prismshadow/penguin-library-session/web/chat/body/session-details";
import type { CompanyContextValue } from "@prismshadow/penguin-web/internal";
import {
  CompanyContext,
  forgetSessionMachines,
  rememberSessionMachine,
  rememberMachineAgents,
  useProject,
} from "@prismshadow/penguin-web/internal";
import { run, unmountAll, waitFor } from "@prismshadow/penguin-web/test-helpers/dom";
import {
  AGENT_ID,
  MACHINE,
  PROJECT_ID,
  draftWorld,
  mountInWorld,
} from "@prismshadow/penguin-web/test-helpers/draft-world";
import { json } from "@prismshadow/penguin-web/test-helpers/fetch";

afterEach(async () => {
  await unmountAll();
  forgetSessionMachines();
  localStorage.clear();
});

const session = (over: Partial<SessionInfo>) =>
  ({
    sessionId: "session-here",
    projectId: PROJECT_ID,
    agentId: AGENT_ID,
    workspace: "/work/site",
    ...over,
  }) as SessionInfo;

function Row({ of }: { of: SessionInfo }) {
  const { agents, agentsLoading } = useProject();
  return h(SessionDetails, {
    session: of,
    agent: agents.find((a) => a.agentId === of.agentId),
    agentsComing: agentsLoading,
    onOpenAgent: () => undefined,
  });
}

/** This server's Agent list, on its way until the test says that it arrives. */
function held() {
  let arrives: () => void = () => undefined;
  const read = new Promise<void>((resolve) => (arrives = resolve));
  return { read, arrives };
}

const words = () => document.body.textContent ?? "";
const bar = () => document.querySelector("[data-agent-coming] [data-slot=skeleton]");

it("shows no id while the name is on its way, then the name", async () => {
  const list = held();
  draftWorld({ agents: () => list.read.then(() => undefined) as never });
  await mountInWorld(h(Row, { of: session({}) }));
  await waitFor(() => words().includes("site"));
  expect(bar()).not.toBeNull();
  expect(words()).not.toContain(AGENT_ID);
  await run(list.arrives);
  await waitFor(() => words().includes("Helper"));
  expect(bar()).toBeNull();
});

it("gives the place up when the Agents are read and this one is not among them", async () => {
  draftWorld({ agents: () => json({ agents: [] }) });
  await mountInWorld(h(Row, { of: session({ agentId: "left_us" }) }));
  await waitFor(() => words().includes("site") && bar() === null);
  expect(words()).not.toContain("left_us");
});

it("names the organization's employee without waiting for the Agents", async () => {
  const list = held();
  draftWorld({ agents: () => list.read.then(() => undefined) as never });
  const value = {
    currentOrg: { orgId: "harbour" },
    orgChart: { employees: [{ agentId: AGENT_ID, name: "Ada" }] },
  } as unknown as CompanyContextValue;
  const of = session({ orgId: "harbour" });
  await mountInWorld(h(CompanyContext.Provider, { value }, h(Row, { of })));
  await waitFor(() => words().includes("Ada"));
  expect(bar()).toBeNull();
  await run(list.arrives);
  await waitFor(() => document.querySelector("button[aria-label^=Ada]") !== null);
  expect(words()).not.toContain("Helper");
});

it("names a machine's Agent as it was last seen there", async () => {
  // This server has no such Agent; the machine does.
  const list = held();
  draftWorld({ agents: () => list.read.then(() => json({ agents: [] })) });
  await mountInWorld(h(Row, { of: session({ sessionId: "session-there" }) }));
  rememberSessionMachine("session-there", MACHINE);
  rememberMachineAgents(PROJECT_ID, MACHINE, [
    { agentId: AGENT_ID, name: "Helper" } as AgentSummary,
  ]);
  await run(list.arrives);
  await waitFor(() => words().includes("Helper"));
  expect(words()).not.toContain(AGENT_ID);
});
