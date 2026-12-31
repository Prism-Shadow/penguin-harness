/** What every scene shares: a Workspace's conversations, and the ways into an app. */
import { readFileSync } from "node:fs";
import path from "node:path";
import { assistant, begin, call, end, past, user } from "../records.mjs";
import { APPS } from "../stage.mjs";

const AGENT = "default_agent";

const row = (sessionId, title, workspace, minutes, now) => {
  const at = new Date(now - minutes * 60_000).toISOString();
  return { sessionId, title, workspace, createdAt: at, lastActiveAt: at };
};

/**
 * A scene around one conversation: `history` is what it says when the film begins, `others` the
 * titles of the conversations below it, and `media` the Workspace's files, each from apps/.
 */
export function scene({ copy, id, folder, history, now, running = true, media = {}, ...rest }) {
  const workspace = `/home/demo/projects/${folder}`;
  const text = (file) =>
    file.endsWith(".mp4") ? "" : readFileSync(path.resolve(APPS, file), "utf8");
  return {
    user: copy.user,
    project: copy.project,
    sidebar: 236,
    apps: [],
    media,
    files: Object.fromEntries(Object.entries(media).map(([name, file]) => [name, text(file)])),
    sessions: [
      {
        row: {
          ...row(id, copy.title, workspace, 0, now),
          status: running ? "running" : "idle",
        },
        history: past(history, now),
      },
      ...copy.others.map((title, i) => ({
        row: row(`${id}-${i}`, title, workspace, [55, 60 * 26, 60 * 50][i], now),
        history: past([user(title), assistant(title)], now),
      })),
    ],
    ...rest,
  };
}

/** A tool call with its request around it, as a history or a stream carries it. */
export const step = (id, name, args) => [begin(), call(id, name, args), end()];
export const exec = (id, description, cmd) => step(id, "exec_command", { cmd, description });

export const launcher = (page) => page.getByTestId("dock-launcher");
export const launcherApps = (page) => page.getByTestId("dock-launcher-open-app-center");
export const appTile = (id) => (page) => page.locator(`li[data-app="${AGENT}/${id}"] > button`);
/** Something inside the scene's app. */
export const inApp = (id, selector) => (page) =>
  page.frameLocator(`iframe[src*="/workbenches/${id}/"]`).locator(selector).first();

/** The side panel's switch in the conversation's header. */
export const panel = (page) => page.getByTestId("dock-toggle-right");
const startTile = (page) => page.locator('[data-launch-key="app-center"]').first();

/** The app is already open beside the conversation when the film begins: by the panel's own page. */
export async function openApp(stage, id) {
  for (let i = 0; i < 4 && !(await startTile(stage.page).isVisible()); i += 1) {
    await stage.click(panel);
    await stage.page.waitForTimeout(600);
  }
  await stage.click(startTile);
  await stage.click(appTile(id));
  await stage
    .click((page) => page.locator('[data-testid^="dock-tab-close"]').first())
    .catch(() => undefined);
}
