// @vitest-environment jsdom
/**
 * The notice for a Project whose config file cannot be read (web-app/project-config-notice.tsx).
 *
 * - Given the current Project's file is broken, the notice names the file and the line.
 * - Given Retry finds it still broken, the notice stays and names the place it is broken at now.
 * - Given Retry finds it mended, the notice goes, and the page is asked to read again; nothing
 *   asks it to before that.
 * - While Retry reads, its button stays where the keyboard is, and pressing it again asks nothing.
 * - Given the keyboard is on Retry when the notice goes, it moves on to the page.
 * - Given the notice closes, whoever makes room for it is told it is there until it has closed.
 * - Given the file is mended, whoever reads this Project's models is told, once; not before.
 * - Given a form holds words that are not saved when the file is mended, the page keeps them.
 * - Given another Project is broken, nothing is said about it here.
 */
import { createElement as h } from "react";
import { afterEach, expect, it } from "vitest";
import { clearUnsaved, markUnsaved } from "@prismshadow/penguin-ui";
import "../src/older-plugins/unsaved";
import { ProjectProvider, useProject } from "../src/state/project";
import {
  ProjectConfigNotice,
  useConfigMended,
  useConfigNotice,
} from "../src/web-app/project-config-notice";
import { onModelsChanged } from "../src/lib/default-models-request";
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
  let held: Promise<void> | undefined;
  stubFetch(async ({ url }) => {
    if (!url.endsWith("/api/projects")) return json({ agents: [] });
    const projects = lists[Math.min(next++, lists.length - 1)];
    await held;
    return json({ projects });
  });
  localStorage.setItem("penguin.lastProjectId", "p1");
  let mended = 0;
  let current: string | undefined;
  let there = false;
  function Shell() {
    const { currentProject } = useProject();
    current = currentProject?.projectId;
    mended = useConfigMended(currentProject);
    const notice = useConfigNotice(currentProject);
    there = notice.mounted;
    return h(
      "div",
      null,
      notice.mounted && h(ProjectConfigNotice, { ref: notice.ref, pageId: "page" }),
      h("main", { id: "page", tabIndex: -1 }),
    );
  }
  const { container } = await mount(h(ProjectProvider, { children: h(Shell) }));
  const retry = () => click(container.querySelector("button")!);
  return {
    text: () => container.textContent ?? "",
    retry,
    button: () => container.querySelector("button")!,
    reads: () => next,
    /** Holds the answers from here on; the function returned lets them go. */
    hold: () => {
      let release!: () => void;
      held = new Promise((resolve) => (release = resolve));
      return release;
    },
    mended: () => mended,
    current: () => current,
    there: () => there,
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

it("keeps the button for the keyboard while it reads, and reads once", async () => {
  const page = await open([project("p1", "7")], [project("p1", "9")]);
  await waitFor(() => page.text().includes(S.errors.projectConfigUnreadable(FILE, "7")));
  const before = page.reads();
  const release = page.hold();
  await page.retry();
  // A disabled button gives the focus back to the page.
  expect(page.button().disabled).toBe(false);
  expect(page.button().getAttribute("aria-disabled")).toBe("true");
  await page.retry();
  expect(page.reads()).toBe(before + 1);
  release();
  await waitFor(() => page.text().includes(S.errors.projectConfigUnreadable(FILE, "9")));
  expect(page.button().hasAttribute("aria-disabled")).toBe(false);
});

it("hands the keyboard on to the page when it goes", async () => {
  const page = await open([project("p1", "7")], [project("p1")]);
  await waitFor(() => page.text() !== "");
  page.button().focus();
  await page.retry();
  await waitFor(() => page.text() === "");
  expect(document.activeElement?.id).toBe("page");
});

it("is there for the page's layout until it has closed", async () => {
  let close!: () => void;
  const finished = new Promise<void>((resolve) => (close = resolve));
  // jsdom has no animations: this one runs until the test lets it end. Nor has it media queries:
  // motion is not reduced here.
  Element.prototype.animate = () => ({ finished, cancel: () => {} }) as unknown as Animation;
  window.matchMedia = () => ({ matches: false }) as MediaQueryList;
  const style = document.documentElement.style;
  for (const spring of ["effects-fast", "spatial-fast"])
    style.setProperty(`--duration-spring-${spring}`, "100ms");
  try {
    const page = await open([project("p1", "7")], [project("p1")]);
    await waitFor(() => page.there());
    await page.retry();
    await waitFor(() => page.mended() === 1);
    expect(page.there()).toBe(true);
    close();
    await waitFor(() => !page.there());
    expect(page.text()).toBe("");
  } finally {
    Reflect.deleteProperty(Element.prototype, "animate");
    Reflect.deleteProperty(window, "matchMedia");
    style.removeProperty("--duration-spring-effects-fast");
    style.removeProperty("--duration-spring-spatial-fast");
  }
});

it("tells once that the Project's models can be read, when they can", async () => {
  const told: string[] = [];
  const stop = onModelsChanged((projectId) => told.push(projectId));
  const page = await open([project("p1", "7")], [project("p1", "9")], [project("p1")]);
  await waitFor(() => page.text() !== "");
  await page.retry();
  await waitFor(() => page.text().includes(S.errors.projectConfigUnreadable(FILE, "9")));
  expect(told).toEqual([]);
  await page.retry();
  await waitFor(() => page.text() === "");
  expect(told).toEqual(["p1"]);
  stop();
});

it("leaves the page as it is while words in it are not saved", async () => {
  const told: string[] = [];
  const stop = onModelsChanged((projectId) => told.push(projectId));
  const typed = markUnsaved(null, null);
  try {
    const page = await open([project("p1", "7")], [project("p1")]);
    await waitFor(() => page.text() !== "");
    await page.retry();
    await waitFor(() => page.text() === "");
    expect(told).toEqual(["p1"]);
    expect(page.mended()).toBe(0);
  } finally {
    clearUnsaved(typed);
    stop();
  }
});

it("says nothing about a Project that is not the current one", async () => {
  const page = await open([project("p1"), project("p2", "7")]);
  await waitFor(() => page.current() === "p1");
  expect(page.text()).toBe("");
});
