/**
 * Every page of the app's shell, for the specs that hold one rule on all of them: the window's drag
 * regions, the page headers at every width, the first frame of the sidebar's fold.
 */
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, request } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login, provisionAndLogin } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";

const BASE = process.env.BASE_URL;
const ORG = "folding";

/** The desktop shell's window bridge (packages/desktop/src/preload.ts), as a page sees it. */
export function standInBridge(platform) {
  window.penguinWindow = {
    platform,
    bandHeight: 38,
    isMaximized: () => false,
    onMaximizedChange: () => () => {},
    minimize() {},
    toggleMaximize() {},
    close() {},
    placeWindowButtons() {},
    setVibrancy() {},
    isVibrant: () => false,
    onVibrancyChange: () => () => {},
  };
}

/** Switches the app's company mode on: a setting of the whole installation, left on. */
export async function allowCompanyMode() {
  const admin = await request.newContext();
  await login(admin, ADMIN_ID, ADMIN_PASSWORD);
  const on = await admin.put(`${BASE}/api/admin/settings`, { data: { companyMode: true } });
  expect(on.ok()).toBe(true);
  await admin.dispose();
}

/**
 * Signs in as `user` with one of everything the pages show, and lists the pages: `{ name, path,
 * mode, ready, enter }`. `ready` is in the page once it is drawn; `enter(page)` does what the
 * address does not (a dock opened).
 */
export async function shellPages(page, user, password) {
  await allowCompanyMode();
  await provisionAndLogin(page.request, user, password);
  await setAccountPrefs(page.request, { initialPasswordBannerDismissed: true });
  const ok = async (sent, ...also) => {
    const answer = await sent;
    expect([200, 201, ...also], await answer.text()).toContain(answer.status());
    return answer.json();
  };
  const { projects } = await ok(page.request.get(`${BASE}/api/projects`));
  const project = projects[0].projectId;
  const model = { provider: "custom", modelId: "claude-4-8" };
  await ok(
    page.request.put(`${BASE}/api/projects/${project}/models`, {
      data: {
        defaultModel: model,
        models: [
          { ...model, apiKey: "sk-mock", baseUrl: process.env.MOCK_URL, contextWindow: 200000 },
        ],
      },
    }),
  );
  const chats = [];
  for (const title of [
    "Billing exporter",
    "Refactor the nightly run so that it resumes after it",
    "Weekly notes",
  ]) {
    const { session } = await ok(
      page.request.post(`${BASE}/api/projects/${project}/agents/default_agent/sessions`, {
        data: model,
      }),
    );
    await ok(page.request.patch(`${BASE}/api/sessions/${session.sessionId}`, { data: { title } }));
    chats.push(`/chat/${session.sessionId}`);
  }
  await ok(
    page.request.post(`${BASE}/api/projects/${project}/organizations`, {
      data: { orgId: ORG, name: "Folding", mission: "Fold" },
    }),
    409,
  );
  await ok(
    page.request.post(`${BASE}/api/projects/${project}/organizations/${ORG}/channels`, {
      data: { channelId: "release", name: "发布", purpose: "" },
    }),
    409,
  );
  const dock = (side) => async (page) => {
    const open = page.locator(`.pk-dock[data-side="${side}"][data-state="open"]`);
    // A conversation opens as it was left: with its dock, from the second visit on.
    const toggle = page.getByTestId(`dock-toggle-${side}`);
    // The page that was left goes a moment after this one is shown, and its switches with it.
    await expect(toggle).toHaveCount(1);
    if ((await open.count()) === 0) await toggle.click();
    await expect(open).toBeVisible();
    await page.waitForTimeout(600);
  };
  // A long reply, once: the transcript is there on every later visit.
  const talk = async (page) => {
    const messages = page.locator('[data-slot="message"]');
    await page.waitForTimeout(500);
    if ((await messages.count()) > 0) return;
    await page.getByPlaceholder(/输入消息|Type a message/).fill("scroll bounce test");
    await page.getByRole("button", { name: /^(发送|Send)$/ }).click();
    // Its last paragraph first: right after the click there is no Stop button yet either.
    await expect(page.getByText(/^Paragraph 80\./)).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole("button", { name: /^(停止|Stop)$/ })).toHaveCount(0, {
      timeout: 60_000,
    });
    await writtenOut(page);
  };
  /** SHELL_PAGES="models,usage" looks at these alone, while one of them is worked on. */
  const only = process.env.SHELL_PAGES?.split(",");
  const HEADER = '[data-slot="page-bar-row"] h1';
  const TOOLBAR = "[data-session-toolbar] h1";
  const org = (path) => ({
    name: `company ${path}`,
    path: `/org/${project}/${ORG}/${path}`,
    mode: "company",
    ready: path.startsWith("channels") ? "textarea" : HEADER,
  });
  return [
    { name: "new chat", path: "/chat/new", ready: "textarea" },
    { name: "conversation", path: chats[0], ready: TOOLBAR, enter: talk },
    { name: "right dock", path: chats[1], ready: TOOLBAR, enter: dock("right") },
    { name: "bottom dock", path: chats[2], ready: TOOLBAR, enter: dock("bottom") },
    { name: "agents", path: "/agents", ready: HEADER },
    // Its name stands in the page, under a trail on the bar.
    {
      name: "agent",
      path: "/agents/default_agent",
      ready: '[data-slot="settings-hero-title"]',
    },
    { name: "app center", path: "/apps", ready: HEADER },
    { name: "app window", path: "/benchmark", ready: `[data-window] iframe, ${HEADER}` },
    { name: "terminals", path: "/session-tools/terminal", ready: HEADER },
    { name: "models", path: "/models", ready: HEADER },
    { name: "plugins", path: "/plugins", ready: HEADER },
    { name: "machines", path: "/machines", ready: HEADER },
    { name: "usage", path: "/usage", ready: HEADER },
    { name: "tasks", path: "/tasks", ready: HEADER },
    { name: "settings", path: "/settings/appearance", ready: "[data-slot=settings-hero], h1" },
    org("overview"),
    org("chart"),
    org("tickets"),
    org("calendar"),
    org("finance"),
    org("handbook"),
    org("channels/release"),
  ]
    .map((entry) => ({ mode: "dev", ...entry }))
    .filter(({ name }) => !only || only.includes(name));
}

/**
 * The addresses of the shell's pages as the modules contribute them, each as a pattern: a page that
 * `shellPages` leaves out is found by asking which of these none of its paths matches.
 */
export function shellRoutes() {
  const root = fileURLToPath(new URL("../../../", import.meta.url));
  const read = (files) => files.map((file) => readFileSync(join(root, file), "utf8")).join("\n");
  const modules = read(globSync("{library,plugins}/*/src/web/**/module.ts", { cwd: root }));
  const pages = [...modules.matchAll(/path: "(\/[^"]*)",\s*frame: "shell"/g)].map(
    ([, path]) => path,
  );
  const company = read(
    globSync("library/organization/src/web/company/org-routes.tsx", { cwd: root }),
  );
  const inside = [...company.matchAll(/<Route path="([a-z][^"]*)"/g)].map(([, path]) => path);
  return [...pages, ...inside.map((path) => `/org/:projectId/:orgId/${path}`)].map((path) => ({
    path,
    pattern: new RegExp(
      `^${path
        .replace(/\/:\w+\?/g, "(/[^/]+)?")
        .replace(/:\w+/g, "[^/]+")
        .replace("/*", "(/.*)?")}$`,
    ),
  }));
}

/** Waits until the reply on screen is written out: its last lines come after the run has ended. */
export async function writtenOut(page) {
  const height = () =>
    page.locator('[data-find-region="conversation"]').evaluate((el) => el.scrollHeight);
  let was = await height();
  const grown = async () => {
    const by = (await height()) - was;
    was += by;
    return by;
  };
  await page.waitForTimeout(700);
  await expect.poll(grown, { intervals: [700], timeout: 60_000 }).toBe(0);
}

/**
 * Opens one of `shellPages` with the sidebar open, and waits until it has settled. With `inApp` the
 * app that is running goes there, as one of its links would, instead of being loaded again.
 */
export async function openShellPage(page, entry, { inApp = false } = {}) {
  if (inApp) {
    // The page that was left is still mounted, out of sight.
    const title = () =>
      [...document.querySelectorAll("h1")].find((h1) =>
        h1.checkVisibility({ visibilityProperty: true }),
      )?.textContent ?? null;
    const was = await page.evaluate(title);
    await page.evaluate((path) => {
      history.pushState(null, "", path);
      dispatchEvent(new PopStateEvent("popstate"));
    }, entry.path);
    await expect.poll(() => page.evaluate(title), { message: entry.name }).not.toBe(was);
  } else {
    // `page` is a page, or the frame of one.
    const { request: signedIn } = "page" in page ? page.page() : page;
    await setAccountPrefs(signedIn, { workMode: entry.mode });
    await page.goto(`${BASE}${entry.path}`);
  }
  await expect(page.locator(entry.ready).filter({ visible: true }).first(), entry.name).toBeVisible(
    { timeout: 60_000 },
  );
  await page.evaluate(() => document.fonts.ready);
  await entry.enter?.(page);
  await foldSidebar(page, false);
  await page.waitForTimeout(500);
}

/** Folds or unfolds the sidebar, and waits until it stands. */
export async function foldSidebar(page, folded) {
  const shell = page.locator(`.ui-shell[data-sidebar="${folded ? "collapsed" : "expanded"}"]`);
  if ((await shell.count()) === 0)
    await page.locator('[data-slot="window-nav"] button').first().dispatchEvent("click");
  await expect(shell).toBeVisible();
  await expect(page.locator(".ui-shell[data-folding]")).toHaveCount(0);
}

/**
 * Opens each of `shellPages` once and calls `visit(page, entry)` on it, some of them side by side:
 * each lane has a context of its own, signed in as `page` is, with `script` (a source text) run in
 * its page, and loads the app once for the pages it takes. With `framed` the app runs in a frame
 * whose width the page can set by itself (`frameElement.style.width`), and `visit` gets the frame.
 */
export async function eachShellPage(
  page,
  entries,
  script,
  visit,
  { lanes = 3, framed = false } = {},
) {
  const viewport = page.viewportSize();
  const storageState = await page.context().storageState();
  const failed = [];
  // The mode is the account's, so the lanes share it.
  for (const mode of new Set(entries.map((entry) => entry.mode))) {
    const waiting = entries.filter((entry) => entry.mode === mode);
    await Promise.all(
      Array.from({ length: Math.min(lanes, waiting.length) }, async () => {
        const context = await page.context().browser().newContext({ viewport, storageState });
        const tab = await context.newPage();
        await tab.addInitScript({ content: script });
        let app = tab;
        if (framed) {
          const { width, height } = viewport;
          const body = `<!doctype html><body style="margin:0"><iframe name="app" style="border:0;width:${width}px;height:${height}px"></iframe>`;
          await tab.route("**/frame-of-the-app", (route) =>
            route.fulfill({ contentType: "text/html", body }),
          );
          await tab.goto(`${BASE}/frame-of-the-app`);
          app = tab.frame("app");
        }
        let inApp = false;
        for (let entry = waiting.shift(); entry !== undefined; entry = waiting.shift()) {
          // One page that does not open is told with the rest, once they have been seen.
          try {
            // The visit before may have left the frame narrow, where a page's title stands elsewhere.
            if (framed)
              await app.evaluate(
                (to) => (window.frameElement.style.width = `${to}px`),
                viewport.width,
              );
            await openShellPage(app, entry, { inApp });
            inApp = true;
            await visit(app, entry);
          } catch (error) {
            failed.push(`${entry.name}: ${error.message}`);
            inApp = false;
          }
        }
        await context.close();
      }),
    );
  }
  expect(failed).toEqual([]);
}
