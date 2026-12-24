/**
 * Coming back to a conversation, its terminal is as it was left: nothing is empty, moves or comes
 * twice on the way.
 *
 * Every frame is read as it is painted (painted-frames.mjs): what the terminal's rows say, where its
 * scrollback stands, and how the rows fit their panel.
 *
 * Scenarios, for a shell whose conversation was left for another one:
 * - Scrolled back a little: every frame of the return shows the rows and the place it was left at.
 * - Printing on meanwhile: nothing of it is drawn while it is away; the return begins with the
 *   screen it was left with, goes over to the present one in one step, and each line is there once.
 * - The panel was dragged taller in the other conversation: the screen fits it from the first frame.
 * - Left in the moment its own panel was dragged: on the return the screen fits as well.
 * - Typing right after the return: the keys arrive in their order.
 * - Back before the page has faded: what is typed goes to the terminal, not to the message box.
 * - Ended meanwhile: the first frame has its last screen with a line saying so. The next time the
 *   panel says that it has ended; nothing starts in its place until the button is pressed.
 * - Ended by hand after a visit to a page without panels (Agents): its text goes at once, and the
 *   panel offers a new terminal.
 * - Through all of it: each shell is attached to once, for its view goes on while it is away.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";
import { paintedFrames } from "./painted-frames.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const MODEL = { provider: "custom", modelId: "claude-4-8" };

test.use({ viewport: { width: 1440, height: 860 } });

/** Two empty conversations of a new account; answers their ids. */
async function setUp(page, name = "termback") {
  await provisionAndLogin(page.request, `${name}${process.pid}`, "password123");
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const project = `${BASE}/api/projects/${projects[0].projectId}`;
  const put = await page.request.put(`${project}/models`, {
    data: {
      defaultModel: MODEL,
      models: [{ ...MODEL, apiKey: "sk-mock", baseUrl: MOCK, contextWindow: 1_000_000 }],
    },
  });
  expect(put.ok(), "put models").toBeTruthy();
  const ids = [];
  for (const title of ["shell", "plain"]) {
    const made = await page.request.post(`${project}/agents/default_agent/sessions`, {
      data: { ...MODEL, approvalMode: "allow-all" },
    });
    expect(made.ok(), await made.text()).toBeTruthy();
    const id = (await made.json()).session.sessionId;
    ids.push(id);
    const sent = await page.request.post(`${BASE}/api/sessions/${id}/tasks`, {
      data: { input: [{ type: "text", text: `${title}, some words to read here` }] },
    });
    expect(sent.ok(), await sent.text()).toBeTruthy();
    await page.request.patch(`${BASE}/api/sessions/${id}`, { data: { title } });
  }
  return ids;
}

const pane = (page, id) => page.locator(`[data-workspace-page="chat:${id}"][data-pane]`);
const row = (page, id) => page.locator(`[data-slot=sidebar] [data-session-id="${id}"]`).first();

/** What the terminal of conversation `id` shows in each frame painted while `act` runs. */
async function during(page, id, act, still = 1500) {
  await page.evaluate((id) => {
    const frames = [];
    const t0 = performance.now();
    const read = () => {
      const slot = document.querySelector(`[data-workspace-page="chat:${id}"][data-pane]`);
      if (!slot || Number(getComputedStyle(slot).opacity) === 0) return;
      const rows = slot.querySelector(".xterm-rows");
      frames.push({
        ms: Math.round(performance.now() - t0),
        text: [...(rows?.children ?? [])].map((line) => line.textContent.trimEnd()).join("\n"),
        top: Math.round(slot.querySelector(".xterm-viewport")?.scrollTop ?? -1),
        room: slot.querySelector(".xterm")?.parentElement.clientHeight ?? 0,
        screen: slot.querySelector(".xterm-screen")?.clientHeight ?? 0,
        line: rows?.firstElementChild?.clientHeight ?? 0,
      });
    };
    const stop = window.__painted(read);
    window.__frames = () => {
      stop();
      return frames;
    };
  }, id);
  await act();
  await page.waitForTimeout(still);
  return page.evaluate(() => window.__frames());
}

test("a terminal is there as it was left when its conversation comes back", async ({ page }) => {
  test.setTimeout(480_000);
  await page.addInitScript(paintedFrames);
  const [shell, plain] = await setUp(page);
  const rows = pane(page, shell).locator(".xterm-rows");
  // What the shell has printed, also while nobody looks: a busy machine takes its time.
  let printed = "";
  const attached = [];
  page.on("websocket", (socket) => {
    const terminal = /\/api\/terminals\/(.*)\/stream/.exec(socket.url())?.[1];
    if (!terminal) return;
    attached.push(terminal);
    socket.on("framereceived", ({ payload }) => (printed += payload.toString()));
  });
  const away = async (ms) => {
    await row(page, plain).click();
    await expect(pane(page, plain)).toBeVisible();
    await page.waitForTimeout(ms);
    await row(page, shell).hover();
  };
  const back = () => during(page, shell, () => row(page, shell).click());

  await page.goto(`${BASE}/chat/${shell}`);
  await pane(page, shell).getByTestId("dock-toggle-bottom").click();
  await pane(page, shell).getByTestId("dock-pick-terminal").click();
  await expect(rows).toContainText(/\S/, { timeout: 60_000 });
  await page.keyboard.type("for i in $(seq 1 90); do echo line-$i-; done\n");
  await expect(rows).toContainText("line-90-", { timeout: 60_000 });

  await rows.hover();
  await page.mouse.wheel(0, -400);
  await expect(rows).not.toContainText("line-90-");
  const before = await during(page, shell, async () => {}, 1000);
  const left = before.at(-1);
  expect(left.top, "scrolled back a little").toBeGreaterThan(0);
  expect(before.at(-10)?.top, "the wheel has come to rest").toBe(left.top);
  await away(1000);
  const scrolled = await back();
  expect(scrolled.length).toBeGreaterThan(1);
  const other = scrolled.filter((frame) => frame.text !== left.text || frame.top !== left.top);
  expect
    .soft(
      other.map(({ ms, top, text }) => `${ms - scrolled[0].ms} ms: at ${top}, ${text.length} long`),
      `of ${scrolled.length} frames, those not as it was left (at ${left.top})`,
    )
    .toEqual([]);

  // Typing goes to the end of the scrollback, as in any terminal.
  await rows.click();
  await page.keyboard.type("sleep 8; for i in $(seq 1 3); do echo late-$i-; done\n");
  await expect(rows).toContainText("echo late-$i-; done");
  await away(300);
  await page.locator("[data-terminal-parking] .xterm").waitFor({ state: "attached" });
  await page.evaluate(() => {
    window.__drawn = 0;
    new MutationObserver((changes) => (window.__drawn += changes.length)).observe(
      document.querySelector("[data-terminal-parking]"),
      { subtree: true, childList: true, attributes: true, characterData: true },
    );
  });
  expect(printed, "left before it printed").not.toContain("late-3-");
  await expect.poll(() => printed, { timeout: 60_000 }).toContain("late-3-");
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.__drawn), "changes to a terminal nobody sees").toBe(0);
  const moving = await page.evaluate(
    () =>
      document
        .getAnimations()
        .filter(({ effect }) => effect?.target?.closest("[data-terminal-parking]")).length,
  );
  expect(moving, "animations of a terminal nobody sees").toBe(0);
  const late = await back();
  // The three lines come together, within the first frames; the prompt behind them is the shell's.
  const lines = late.map((frame) => frame.text.match(/^late-\d-$/gm)?.join(" ") ?? "none");
  const steps = lines.filter((line, i) => line !== lines[i - 1]);
  expect(steps.at(-1)).toBe("late-1- late-2- late-3-");
  expect.soft(steps.slice(0, -1).filter((line) => line !== "none")).toEqual([]);
  expect.soft(lines.indexOf(steps.at(-1)), "frames without them").toBeLessThan(6);
  for (const { ms, text } of late) expect.soft(text, `${ms} ms`).toContain("echo late-$i-; done");

  await away(500);
  await pane(page, plain).getByTestId("dock-toggle-bottom").click();
  const edge = pane(page, plain).locator(
    '[data-testid="dock"][data-position="bottom"] [data-testid="dock-resizer"]',
  );
  await expect(edge).toBeVisible();
  await page.waitForTimeout(1000);
  const grip = await edge.boundingBox();
  const x = grip.x + grip.width / 3;
  const y = grip.y + grip.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y - 90, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(500);
  const fits = (frames) => {
    for (const { ms, text, room, screen, line } of frames) {
      expect.soft(text.trim(), `${ms} ms`).not.toBe("");
      expect.soft(room - screen, `${ms} ms: room under the last line`).toBeLessThan(line * 2);
      expect.soft(room - screen, `${ms} ms: rows cut off`).toBeGreaterThanOrEqual(0);
    }
  };
  const taller = await back();
  expect(taller[0].room, "the panel is taller").toBeGreaterThan(left.room + 60);
  fits(taller);

  const own = await pane(page, shell)
    .locator('[data-testid="dock"][data-position="bottom"] [data-testid="dock-resizer"]')
    .boundingBox();
  await page.mouse.move(x, own.y + own.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, own.y + own.height / 2 + 90, { steps: 6 });
  await page.mouse.up();
  await row(page, plain).evaluate((conversation) => conversation.click());
  await expect(pane(page, plain)).toBeVisible();
  await page.waitForTimeout(500);
  await row(page, shell).hover();
  const lower = await back();
  expect(lower[0].room, "the panel is lower").toBeLessThan(taller[0].room - 60);
  fits(lower);

  await away(500);
  await row(page, shell).click();
  await rows.click();
  await page.keyboard.type("echo one two three four five six\n");
  // The line typed, and what it printed.
  await expect(rows).toContainText(/(one two three four five six.*){2}/s, { timeout: 60_000 });

  await page.evaluate(
    async (ids) => {
      const [plain, shell] = ids.map((id) =>
        document.querySelector(`[data-slot=sidebar] [data-session-id="${id}"]`),
      );
      plain.click();
      await new Promise((passed) => setTimeout(passed, 50));
      shell.click();
      await new Promise((passed) => setTimeout(passed, 300));
    },
    [plain, shell],
  );
  await page.keyboard.type("echo quick\n");
  await expect(rows).toContainText(/(quick.*){2}/s, { timeout: 60_000 });

  await page.keyboard.type("sleep 4; exit 3\n");
  await expect(rows).toContainText("sleep 4; exit 3");
  const started = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && /\/api\/.*terminals/.test(request.url()))
      started.push(request.url());
  });
  await away(300);
  await expect.poll(() => printed, { timeout: 60_000 }).toMatch(/"exitCode":\s*3/);
  const said = /exit code 3|退出码 3/;
  const ended = await back();
  for (const text of new Set(ended.map((frame) => frame.text))) {
    expect.soft(text).toContain("one two three four five six");
    expect.soft(text).toMatch(said);
  }
  const panel = pane(page, shell).getByTestId("terminal-panel");
  for (const _time of [1, 2]) {
    await away(500);
    await row(page, shell).click();
    await expect(panel).toContainText(
      /The terminal that was open here has ended|之前打开的终端已经结束/,
    );
  }
  expect(started, "shells started in its place").toEqual([]);
  await panel.getByTestId("terminal-new-tab").click();
  await expect(rows).toContainText(/\S/, { timeout: 60_000 });
  await expect(rows).not.toContainText(said);
  expect(attached, "shells attached to a second time").toEqual([...new Set(attached)]);
});

test("a shell ended after a visit to Agents leaves its panel at once", async ({ page }) => {
  test.setTimeout(240_000);
  const [shell] = await setUp(page, "termagents");
  const rows = pane(page, shell).locator(".xterm-rows");
  await page.goto(`${BASE}/chat/${shell}`);
  await pane(page, shell).getByTestId("dock-toggle-bottom").click();
  await pane(page, shell).getByTestId("dock-pick-terminal").click();
  await expect(rows).toContainText(/\S/, { timeout: 60_000 });

  await page.locator('[data-slot=sidebar] a[href="/agents"]').click();
  await expect(pane(page, shell)).toHaveCount(0);
  await page.waitForTimeout(1000);
  await row(page, shell).click();
  await rows.click();
  await page.keyboard.type("exit\n");
  const panel = pane(page, shell).getByTestId("terminal-panel");
  await expect(panel).toContainText("新建终端", { timeout: 60_000 });
  await expect(rows).toHaveCount(0);
});
