// @vitest-environment jsdom
/**
 * The other Projects as the search palette reads them (web-app/palette/other-projects.ts): until
 * every one of them has answered it says that they are on their way, so the list never passes for
 * the whole of what there is; a Project that cannot be read has no Agents, and holds nothing up.
 */
import { act, createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import type { PalettePlace } from "../src/lib/palette/palette-types";
import { mount, unmountAll } from "./helpers/dom";

const { reads } = vi.hoisted(() => ({
  reads: new Map<string, { answer: (value: unknown) => void; fail: () => void }>(),
}));
vi.mock("../src/api/endpoints", async (original) => ({
  ...(await original<object>()),
  listAgents: (projectId: string) =>
    new Promise((answer, fail) => {
      reads.set(projectId, { answer, fail: () => fail(new Error("gone")) });
    }),
}));
const project = (projectId: string) => ({ projectId, name: projectId });
const PROJECTS = [project("here"), project("one"), project("two")];
vi.mock("../src/state/project", async (original) => ({
  ...(await original<object>()),
  useProject: () => ({ projects: PROJECTS, currentProject: PROJECTS[0] }),
}));
import { useOtherProjects } from "../src/web-app/palette/other-projects";

const ALL: PalettePlace = { projectId: null, machine: "all" };
const HERE: PalettePlace = { projectId: "here", machine: "all" };
let now: ReturnType<typeof useOtherProjects>;
function Reader({ place, ready }: { place: PalettePlace; ready: boolean }) {
  now = useOtherProjects(place, ready);
  return null;
}
afterEach(unmountAll);

it("says that other Projects are on their way until the last of them has answered", async () => {
  const { rerender } = await mount(createElement(Reader, { place: ALL, ready: false }));
  expect(now).toEqual({ others: [], pending: false });
  await rerender(createElement(Reader, { place: ALL, ready: true }));
  expect(now).toEqual({ others: [], pending: true });
  const agent = { agentId: "writer", name: "Writer" };
  await act(async () => reads.get("one")!.answer({ agents: [agent] }));
  expect(now.pending).toBe(true);
  await act(async () => reads.get("two")!.fail());
  expect(now.pending).toBe(false);
  expect(now.others.map((p) => [p.projectId, p.agents.length])).toEqual([
    ["one", 1],
    ["two", 0],
  ]);
  await rerender(createElement(Reader, { place: HERE, ready: true }));
  expect(now).toEqual({ others: [], pending: false });
});
