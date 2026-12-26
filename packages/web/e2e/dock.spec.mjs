/**
 * The dock system (features/dock) and the chat toolbar's two dock toggles: every side
 * element — subagents panel, Workspace files, Memory, Trace, the command-line terminal — is a
 * tab in the right or bottom dock.
 * - the toolbar has exactly two pull-open buttons; an opened dock with no tabs shows its
 *   start page (what can open here: in a conversation's right dock, the "+" menu's Session
 *   tools), and each dock's own "+" menu adds more tabs;
 * - Ctrl+` focuses the terminal and accepts the first command while attaching; the shell
 *   keeps running once its tab closes, and native and asynchronous pastes on reopen reach its
 *   program whole, bracketed and in the order they were made;
 * - an arrow typed before the first screen restore uses the foreground application's cursor mode;
 * - the terminal panel holds the conversation's shells as tabs of its own: its "+" starts
 *   another and shows it, a shell tab's × asks and kills the shell, and killing the last one
 *   leaves an empty group ready for the next explicit create;
 * - tabs of different kinds mix in one strip with always-visible per-tab ×s: a panel
 *   tab's × closes the panel, and the last tab closing leaves the dock open on its start page,
 *   which the toolbar's toggle still puts away;
 * - a whole dock moves to the other edge via its header button, a single tab via drag
 *   onto the drop targets;
 * - after configuring a model and sending the first message, Files can move to the bottom
 *   and enter fullscreen immediately, even when the original draft page is still mounted;
 * - the Memory tool opened from the Shortcuts menu lists the Session's memory in one request; an
 *   opened memory says its sentence once and is deleted from there; and a listing
 *   that cannot be read shows its failure and report instead of waiting forever (reopened from
 *   the start page its closed tab left);
 * - an explicit button expands the right dock across the Session, or the bottom dock up to its
 *   toolbar. Dragging the divider only resizes the dock and keeps the conversation usable;
 * - the arrangement is PER CONVERSATION (each one manages its own tabs, browser-window
 *   style) and survives a reload; the bottom dock's height ratio is a global preference;
 * - a shell belongs to the conversation that opened it: another conversation's terminal panel
 *   never lists it and starts a shell of its own, while the owner's panel lists its shell opened
 *   elsewhere; a draft has no Session, so Ctrl+` starts nothing there;
 * - a new shell starts in the conversation's Workspace, not the home directory;
 * - a failed shell create surfaces as an error toast instead of silence.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { watchSocket } from "./api-socket.mjs";
import { moveDock } from "./move-dock.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const U = "dockuser";
const P = "password123";

/** The key the browser itself pastes with; the terminal leaves it alone (terminal-clipboard.ts). */
const PASTE = process.platform === "darwin" ? "Meta+V" : "Control+Shift+V";

/**
 * A Project without model credentials pops the onboarding overlay (fixed inset-0) as soon
 * as /chat loads, which would swallow every click on the dock; configure the mock model
 * first, like the other app-shell specs do.
 */
async function configureProjectModel(request, { setDefault = true } = {}) {
  const projectId = (await (await request.get(`${BASE}/api/projects`)).json()).projects[0]
    .projectId;
  const put = await request.put(`${BASE}/api/projects/${projectId}/models`, {
    data: {
      ...(setDefault && { defaultModel: { provider: "custom", modelId: "claude-4-8" } }),
      models: [
        {
          provider: "custom",
          modelId: "claude-4-8",
          apiKey: "sk-mock",
          baseUrl: MOCK,
          contextWindow: 200000,
        },
      ],
    },
  });
  expect(put.ok(), "put models").toBeTruthy();
  return projectId;
}

async function createSession(request, projectId) {
  const res = await request.post(
    `${BASE}/api/projects/${projectId}/agents/default_agent/sessions`,
    { data: { provider: "custom", modelId: "claude-4-8" } },
  );
  expect(res.ok(), "create session").toBeTruthy();
  return (await res.json()).session.sessionId;
}

/**
 * Each test starts from zero terminals, so the shell counts and seq numbers it reads are its
 * own; kill is async (SIGHUP → pty exit), so poll until none is alive. The persisted
 * arrangement is per-browser-context (fresh per test), so only the server-side shells need
 * cleaning.
 */
async function killAllTerminals(request) {
  const { terminals } = await (await request.get(`${BASE}/api/terminals`)).json();
  for (const t of terminals) await request.delete(`${BASE}/api/terminals/${t.id}`);
  await expect
    .poll(
      async () => {
        const res = await (await request.get(`${BASE}/api/terminals`)).json();
        return res.terminals.filter((t) => t.alive).length;
      },
      { timeout: 10000 },
    )
    .toBe(0);
}

// A hidden dock stays in the DOM at zero size (its panels keep their state), so "on
// screen" is data-open, not the node's presence.
const dockAt = (page, position) =>
  page.locator(`[data-testid="dock"][data-position="${position}"][data-open="true"]`);
const anyDock = (page) => page.locator('[data-testid="dock"][data-open="true"]');
const terminalBody = (page) => page.locator('[data-testid="dock-terminal-body"]:visible');
const screenText = (page) => terminalBody(page).locator(".xterm-rows").innerText();

/**
 * A Session tool's tab: what a conversation's right dock opens from its start page and its "+",
 * keyed by the tool's page rather than the panel's id.
 */
const toolTab = (scope, kind) =>
  scope.locator(
    // A key pressed before the page knows its tools opens the panel under its plain name.
    `[data-testid="dock-tab"]:is([data-tab-id^=":app:session-tool/${kind}/"], [data-tab-id="${kind}"])`,
  );

/** Pastes from the terminal's own menu, which gives the keyboard back to it. */
async function pasteFromMenu(page) {
  await terminalBody(page).locator(".xterm-screen").click({ button: "right" });
  await page.getByRole("menuitem", { name: /^粘贴/ }).click();
  await expect(terminalBody(page).locator(".xterm-helper-textarea")).toBeFocused();
}

/** Pull a dock open from the toolbar and pick an element on its start page. */
async function openViaPicker(page, position, kind) {
  await page.getByTestId(`dock-toggle-${position}`).filter({ visible: true }).click();
  // The other dock may be open on its own start page.
  await page
    .locator(`[data-testid="dock"][data-position="${position}"][data-open="true"]`)
    .getByTestId(`dock-pick-${kind}`)
    .click();
}

/** The terminal panel's tabs, one per shell of the conversation (their data-tab-id is the shell's id). */
const shellTabs = (page) => page.locator('[data-testid="terminal-tab"]');

/** A shell tab's × asks first (an easy mis-click); confirm through the dialog. */
async function killTabConfirmed(page, tabLocator) {
  // The kit's DockTab: the × is the tab's sibling inside its [data-slot="dock-tab"] wrapper.
  await tabLocator.locator("xpath=..").locator('[data-slot="dock-tab-close"]').click();
  await page.getByRole("alertdialog").getByRole("button", { name: "关闭此终端" }).click();
}

async function runInTerminal(page, command) {
  await terminalBody(page).locator(".xterm-screen").click();
  await page.keyboard.type(command);
  await page.keyboard.press("Enter");
}

/** Holds the real attach request until the focused xterm has received the test's input. */
async function holdTerminalLookup(page) {
  const attach = Promise.withResolvers();
  await page.route(
    /\/api\/terminals\/[^/?]+$/,
    async (route) => {
      await attach.promise;
      await route.continue();
    },
    { times: 1 },
  );
  return attach.resolve;
}

/**
 * Waits until the shown terminal is really at a prompt (see terminal.spec.mjs). The
 * sentinel is typed quote-split (echo TA''G) so the command's own echo never contains the
 * tag, and matched at end-of-line: a resize reflow right after attach can glue the echoed
 * command and its output onto one DOM row, where a ^tag$ match would never fire.
 */
async function waitForShell(page, tag) {
  await expect(page.locator('[data-testid="dock-terminal-body"][data-status="ready"]')).toBeVisible(
    { timeout: 20000 },
  );
  await runInTerminal(page, `echo ${tag.slice(0, 2)}''${tag.slice(2)}`);
  await expect.poll(() => screenText(page), { timeout: 30000 }).toMatch(new RegExp(`${tag}$`, "m"));
}

test("Ctrl+` opens the terminal group in the right dock; closing its tab keeps it running, reopening reattaches", async ({
  page,
}) => {
  await provisionAndLogin(page.request, U, P);
  const projectId = await configureProjectModel(page.request);
  await killAllTerminals(page.request);
  // A draft has no Session to own a shell: the shortcut is not taken there (the count of live
  // shells below would read 2 if it had started one).
  await page.goto(`${BASE}/chat/new`);
  await expect(page.locator("aside")).toBeVisible({ timeout: 20000 });
  await page.keyboard.press("Control+Backquote");
  await expect(anyDock(page)).toHaveCount(0);

  const sessionId = await createSession(page.request, projectId);
  await page.goto(`${BASE}/chat/${sessionId}`);
  await page.getByPlaceholder(/输入消息/).waitFor();
  const attach = await holdTerminalLookup(page);
  // Open with the keyboard, like Codex/VS Code.
  await page.keyboard.press("Control+Backquote");
  await expect(dockAt(page, "right")).toBeVisible({ timeout: 10000 });
  await expect(shellTabs(page)).toHaveCount(1, { timeout: 20000 });
  await expect(terminalBody(page).locator(".xterm-helper-textarea")).toBeFocused({
    timeout: 20000,
  });
  await page.keyboard.type("echo FOC");
  attach();
  await page.keyboard.type("USED_''TERMINAL");
  await page.keyboard.press("Enter");
  await expect.poll(() => screenText(page)).toContain("FOCUSED_TERMINAL");
  // A real foreground program should receive Ctrl+B (0x02), including when it is the sidebar shortcut.
  await runInTerminal(
    page,
    `node -e "process.stdin.setRawMode(true);console.log('KEY_'+'READY');process.stdin.once('data',b=>{console.log('BYTE_'+b[0]);process.exit()})"`,
  );
  await expect.poll(() => screenText(page)).toContain("KEY_READY");
  await page.keyboard.press("Control+b");
  await expect.poll(() => screenText(page)).toContain("BYTE_2");
  await runInTerminal(page, "echo DOCK_KEEPS_RUNNING");
  await expect.poll(() => screenText(page), { timeout: 15000 }).toContain("DOCK_KEEPS_RUNNING");
  // A program that asks for bracketed paste and prints what it was sent, at each full stop: a
  // paste's brackets as < and >, its line breaks as /. The shell's own line editor won't do: the
  // bash of macOS (3.2) knows no bracketed paste.
  await runInTerminal(
    page,
    `node -e "process.stdin.setRawMode(true);process.stdout.write('\\x1b[?2004h'+'PASTE_'+'READY\\n');let got='';process.stdin.on('data',b=>{got+=b;if(got.endsWith('.')){console.log('SENT='+got.slice(0,-1).replaceAll('\\x1b[200~','<').replaceAll('\\x1b[201~','>').replaceAll('\\r','/'));got=''}})"`,
  );
  await expect.poll(() => screenText(page)).toContain("PASTE_READY");

  // Close the terminal's tab: the dock stays, on its start page, and the shell keeps running.
  await toolTab(dockAt(page, "right"), "terminal")
    .locator('xpath=../*[@data-slot="dock-tab-close"]')
    .click();
  await expect(dockAt(page, "right").getByTestId("dock-picker")).toBeVisible();
  await expect
    .poll(async () => {
      const res = await (await page.request.get(`${BASE}/api/terminals`)).json();
      return res.terminals.filter((t) => t.alive).length;
    })
    .toBe(1);

  // Ctrl+` restores the same shell — the marker typed before the close is still on screen.
  const reattach = await holdTerminalLookup(page);
  await page.keyboard.press("Control+Backquote");
  await expect(dockAt(page, "right")).toBeVisible();
  await expect(terminalBody(page).locator(".xterm-helper-textarea")).toBeFocused();
  await page.evaluate(() => navigator.clipboard.writeText("alpha\nbeta"));
  await page.keyboard.type("L");
  await page.keyboard.press(PASTE);
  await page.evaluate(async () => {
    await navigator.clipboard.writeText("clip");
    const read = navigator.clipboard.readText.bind(navigator.clipboard);
    const gate = Promise.withResolvers();
    window.releaseClipboard = gate.resolve;
    navigator.clipboard.readText = () => {
      const text = read();
      return gate.promise.then(() => text);
    };
  });
  await pasteFromMenu(page);
  await page.keyboard.type("R");
  reattach();
  await expect.poll(() => screenText(page), { timeout: 20000 }).toContain("DOCK_KEEPS_RUNNING");
  await page.evaluate(() => window.releaseClipboard());
  await page.keyboard.type(".");
  await expect.poll(() => screenText(page)).toContain("SENT=L<alpha/beta><clip>R");
  await page.evaluate(() => {
    navigator.clipboard.readText = () =>
      Promise.reject(new DOMException("Denied", "NotAllowedError"));
  });
  await pasteFromMenu(page);
  await page.keyboard.type("after.");
  await expect.poll(() => screenText(page)).toContain("SENT=after");

  // A shell tab's × (always visible) asks first — killing ends the shell for real — and
  // confirming kills it and leaves the empty group available.
  await killTabConfirmed(page, shellTabs(page));
  await expect(shellTabs(page)).toHaveCount(0);
  await expect(page.getByTestId("terminal-new-tab")).toBeVisible();
  await expect
    .poll(
      async () => {
        const res = await (await page.request.get(`${BASE}/api/terminals`)).json();
        return res.terminals.filter((t) => t.alive).length;
      },
      { timeout: 10000 },
    )
    .toBe(0);
});

test("an opening terminal sends cursor keys in the foreground program's mode", async ({ page }) => {
  await provisionAndLogin(page.request, U, P);
  const project = await configureProjectModel(page.request);
  await killAllTerminals(page.request);
  const session = await createSession(page.request, project);
  await page.goto(`${BASE}/chat/${session}`);
  await page.getByPlaceholder(/输入消息/).waitFor();
  await page.keyboard.press("Control+Backquote");
  await waitForShell(page, "BEFORE_KEYS");
  // Enable application cursor keys and report the input received by the real foreground PTY.
  await runInTerminal(
    page,
    `node -e "process.stdin.setRawMode(true);process.stdout.write('\\x1b[?1h'+'MODE_'+'READY\\n');let bytes='';process.stdin.on('data',b=>console.log('HEX_'+(bytes+=b.toString('hex'))))"`,
  );
  await expect.poll(() => screenText(page)).toContain("MODE_READY");
  await toolTab(dockAt(page, "right"), "terminal")
    .locator('xpath=../*[@data-slot="dock-tab-close"]')
    .click();
  await expect(dockAt(page, "right").getByTestId("dock-picker")).toBeVisible();
  const attach = await holdTerminalLookup(page);
  await page.keyboard.press("Control+Backquote");
  await expect(terminalBody(page).locator(".xterm-helper-textarea")).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Control+ArrowUp");
  const ime = await page.context().newCDPSession(page);
  await ime.send("Input.imeSetComposition", { text: "界", selectionStart: 1, selectionEnd: 1 });
  await ime.send("Input.insertText", { text: "界" });
  await ime.detach();
  attach();
  const early = Buffer.from("\x1bOA\x1b[1;5A界").toString("hex");
  await expect.poll(() => screenText(page)).toContain("HEX_" + early);
  await page.keyboard.press("ArrowUp");
  await expect.poll(() => screenText(page)).toContain("HEX_" + early + "1b4f41");
  await killTabConfirmed(page, shellTabs(page));
});

test("two toolbar toggles: an opened empty dock shows its start page; hiding keeps tabs", async ({
  page,
}) => {
  await provisionAndLogin(page.request, U, P);
  const projectId = await configureProjectModel(page.request);
  await killAllTerminals(page.request);
  const sessionId = await createSession(page.request, projectId);
  await page.goto(`${BASE}/chat/${sessionId}`);
  await page.getByPlaceholder(/输入消息/).waitFor();

  // Exactly two dock buttons, both reading closed; no per-element toolbar icons.
  await expect(page.getByTestId("dock-toggle-bottom")).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("dock-toggle-right")).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("panels-toolbar").locator("button")).toHaveCount(2);

  // Pull open the right dock: its start page lists every element; picking Trace opens its tool.
  await page.getByTestId("dock-toggle-right").click();
  const right = dockAt(page, "right");
  await expect(right.getByTestId("dock-picker")).toBeVisible();
  for (const kind of ["app-center", "agents", "terminal", "workspace", "memory", "trace"]) {
    await expect(right.getByTestId(`dock-pick-${kind}`)).toBeVisible();
  }
  await right.getByTestId("dock-pick-trace").click();
  await expect(toolTab(right, "trace")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("dock-toggle-right")).toHaveAttribute("aria-pressed", "true");

  // The bottom dock opens independently — both docks on screen at once.
  await openViaPicker(page, "bottom", "memory");
  await expect(
    dockAt(page, "bottom").locator('[data-tab-id="memory"][aria-selected="true"]'),
  ).toBeVisible();
  await expect(anyDock(page)).toHaveCount(2);

  // Toggling the right dock hides it (tab kept); reopening comes back on the tab, not the start page.
  await page.getByTestId("dock-toggle-right").click();
  await expect(dockAt(page, "right")).toHaveCount(0);
  await page.getByTestId("dock-toggle-right").click();
  await expect(toolTab(right, "trace")).toHaveAttribute("aria-selected", "true");
  await expect(right.getByTestId("dock-picker")).toHaveCount(0);

  // A tab's × closes it; the last one leaves the dock open on its start page, at its width
  // (measured once the reopening has settled, and again before anything could animate), and
  // only the dock's own toggle puts it away.
  await right.evaluate((el) =>
    // One that something newer cut short has ended too.
    Promise.allSettled(el.getAnimations({ subtree: true }).map((a) => a.finished)),
  );
  const width = (await right.boundingBox()).width;
  await toolTab(right, "trace").locator('xpath=../*[@data-slot="dock-tab-close"]').click();
  await expect(right.getByTestId("dock-picker")).toBeVisible();
  expect(Math.abs((await right.boundingBox()).width - width)).toBeLessThan(2);
  await expect(page.getByTestId("dock-toggle-right")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("dock-toggle-right").click();
  await expect(dockAt(page, "right")).toHaveCount(0);
  await expect(page.getByTestId("dock-toggle-right")).toHaveAttribute("aria-pressed", "false");
});

test("the Session toolbar and bottom dock share the middle column; resizing never opens fullscreen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await provisionAndLogin(page.request, U, P);
  const projectId = await configureProjectModel(page.request);
  const sessionId = await createSession(page.request, projectId);
  await page.goto(`${BASE}/chat/${sessionId}`);
  const composer = page.getByPlaceholder(/输入消息/);
  await composer.fill("Draft kept while resizing");
  const host = page.locator("[data-window][data-dock-host]:visible");
  const middle = host.locator("[data-session-column]");
  const toolbar = host.locator("[data-session-toolbar]");
  const heading = toolbar.locator("[data-fold-title]");
  const search = page.locator('[data-slot="window-nav"] button').last();
  const handle = host.locator('[data-testid="dock-resizer"][aria-orientation="vertical"]');
  const right = dockAt(page, "right");
  const bottom = dockAt(page, "bottom");
  await openViaPicker(page, "right", "trace");
  await openViaPicker(page, "bottom", "memory");
  // The Trace tool has an address of its own; resizing never leaves it.
  const location = page.url();

  const edges = async (locator) =>
    locator.evaluate((element) => {
      const { left, right, top, bottom, width } = element.getBoundingClientRect();
      return { left, right, top, bottom, width };
    });
  // Measure every presented width, including frames between the viewport change and
  // the next pointer press while the previous dock size is still transitioning.
  const observed = await middle.evaluateHandle((element) => {
    let minimum = element.getBoundingClientRect().width;
    const observer = new ResizeObserver(() => {
      minimum = Math.min(minimum, element.getBoundingClientRect().width);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      return minimum;
    };
  });
  for (const width of [1440, 1280, 1025, 1024]) {
    await page.setViewportSize({ width, height: 900 });
    await expect
      .poll(async () => {
        const [app, column, bar, title, side, divider, lower, nav] = await Promise.all(
          [host, middle, toolbar, heading, right, handle, bottom, search].map(edges),
        );
        return Math.max(
          Math.abs(app.top - side.top),
          Math.abs(app.bottom - side.bottom),
          Math.abs(column.right - side.left),
          Math.abs(bar.right - side.left),
          Math.abs(lower.right - side.left),
          Math.abs(column.left - app.left),
          // The title starts with the column, or after the window's buttons with the sidebar hidden.
          app.left - title.left,
          title.left - Math.max(app.left, nav.right) - 24,
          // The divider lies over the edge: one grabs the line one sees.
          divider.left - side.left,
          side.left - divider.right,
        );
      })
      .toBeLessThan(2);
    const before = await edges(handle);
    await page.mouse.move(before.left + 2, 300);
    await page.mouse.down();
    await page.mouse.move(1, 300, { steps: 10 });
    await page.mouse.up();
    await expect(right).not.toHaveAttribute("data-fullscreen");
    expect((await edges(middle)).width).toBeGreaterThanOrEqual(320);
    await expect(composer).toHaveValue("Draft kept while resizing");
    expect(page.url()).toBe(location);
  }
  expect(await observed.evaluate((finish) => finish())).toBeGreaterThanOrEqual(320);
  await page.setViewportSize({ width: 1280, height: 900 });
  const info = toolbar.getByRole("button", { name: /会话信息$/ });
  await info.focus();
  await page.keyboard.press("Enter");
  await expect(info).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(info).toHaveAttribute("aria-expanded", "false");
  await expect(info).toBeFocused();

  // The explicit button covers the entire content column, with the same tab and draft underneath.
  await right.getByTestId("dock-fullscreen").click();
  await expect(right).toHaveAttribute("data-fullscreen", "full");
  const app = await edges(host);
  const side = await edges(right.locator("[data-dock-content]"));
  expect(
    Math.abs(app.left - side.left) +
      Math.abs(app.top - side.top) +
      Math.abs(app.bottom - side.bottom),
  ).toBeLessThan(3);
  await expect(handle).toHaveCount(0);
  // Backward tabbing from the dock reaches the navigation without visiting the
  // covered Session toolbar, composer or bottom dock.
  const nav = page.locator('[data-slot="sidebar-container"]:visible');
  for (let step = 0; step < 30; step++) {
    await page.keyboard.press("Shift+Tab");
    expect(await middle.evaluate((el) => el.contains(document.activeElement))).toBe(false);
    if (await nav.evaluate((el) => el.contains(document.activeElement))) break;
  }
  expect(await nav.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  // The switches stand over it and still answer: its own puts it away, and brings it back docked.
  const own = page.getByTestId("dock-toggle-right");
  await own.click();
  await expect(right).toHaveCount(0);
  await own.click();
  await expect(right).toHaveAttribute("data-state", "open");
  await expect(right).not.toHaveAttribute("data-fullscreen");
  await info.focus();
  await page.keyboard.press("Enter");
  await expect(info).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(toolTab(right, "trace")).toHaveAttribute("aria-selected", "true");
  await bottom.getByTestId("dock-fullscreen").click();
  await expect(bottom).toHaveAttribute("data-fullscreen", "full");
  const lower = await edges(bottom.locator("[data-dock-content]"));
  // It fills the column under the title and the App's own notice (the initial password's).
  const title = await edges(toolbar);
  const notice = await edges(page.locator("[data-shell-notices]"));
  expect(notice.top).toBeGreaterThanOrEqual(title.bottom - 1);
  expect(Math.abs(notice.bottom - lower.top) + Math.abs(title.right - lower.right)).toBeLessThan(3);
  await bottom.getByTestId("dock-fullscreen").click();
  await page.getByTestId("dock-toggle-right").click();
  await expect
    .poll(async () => Math.abs((await edges(host)).width - (await edges(middle)).width))
    .toBeLessThan(2);
  await expect(composer).toHaveValue("Draft kept while resizing");
});

test("tabs of every kind share a dock: switch, close a panel tab, terminals numbered", async ({
  page,
}) => {
  await provisionAndLogin(page.request, U, P);
  const projectId = await configureProjectModel(page.request);
  await killAllTerminals(page.request);
  const sessionId = await createSession(page.request, projectId);
  await page.goto(`${BASE}/chat/${sessionId}`);
  await page.getByPlaceholder(/输入消息/).waitFor();

  await openViaPicker(page, "right", "workspace");
  const right = dockAt(page, "right");
  await expect(toolTab(right, "workspace")).toHaveAttribute("aria-selected", "true");

  // The right-side shortcut opens this conversation's terminal group. Creating a shell is explicit.
  await right.getByTestId("dock-add").click();
  await page.getByTestId("dock-add-terminal").click();
  const terminalTab = right.locator(
    `[data-tab-id=":app:session-tool/terminal/${projectId}//${sessionId}"]`,
  );
  await expect(terminalTab).toHaveAttribute("aria-selected", "true");
  await expect(shellTabs(page)).toHaveCount(1);
  await waitForShell(page, "MIXED_DOCK");
  // The dock's strip lists both panels; the shell's own tab carries its stable `N:` seq prefix.
  await expect(right.locator('[data-testid="dock-tab"]')).toHaveCount(2);
  await expect(shellTabs(page)).toHaveCount(1);
  await expect(shellTabs(page).first()).toContainText(/^\d+:/);

  // Tab click switches; the terminal's view survives being covered (still attached below).
  await toolTab(right, "workspace").click();
  await expect(toolTab(right, "workspace")).toHaveAttribute("aria-selected", "true");
  await expect(right.getByRole("button", { name: "刷新" })).toBeVisible();
  await terminalTab.click();
  await expect.poll(() => screenText(page), { timeout: 20000 }).toContain("MIXED_DOCK");

  // A panel tab's × closes just the panel; the terminal tab remains, dock stays.
  await toolTab(right, "workspace").locator('xpath=../*[@data-slot="dock-tab-close"]').click();
  await expect(right.locator('[data-testid="dock-tab"]')).toHaveCount(1);
  await expect(right).toBeVisible();
  await killAllTerminals(page.request);
});

test("Files moves to the bottom and enters fullscreen after the first chat reply", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await provisionAndLogin(page.request, "dockfirstreply", P);
  await setAccountPrefs(page.request, { lang: "en", initialPasswordBannerDismissed: true });
  await page.goto(`${BASE}/chat/new`);
  const openModels = page.getByRole("button", { name: /^(Add an API key|Open Models)$/ });
  const fromWorkbenchGuide = (await openModels.innerText()).includes("Open Models");
  // Models reads the fixture provider on arrival. The API-key flow then opens the defaults
  // dialog itself; after the workbench guide they are the page's first entry.
  await configureProjectModel(page.request, { setDefault: false });
  await openModels.click();
  await expect(page).toHaveURL(/\/models$/);
  if (fromWorkbenchGuide) {
    await page.getByRole("button", { name: "Used by default", exact: true }).click();
  }
  const preferences = fromWorkbenchGuide
    ? page.locator('[data-slot="list-detail-content"]')
    : page.getByRole("dialog", { name: "Default model settings" });
  await preferences.locator('[data-default-row="chat"] button').click();
  await page.getByRole("option", { name: /claude-4-8/ }).click();
  if (!fromWorkbenchGuide) await preferences.getByRole("button", { name: "Done" }).click();
  await page
    .getByRole("complementary")
    .getByRole("button", { name: "New chat", exact: true })
    .click();
  const input = page.locator('[data-slot="composer"]:visible textarea');
  await input.fill("auth dead test");
  await input.press("Enter");
  await expect(page.getByText("Auth restored; hello again.", { exact: true })).toBeVisible();
  await openViaPicker(page, "right", "workspace");
  await moveDock(dockAt(page, "right"));
  const bottom = dockAt(page, "bottom");
  expect((await bottom.boundingBox()).height).toBeGreaterThan(24);
  await bottom.getByTestId("dock-fullscreen").click();
  await expect(bottom).toHaveAttribute("data-fullscreen", "full");
  await expect(toolTab(bottom, "workspace")).toHaveAttribute("aria-selected", "true");
});

test("the Memory tool opened from Shortcuts lists the Agent's memory; a listing that fails says so", async ({
  page,
}) => {
  await provisionAndLogin(page.request, "dockmemory", P);
  await setAccountPrefs(page.request, { lang: "en", initialPasswordBannerDismissed: true });
  const projectId = await configureProjectModel(page.request);
  // One topic in the Agent's own scope, written the way a user uploads one: the scope import.
  const memory = `${BASE}/api/projects/${projectId}/agents/default_agent/memory`;
  const [scope] = (await (await page.request.get(memory)).json()).scopes;
  const imported = await page.request.post(
    `${memory}/scopes/${encodeURIComponent(scope.scopeKey)}/import`,
    {
      data: {
        payload: {
          format: "penguin-memory-scope",
          version: 1,
          scopeKey: scope.scopeKey,
          kind: scope.kind,
          exportedAt: "2026-11-26T00:00:00.000Z",
          index: "- [Tea](tea.md) — prefers green tea\n",
          files: [
            { name: "tea.md", content: "---\nname: tea\ndescription: Prefers green tea\n---\n" },
            {
              name: "cups.md",
              content:
                "---\nname: cups\ndescription: Counts cups in twos\n---\n\nCounts cups in twos.\n\n" +
                "**Why:** The tray holds pairs.\n**How to apply:** Round up.\n",
            },
          ],
        },
      },
    },
  );
  expect(imported.ok(), "import memory").toBeTruthy();
  const sessionId = await createSession(page.request, projectId);
  const socket = await watchSocket(page);
  const panel = page.locator('[data-testid="dock"]:visible');
  const tool = panel.locator('[data-testid="dock-tab"][data-tab-id^=":app:session-tool/memory"]');
  const openFromShortcuts = async () => {
    await page.getByRole("button", { name: "Shortcuts", exact: true }).click();
    await page.getByTestId("dock-launcher-open-memory").click();
    await expect(tool).toBeVisible();
  };

  await page.goto(`${BASE}/chat/${sessionId}`);
  await openFromShortcuts();
  await expect(panel.getByText("Prefers green tea", { exact: true })).toBeVisible();
  await expect(panel.locator('[data-slot="skeleton"], [data-slot="spinner"]')).toHaveCount(0);

  const listing = `/api/projects/${projectId}/agents/default_agent/memory/sessions/${sessionId}`;
  expect(
    socket.calls.filter((call) => call.path.includes("/memory")).map((call) => call.path),
  ).toEqual([listing]);

  // Opened, a memory says its sentence once, with the reason and the use apart, and goes from here.
  const sentence = panel.getByText("Counts cups in twos", { exact: true });
  // A row is a button, and a button centres its words: a sentence over two lines starts at the left.
  await expect(sentence).toHaveCSS("text-align", "start");
  await sentence.click();
  await expect(panel.getByRole("heading", { name: "Counts cups in twos" })).toBeVisible();
  await expect(panel.getByText(/Counts cups in twos/)).toHaveCount(1);
  await expect(panel.locator("dt").filter({ hasText: "Why" })).toBeVisible();
  await expect(panel.locator("dd").filter({ hasText: "The tray holds pairs." })).toBeVisible();
  await expect(panel.getByRole("button", { name: "Edit", exact: true })).toBeVisible();
  await panel.getByRole("button", { name: "Delete", exact: true }).click();
  const question = page.getByRole("alertdialog");
  await expect(question).toContainText("Counts cups in twos");
  await question.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(panel.getByText("Prefers green tea", { exact: true })).toBeVisible();
  await expect(panel.getByText("Counts cups in twos", { exact: true })).toHaveCount(0);

  // The same tool, reopened from the start page its closed tab left while the Agent's memory
  // cannot be read: the failure and its report take the list's place, and nothing is left
  // waiting.
  await tool.locator('xpath=../*[@data-slot="dock-tab-close"]').click();
  await expect(tool).toHaveCount(0);
  socket.answer("GET", listing, {
    status: 500,
    body: { error: { code: "internal", message: "memory unreadable" } },
  });
  await panel.getByTestId("dock-pick-memory").click();
  await expect(tool).toBeVisible();
  await expect(panel.locator("[data-report-issue]")).toBeVisible();
  await expect(panel.getByText("Prefers green tea", { exact: true })).toHaveCount(0);
  await expect(panel.locator('[data-slot="skeleton"], [data-slot="spinner"]')).toHaveCount(0);
});

test("a whole dock moves to the other edge; a single tab moves by drag, onto the place drawn for it", async ({
  page,
}) => {
  await provisionAndLogin(page.request, U, P);
  const projectId = await configureProjectModel(page.request);
  await killAllTerminals(page.request);
  const sessionId = await createSession(page.request, projectId);
  await page.goto(`${BASE}/chat/${sessionId}`);
  await page.getByPlaceholder(/输入消息/).waitFor();

  await openViaPicker(page, "right", "workspace");
  const right = dockAt(page, "right");
  await right.getByTestId("dock-add").click();
  await page.getByTestId("dock-add-trace").click();
  await expect(right.locator('[data-testid="dock-tab"]')).toHaveCount(2);
  const traceTab = `[data-tab-id=":app:session-tool/trace/${projectId}//${sessionId}"]`;
  await expect(right.locator(traceTab)).toHaveAttribute("aria-selected", "true");

  // From the "+" menu: the whole dock (both tabs) onto the bottom edge.
  await moveDock(right);
  await expect(dockAt(page, "right")).toHaveCount(0);
  const bottom = dockAt(page, "bottom");
  await expect(bottom.locator('[data-testid="dock-tab"]')).toHaveCount(2);
  // The shown tab (trace, active before the move) stays the shown tab after it.
  await expect(bottom.locator(traceTab)).toHaveAttribute("aria-selected", "true");

  // Out of the strip the tab goes with the hand, and the one place it can go to is drawn.
  const wsTab = toolTab(bottom, "workspace");
  const picture = page.locator(".pk-drag-picture");
  const landing = page.getByTestId("dock-landing");
  const layer = (el) => el.evaluate((node) => Number(getComputedStyle(node).zIndex));
  const lift = async (from = wsTab) => {
    const tab = await from.boundingBox();
    await page.mouse.move(tab.x + tab.width / 2, tab.y + tab.height / 2);
    await page.mouse.down();
    await page.mouse.move(tab.x + tab.width / 2 - 40, tab.y - 60, { steps: 5 });
    await expect(landing).toBeVisible();
    return landing.boundingBox();
  };
  const place = await lift();
  await expect(landing).toHaveText("移到右侧");
  await expect(landing).not.toHaveAttribute("data-over");
  await expect(picture).toContainText("文件");
  // Nothing shows through the tab in the hand, whose own ground was the pointer's.
  const ground = await picture.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(ground).not.toMatch(/transparent|rgba|\//);
  // The place is drawn under the thing in the hand, not over it.
  expect(await layer(landing)).toBeLessThan(await layer(page.locator(".pk-drag-layer")));
  // Let go outside it, or given up with Escape over it, everything stays.
  await page.mouse.up();
  await expect(landing).toHaveCount(0);
  await expect(bottom.locator('[data-testid="dock-tab"]')).toHaveCount(2);
  await expect(picture).toHaveCount(0);
  // By its header the whole dock goes. The place at the right lies over that header's own end: a press
  // that slips along it moves nothing, and out of the header the place is there.
  const header = await bottom.getByTestId("dock-header").boundingBox();
  const at = { x: place.x + place.width / 2, y: header.y + header.height / 2 };
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 12, at.y, { steps: 4 });
  await expect(picture).toBeVisible();
  await expect(landing).toHaveCount(0);
  await page.mouse.up();
  await expect(picture).toHaveCount(0);
  await expect(dockAt(page, "right")).toHaveCount(0);
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x, at.y - 80, { steps: 4 });
  await expect(landing).toHaveAttribute("data-over", "");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(landing).toHaveCount(0);
  await expect(bottom.locator('[data-testid="dock-tab"]')).toHaveCount(2);
  // The place's name stands still, in full ink, while the hand goes into it, over the name and out.
  const strip = await wsTab.boundingBox();
  await lift();
  await expect.poll(() => landing.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
  await landing.evaluate((el) => {
    const name = el.querySelector("span");
    const seen = new Set();
    window.__name = seen;
    const look = () => {
      const { x, y, width, height } = name.getBoundingClientRect();
      seen.add([x, y, width, height, name.textContent, getComputedStyle(el).opacity].join(" "));
      if (el.isConnected) requestAnimationFrame(look);
    };
    look();
  });
  const name = await landing.locator("span").boundingBox();
  await page.mouse.move(name.x + name.width / 2, name.y + name.height / 2, { steps: 12 });
  await expect(landing).toHaveAttribute("data-over", "");
  await page.mouse.move(place.x - 60, place.y + place.height / 2, { steps: 8 });
  await expect(landing).not.toHaveAttribute("data-over");
  await page.mouse.move(place.x + place.width / 2, place.y + place.height / 2, { steps: 8 });
  await expect(landing).toHaveAttribute("data-over", "");
  expect(await page.evaluate(() => [...window.__name])).toHaveLength(1);
  // Escape: both frames go, the place it left and the place it would go to, and the tab is back.
  await expect(page.locator("[data-lifted]")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(landing).toHaveCount(0);
  await expect(picture).toHaveCount(0);
  await expect(page.locator("[data-lifted]")).toHaveCount(0);
  await page.mouse.up();
  await expect(bottom.locator('[data-testid="dock-tab"]')).toHaveCount(2);
  expect(await wsTab.boundingBox()).toEqual(strip);
  // Let go over it, the panel stands exactly there.
  await lift();
  await page.mouse.move(place.x + 20, place.y + 40, { steps: 4 });
  await expect(landing).toHaveAttribute("data-over", "");
  await page.mouse.up();
  await expect(toolTab(dockAt(page, "right"), "workspace")).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(bottom.locator(traceTab)).toBeVisible();
  await expect
    .poll(async () => {
      const box = await dockAt(page, "right").boundingBox();
      return Math.max(...["x", "y", "width", "height"].map((k) => Math.abs(box[k] - place[k])));
    })
    .toBeLessThanOrEqual(1);

  // A dock's only tab takes its dock along: the strip it was dragged from leaves the page.
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const beside = await lift(bottom.locator(traceTab));
  await page.mouse.move(beside.x + 40, beside.y + 80, { steps: 4 });
  await page.mouse.up();
  await expect(dockAt(page, "bottom")).toHaveCount(0);
  await expect(dockAt(page, "right").locator('[data-testid="dock-tab"]')).toHaveCount(2);
  await expect(picture).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("sizes and the arrangement survive a reload; hidden stays hidden", async ({ page }) => {
  // Tall enough that the bottom dock's default height sits well below its ceiling, which keeps
  // the composer whole (with the right dock open the composer wraps taller), and wide enough that
  // the conversation is above its least width beside the right one: both drags have room to grow.
  await page.setViewportSize({ width: 1600, height: 1100 });
  await provisionAndLogin(page.request, U, P);
  const projectId = await configureProjectModel(page.request);
  await killAllTerminals(page.request);
  const sessionId = await createSession(page.request, projectId);
  await page.goto(`${BASE}/chat/${sessionId}`);
  await page.getByPlaceholder(/输入消息/).waitFor();

  // Files from the bottom dock's start page, moved to the right edge, then Trace at the bottom.
  await openViaPicker(page, "bottom", "workspace");
  await moveDock(dockAt(page, "bottom"));
  await expect(
    dockAt(page, "right").locator('[data-tab-id="workspace"][aria-selected="true"]'),
  ).toBeVisible();
  await openViaPicker(page, "bottom", "trace");
  const bottom = dockAt(page, "bottom");
  await expect(bottom.locator('[data-tab-id="trace"][aria-selected="true"]')).toBeVisible();

  // Drag the bottom boundary up ~120px: the height ratio grows and persists.
  const before = (await bottom.boundingBox()).height;
  const resizer = bottom.getByTestId("dock-resizer");
  const rb = await resizer.boundingBox();
  await page.mouse.move(rb.x + rb.width / 2, rb.y + rb.height / 2);
  await page.mouse.down();
  await page.mouse.move(rb.x + rb.width / 2, rb.y - 120, { steps: 6 });
  await page.mouse.up();
  const after = (await bottom.boundingBox()).height;
  expect(after - before).toBeGreaterThan(80);

  // The RIGHT dock's boundary drags too (its handle is a layout sibling of the dock —
  // the regression where it could not reach the box it resizes).
  const right = dockAt(page, "right");
  const wBefore = (await right.boundingBox()).width;
  const vHandle = page.locator('[data-testid="dock-resizer"][aria-orientation="vertical"]');
  const vb = await vHandle.boundingBox();
  await page.mouse.move(vb.x + vb.width / 2, vb.y + vb.height / 2);
  await page.mouse.down();
  await page.mouse.move(vb.x - 100, vb.y + vb.height / 2, { steps: 6 });
  await page.mouse.up();
  const wAfter = (await right.boundingBox()).width;
  expect(wAfter - wBefore).toBeGreaterThan(60);

  // Hide the right dock (its tab stays behind), then reload: the bottom dock comes back
  // at its size, the right dock stays hidden, and reopening restores its tab.
  await page.getByTestId("dock-toggle-right").click();
  await expect(dockAt(page, "right")).toHaveCount(0);
  await page.reload();
  await page.getByPlaceholder(/输入消息/).waitFor();
  await expect(
    dockAt(page, "bottom").locator('[data-tab-id="trace"][aria-selected="true"]'),
  ).toBeVisible();
  await expect(dockAt(page, "right")).toHaveCount(0);
  // Polled: the initial restore slides the dock in, so a one-shot measure can catch the
  // entrance transition mid-flight.
  await expect
    .poll(async () => Math.abs((await dockAt(page, "bottom").boundingBox()).height - after))
    .toBeLessThan(24);
  await page.getByTestId("dock-toggle-right").click();
  await expect(
    dockAt(page, "right").locator('[data-tab-id="workspace"][aria-selected="true"]'),
  ).toBeVisible();
});

test("each conversation manages its own tabs: nothing leaks, and each side survives the round trip", async ({
  page,
}) => {
  await provisionAndLogin(page.request, U, P);
  const projectId = await configureProjectModel(page.request);
  await killAllTerminals(page.request);
  const sidA = await createSession(page.request, projectId);
  const sidB = await createSession(page.request, projectId);

  await page.goto(`${BASE}/chat/${sidA}`);
  await page.getByPlaceholder(/输入消息/).waitFor();
  // A Files panel tab on the right, which the stored arrangement keeps across the reloads below.
  await openViaPicker(page, "bottom", "workspace");
  await moveDock(dockAt(page, "bottom"));
  await expect(dockAt(page, "right").locator('[data-tab-id="workspace"]')).toBeVisible();
  await page.keyboard.press("Control+Backquote");
  await expect(
    dockAt(page, "right").locator('[data-tab-id^=":app:session-tool/terminal"]'),
  ).toBeVisible();
  await expect(shellTabs(page)).toHaveCount(1, { timeout: 20000 });
  await waitForShell(page, "SCOPED_SHELL");
  const shellId = await shellTabs(page).getAttribute("data-tab-id");

  // B starts with no docks of its own — A's tabs (terminal included) never leak in.
  await page.goto(`${BASE}/chat/${sidB}`);
  await page.getByPlaceholder(/输入消息/).waitFor();
  await expect(anyDock(page)).toHaveCount(0);
  await openViaPicker(page, "bottom", "memory");
  await expect(
    dockAt(page, "bottom").locator('[data-tab-id="memory"][aria-selected="true"]'),
  ).toBeVisible();

  // Both tabs of A survive a round trip, the terminal in front as it was left, on the same
  // running shell, with its original ID and live input.
  await page.goto(`${BASE}/chat/${sidA}`);
  await page.getByPlaceholder(/输入消息/).waitFor();
  await expect(dockAt(page, "right").locator('[data-tab-id="workspace"]')).toBeVisible();
  await expect(
    page.locator(`[data-testid="terminal-tab"][data-tab-id="${shellId}"][aria-selected="true"]`),
  ).toBeVisible();
  await waitForShell(page, "STILL_SAME_SHELL");
  await expect(page.locator('[data-tab-id="memory"]')).toHaveCount(0);
  await killAllTerminals(page.request);
});

test("a shell belongs to its conversation: another's panel never lists it, the owner's does", async ({
  page,
}) => {
  await provisionAndLogin(page.request, U, P);
  const projectId = await configureProjectModel(page.request);
  await killAllTerminals(page.request);
  const sidA = await createSession(page.request, projectId);
  const sidB = await createSession(page.request, projectId);
  // A's shell opened elsewhere (another device: nothing of it in this browser), and one no
  // conversation opened (the API, the CLI). Neither is B's.
  const opened = async (data) => {
    const res = await page.request.post(`${BASE}/api/terminals`, { data });
    expect(res.ok(), "create shell").toBeTruthy();
    return (await res.json()).id;
  };
  const shellOfA = await opened({ cwd: "~", sessionId: sidA });
  await opened({ cwd: "~" });

  // B lists neither existing shell. Open a shell explicitly in B.
  await page.goto(`${BASE}/chat/${sidB}`);
  await page.getByPlaceholder(/输入消息/).waitFor();
  await page.keyboard.press("Control+Backquote");
  await expect(shellTabs(page)).toHaveCount(1, { timeout: 20000 });
  const shellOfB = await shellTabs(page).getAttribute("data-tab-id");
  expect(shellOfB).not.toBe(shellOfA);
  const { terminals } = await (await page.request.get(`${BASE}/api/terminals`)).json();
  expect(terminals.find((t) => t.id === shellOfB)?.sessionId).toBe(sidB);

  // A: its panel lists its shell from elsewhere, and only it — nothing new is started.
  await page.goto(`${BASE}/chat/${sidA}`);
  await page.getByPlaceholder(/输入消息/).waitFor();
  await page.keyboard.press("Control+Backquote");
  await expect(
    page.locator(`[data-testid="terminal-tab"][data-tab-id="${shellOfA}"][aria-selected="true"]`),
  ).toBeVisible({ timeout: 20000 });
  await expect(shellTabs(page)).toHaveCount(1);
  await waitForShell(page, "OWNED_SHELL");
  const after = await (await page.request.get(`${BASE}/api/terminals`)).json();
  expect(after.terminals.filter((t) => t.alive)).toHaveLength(3);
  await killAllTerminals(page.request);
});

test("the terminal panel's + starts another shell and shows it; ending the last leaves the group open", async ({
  page,
}) => {
  await provisionAndLogin(page.request, U, P);
  const projectId = await configureProjectModel(page.request);
  await killAllTerminals(page.request);
  const sessionId = await createSession(page.request, projectId);
  await page.goto(`${BASE}/chat/${sessionId}`);
  await page.getByPlaceholder(/输入消息/).waitFor();
  await openViaPicker(page, "right", "terminal");
  await expect(shellTabs(page)).toHaveCount(1, { timeout: 20000 });
  await waitForShell(page, "FIRST_SHELL");

  await page.getByTestId("terminal-new-tab").click();
  await expect(shellTabs(page)).toHaveCount(2, { timeout: 20000 });
  await expect(shellTabs(page).nth(1)).toHaveAttribute("aria-selected", "true");
  await waitForShell(page, "SECOND_SHELL");
  // The first one is still there: back to it, its screen comes back.
  await shellTabs(page).first().click();
  await expect.poll(() => screenText(page), { timeout: 20000 }).toContain("FIRST_SHELL");

  // `exit` in one leaves the other; ending the last leaves the group open.
  await runInTerminal(page, "exit");
  await expect(shellTabs(page)).toHaveCount(1, { timeout: 40000 });
  await killTabConfirmed(page, shellTabs(page));
  await expect(shellTabs(page)).toHaveCount(0);
  await expect(page.getByTestId("terminal-new-tab")).toBeVisible();
});

test("a new shell starts in the conversation's Workspace, not at home", async ({ page }) => {
  await provisionAndLogin(page.request, U, P);
  const projectId = await configureProjectModel(page.request);
  await killAllTerminals(page.request);
  const res = await page.request.post(
    `${BASE}/api/projects/${projectId}/agents/default_agent/sessions`,
    { data: { provider: "custom", modelId: "claude-4-8" } },
  );
  expect(res.ok(), "create session").toBeTruthy();
  const session = (await res.json()).session;
  // The Workspace directory exists from session creation (a temp one is mkdir'd then),
  // so the shell can really start there. Compared by directory NAME: the server resolves
  // the path's realpath, which can differ from the reported one by a symlinked prefix.
  const dirName = session.workspace.split(/[/\\]/).filter(Boolean).pop();

  await page.goto(`${BASE}/chat/${session.sessionId}`);
  await page.getByPlaceholder(/输入消息/).waitFor();
  await page.keyboard.press("Control+Backquote");
  await expect(dockAt(page, "right")).toBeVisible({ timeout: 20000 });
  await expect(shellTabs(page)).toHaveCount(1, { timeout: 20000 });
  await waitForShell(page, "WS_CWD");

  await runInTerminal(page, "pwd");
  await expect.poll(() => screenText(page), { timeout: 20000 }).toContain(dirName);
  // The server names the shell after its directory, so the tab says where it opened.
  const { terminals } = await (await page.request.get(`${BASE}/api/terminals`)).json();
  expect(terminals.filter((t) => t.alive).map((t) => t.cwd.split(/[/\\]/).pop())).toContain(
    dirName,
  );
  await killAllTerminals(page.request);
});

test("a failed shell create surfaces as a toast, and a later attempt recovers", async ({
  page,
}) => {
  await provisionAndLogin(page.request, U, P);
  const projectId = await configureProjectModel(page.request);
  await killAllTerminals(page.request);
  const sessionId = await createSession(page.request, projectId);

  // Make terminal creation fail the way a broken pty does server-side (spawn failure).
  await page.route("**/session-resources/*/open", (route) => {
    if (route.request().method() === "POST") {
      return route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({
          code: "terminal_spawn_failed",
          message: "Could not start a shell: posix_spawn failed (mock)",
        }),
      });
    }
    return route.continue();
  });

  await page.goto(`${BASE}/chat/${sessionId}`);
  await page.getByPlaceholder(/输入消息/).waitFor();
  await page.keyboard.press("Control+Backquote");

  // The failure says WHY instead of doing nothing — the server's message included.
  await expect(page.getByText("posix_spawn failed (mock)")).toBeVisible({ timeout: 10000 });
  await expect(page.getByTestId("terminal-new-tab")).toBeVisible();

  // Server recovers (unroute) → the next attempt starts a real shell.
  await page.unroute("**/session-resources/*/open");
  await page.getByTestId("terminal-new-tab").click();
  await expect(dockAt(page, "right")).toBeVisible({ timeout: 20000 });
  await waitForShell(page, "RECOVERED");
  await killAllTerminals(page.request);
});
