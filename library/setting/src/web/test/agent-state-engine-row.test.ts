// @vitest-environment jsdom
/**
 * Settings › Server, the Git that keeps Workbench versions (agent-state-engine-row.tsx), against
 * a fake of the server's settings groups.
 *
 * - Given Auto, the row says so and names the version in use.
 * - Given gitoxide is picked where it doesn't answer, the pick is saved alone, and the row says
 *   that it isn't available and what is used instead.
 * - Given an engine that starts only after the save, the row says so once it answers.
 * - Given a refused save, the row goes back to the stored engine and says why.
 * - Given no engine answers, the row says that versions can't be saved.
 * - Given a server without the group, nothing is drawn.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createElement as h } from "react";
import { hearToasts } from "@prismshadow/penguin-web/test-helpers/toasts";
import { en, LocaleProvider, setActiveStrings, zh } from "@prismshadow/penguin-web/internal";
import { AgentStateEngineCard } from "@prismshadow/penguin-library-setting/web/agent-state-engine-row";
import {
  click,
  mount,
  run,
  unmountAll,
  waitFor,
  waitForMotion,
} from "@prismshadow/penguin-web/test-helpers/dom";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";

const GIT = "git 2.50.1";
const GIX = "gitoxide 0.71.0";

/** The group as the server answers it: the choice, and the version of each engine that answers. */
const group = (engine: string, versions: Record<string, string>) => ({
  plugins: [
    {
      name: "agent-state-history",
      configuration: {
        title: "Agent State Engine",
        properties: {
          engine: {
            type: "enum",
            title: "Git engine",
            default: "auto",
            options: [
              { value: "auto", title: "Auto" },
              { value: "agent-state-gix", title: "gitoxide" },
              { value: "agent-state-gitcl", title: "Git CLI" },
            ],
          },
        },
      },
      values: { engine, versions },
    },
  ],
});

/** A server whose reads answer `reads` in turn (the last one from then on). */
function engineServer(reads: unknown[], save?: () => Response) {
  const left = [...reads];
  return stubFetch((request) => {
    if (request.path !== "/api/admin/plugin-config") return apiError(404, "not_found");
    if (request.method === "PUT") return save?.() ?? json(left[0]);
    return json(left.length > 1 ? left.shift() : left[0]);
  });
}

const openRow = () => mount(h(LocaleProvider, null, h(AgentStateEngineCard)));
const row = () => document.querySelector('[data-settings-anchor="version-engine"]');
const says = (text: string) => row()?.textContent?.includes(text) === true;
const chosen = () => row()!.querySelector('[data-slot="select-trigger"]')!.textContent;

async function pick(label: string) {
  await click(row()!.querySelector('[data-slot="select-trigger"]')!);
  const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (entry) => entry.textContent === label,
  )!;
  await run(() => option.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true })));
  await click(option);
}

describe("the Git that keeps Workbench versions", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  let heard: ReturnType<typeof hearToasts>;
  beforeEach(() => {
    heard = hearToasts();
  });
  afterEach(async () => {
    await unmountAll();
  });

  it("names the version in use under Auto", async () => {
    engineServer([group("auto", { auto: GIT, "agent-state-gitcl": GIT })]);
    await openRow();
    await waitFor(() => says(`In use: ${GIT}.`));
    expect(chosen()).toContain("Auto");
  });

  it("says when the chosen engine isn't there, and what stands in", async () => {
    const versions = { auto: GIT, "agent-state-gitcl": GIT };
    const server = engineServer([group("auto", versions), group("agent-state-gix", versions)]);
    await openRow();
    await waitFor(() => says("In use"));
    await pick("gitoxide");
    expect(says("Switching…")).toBe(true);
    await waitForMotion(
      () => says(`gitoxide isn't available on this server, so ${GIT} is used instead.`),
      4000,
    );
    expect(chosen()).toContain("gitoxide");
    expect(server.requests.filter((r) => r.method === "PUT").map((r) => r.body)).toEqual([
      { name: "agent-state-history", values: { engine: "agent-state-gix" } },
    ]);
  });

  it("waits for an engine that starts with the save", async () => {
    const before = { auto: GIT, "agent-state-gitcl": GIT };
    engineServer([
      group("auto", before),
      group("agent-state-gix", before),
      group("agent-state-gix", { ...before, auto: GIX, "agent-state-gix": GIX }),
    ]);
    await openRow();
    await waitFor(() => says("In use"));
    await pick("gitoxide");
    await waitForMotion(() => says(`In use: ${GIX}.`), 4000);
  });

  it("goes back to the stored engine when the save is refused", async () => {
    engineServer([group("auto", { auto: GIT })], () => apiError(500, "internal"));
    await openRow();
    await waitFor(() => says("In use"));
    await pick("System Git");
    await waitFor(() => heard.length > 0);
    expect(heard.map(([kind]) => kind)).toEqual(["error"]);
    expect(chosen()).toContain("Auto");
    expect(says(`In use: ${GIT}.`)).toBe(true);
  });

  it("says that versions can't be saved where no engine answers", async () => {
    engineServer([group("auto", {})]);
    await openRow();
    await waitFor(() => says("versions can't be saved"));
  });

  it("draws nothing on a server without the group", async () => {
    engineServer([{ plugins: [] }]);
    await openRow();
    await waitFor(() => row() === null);
    expect(document.body.textContent).toBe("");
  });
});
