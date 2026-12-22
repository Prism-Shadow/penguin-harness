// @vitest-environment jsdom
/**
 * The notice for a Project whose config file cannot be read (web-app/project-config-notice.tsx).
 *
 * - Given the current Project's file is broken, the notice names the file and the line.
 * - Given Retry finds it still broken, the notice stays and names the place it is broken at now.
 * - Given Retry finds it mended, the notice goes, and the page is asked to read again; nothing
 *   asks it to before that.
 * - Given another Project is broken, nothing is said about it here.
 */
import { createElement as h } from "react";
import { afterEach, expect, it } from "vitest";
import { ProjectProvider, useProject } from "../src/state/project";
import { ProjectConfigNotice, useConfigMended } from "../src/web-app/project-config-notice";
import { S } from "../src/lib/strings";
import { click, mount, unmountAll, waitFor } from "./helpers/dom";
import { json, stubFetch } from "./helpers/fetch";

const FILE = "/srv/data/p1/.project_config.toml";
const project = (projectId: string, line?: string) => ({
  projectId,
  role: "owner",
  ownerUserId: "admin",
  createdAt: "2026-01-01T00:00:00Z",
  ...(line === undefined
    ? {}
    : { configFault: { file: FILE, line, column: "1", reason: "expected a value" } }),
});

/** Answers the Project list from `lists`, one after the other; the last one stays. */
async function open(...lists: ReturnType<typeof project>[][]) {
  let next = 0;
  stubFetch(({ url }) =>
    url.endsWith("/api/projects")
      ? json({ projects: lists[Math.min(next++, lists.length - 1)] })
      : json({ agents: [] }),
  );
  localStorage.setItem("penguin.lastProjectId", "p1");
  let mended = 0;
  let current: string | undefined;
  function Shell() {
    const { currentProject } = useProject();
    current = currentProject?.projectId;
    mended = useConfigMended(currentProject);
    return h(ProjectConfigNotice);
  }
  const { container } = await mount(h(ProjectProvider, { children: h(Shell) }));
  const retry = () => click(container.querySelector("button")!);
  return {
    text: () => container.textContent ?? "",
    retry,
    mended: () => mended,
    current: () => current,
  };
}

afterEach(async () => {
  await unmountAll();
  localStorage.clear();
});

it("names the place to mend until the file can be read again", async () => {
  const page = await open([project("p1", "7")], [project("p1", "9")], [project("p1")]);
  await waitFor(() => page.text().includes(S.errors.projectConfigUnreadable(FILE, "7")));

  await page.retry();
  await waitFor(() => page.text().includes(S.errors.projectConfigUnreadable(FILE, "9")));
  expect(page.mended()).toBe(0);

  await page.retry();
  await waitFor(() => page.text() === "");
  expect(page.mended()).toBe(1);
});

it("says nothing about a Project that is not the current one", async () => {
  const page = await open([project("p1"), project("p2", "7")]);
  await waitFor(() => page.current() === "p1");
  expect(page.text()).toBe("");
});
