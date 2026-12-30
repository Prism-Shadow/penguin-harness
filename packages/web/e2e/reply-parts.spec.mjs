/**
 * A long reply still being written, when its reader comes back to it. Only what is on the screen is
 * drawn then; the rest keeps its room and is drawn when it is needed (reply-parts.tsx). Every
 * painted frame is read between its layout and its paint.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const MODEL = { provider: "custom", modelId: "claude-4-8" };
const VIEW = '[data-pane] [data-slot="message-scroller-viewport"]';
const SPACER = `${VIEW} [data-reply-spacer]`;

test.use({ viewport: { width: 1080, height: 720 } });

const row = (page, id) => page.locator(`[data-slot=sidebar] [data-session-id="${id}"]`).first();

/** A conversation whose long reply is being written, and another to go to. */
async function setUp(page) {
  await provisionAndLogin(page.request, "partsuser", "password123");
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const at = `${BASE}/api/projects/${projects[0].projectId}`;
  const put = await page.request.put(`${at}/models`, {
    data: {
      defaultModel: MODEL,
      models: [{ ...MODEL, apiKey: "sk-mock", baseUrl: MOCK, contextWindow: 1_000_000 }],
    },
  });
  expect(put.ok(), "put models").toBeTruthy();
  const open = async (message) => {
    const made = await page.request.post(`${at}/agents/default_agent/sessions`, { data: MODEL });
    const { sessionId } = (await made.json()).session;
    await page.goto(`${BASE}/chat/${sessionId}`);
    const text = page.locator('[data-pane] [data-slot="composer"] textarea');
    await text.fill(message);
    await page.keyboard.press("Enter");
    return sessionId;
  };
  const other = await open("slow text test");
  await expect(page.locator("[data-pane]")).toContainText("chunk-3 ");
  const id = await open("long reply test");
  await expect(page.locator(VIEW)).toContainText("part 310");
  await expect(row(page, other)).toBeVisible();
  return { id, other };
}

/** Reads each painted frame of the conversation on screen until `frames()`. */
async function watch(page, id) {
  await page.evaluate(
    ([id, view, spacer]) => {
      const read = [];
      window.__frames = () => {
        window.__frames = null;
        return read;
      };
      const look = () => {
        const pane = document.querySelector(`[data-workspace-page="chat:${id}"][data-pane]`);
        const scroller = pane?.querySelector(view.replace("[data-pane] ", ""));
        if (!scroller?.checkVisibility()) return;
        const screen = scroller.getBoundingClientRect();
        let empty = 0;
        for (const gap of scroller.querySelectorAll(spacer)) {
          const { top, bottom } = gap.getBoundingClientRect();
          empty += Math.max(0, Math.min(bottom, screen.bottom) - Math.max(top, screen.top));
        }
        const line = [...scroller.querySelectorAll("h2, p")].find(
          (el) => el.getBoundingClientRect().top >= screen.top + 40,
        );
        read.push({
          empty: Math.round(empty),
          tall: scroller.scrollHeight,
          left: scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop,
          line:
            line &&
            `${line.textContent.slice(0, 20)} at ${Math.round(line.getBoundingClientRect().top)}`,
          last: Number(scroller.innerText.match(/part ?(\d+)(?![^]*part)/i)?.[1]),
        });
      };
      const tick = () => {
        if (!window.__frames) return;
        const painted = new ResizeObserver(() => {
          painted.disconnect();
          look();
        });
        painted.observe(document.documentElement);
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    },
    [id, VIEW, "[data-reply-spacer]"],
  );
  return () => page.evaluate(() => window.__frames());
}

/** The longest run of frames that left a part of the screen without its text. */
const longestEmpty = (frames) =>
  Math.max(
    ...frames
      .map(({ empty }) => (empty > 2 ? 1 : 0))
      .join("")
      .split("0")
      .map((run) => run.length),
  );

async function leave(page, other) {
  await row(page, other).click();
  await expect(page.locator(`[data-workspace-page="chat:${other}"][data-pane]`)).toBeVisible();
  await page.waitForTimeout(1500);
}

test("a long reply being written is there at once, where its reader left it", async ({ page }) => {
  test.setTimeout(240_000);
  const { id, other } = await setUp(page);
  const whole = await page.locator(VIEW).evaluate((el) => [el.scrollHeight, el.innerText]);
  const had = Number(whole[1].match(/part ?(\d+)(?![^]*part)/i)[1]);

  await leave(page, other);
  let frames = await watch(page, id);
  await row(page, id).click();
  await expect(page.locator(SPACER)).toHaveCount(1);
  await page.waitForTimeout(700);
  let read = await frames();
  expect(read[0].last, "what arrived meanwhile").toBeGreaterThan(had + 4);
  expect(read[0].left).toBeLessThan(2);
  expect(longestEmpty(read)).toBe(0);
  expect(read[0].tall).toBeGreaterThan(whole[0]);

  // In the middle, and longer away than the parts on the screen were read.
  await page.locator(VIEW).hover();
  for (let i = 0; i < 30; i += 1) {
    await page.mouse.wheel(0, -200);
    await page.waitForTimeout(16);
  }
  await page.waitForTimeout(500);
  frames = await watch(page, id);
  await page.waitForTimeout(100);
  const { line } = (await frames()).at(-1);
  await leave(page, other);
  frames = await watch(page, id);
  await row(page, id).click();
  await page.waitForTimeout(700);
  read = await frames();
  expect([...new Set(read.map((frame) => frame.line))]).toEqual([line]);
  expect(longestEmpty(read)).toBe(0);
});

/** Leaves the reply at its end and comes back to it: one gap. */
async function comeBack(page, { id, other }) {
  // A menu that has just closed gives the focus back a moment later.
  await expect(async () => {
    await page.locator(VIEW).focus();
    await page.keyboard.press("End");
    await page.waitForTimeout(300);
    const left = await page
      .locator(VIEW)
      .evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop);
    expect(left).toBeLessThan(2);
  }).toPass({ timeout: 20_000 });
  await leave(page, other);
  await row(page, id).click();
  await expect(page.locator(SPACER)).toHaveCount(1);
}

test("a selection is copied whole from a reply drawn in part", async ({ page, context }) => {
  test.setTimeout(240_000);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const chats = await setUp(page);
  const back = () => comeBack(page, chats);
  await back();
  await page.locator(VIEW).focus();
  await page.keyboard.press("ControlOrMeta+a");
  await expect(page.locator(SPACER)).toHaveCount(0);
  const picked = await page.evaluate(() => document.getSelection().toString());
  for (const part of ["Part 4\n", "part 150", "Part 300"]) expect(picked).toContain(part);
  await page.evaluate(() => document.getSelection().removeAllRanges());

  await back();
  await page.locator(VIEW).focus();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("ControlOrMeta+c");
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  for (const part of ["Part 4\n", "part 150", "Part 300"]) expect(copied).toContain(part);
  expect(copied, "as it reads, not as it was written").not.toContain("## Part");
  await page.evaluate(() => document.getSelection().removeAllRanges());

  await back();
  const words = page.locator(`${VIEW} [data-slot="markdown"] p`);
  const plain = page.getByRole("menuitem", { name: /复制为纯文本|Copy as plain text/ });
  // The view follows its end: a menu opens on a text that stands still.
  const standStill = async () => {
    await page.locator(VIEW).hover();
    await page.mouse.wheel(0, -300);
    await page.waitForTimeout(500);
    await expect(page.locator(SPACER)).not.toHaveCount(0);
  };
  const inView = () =>
    words.evaluateAll((all) => all.findIndex((p) => p.getBoundingClientRect().top > 250));
  await standStill();
  await words.nth(await inView()).click({ button: "right" });
  await page.waitForTimeout(1500);
  await expect(plain, "the menu stays").toBeVisible();
  await plain.click();
  await expect
    .poll(async () => {
      const text = await page.evaluate(() => navigator.clipboard.readText());
      // As it is drawn: a dash would come from the hidden text of the gap.
      if (text.includes("- two of")) return "the text as it was written";
      return ["Part 4\n", "part 150", "Part 300"].filter((part) => !text.includes(part));
    })
    .toEqual([]);

  await back();
  await standStill();
  // From the reply's beginning, over the gap, to a line on the screen.
  const to = words.nth(await inView());
  await to.evaluate((p) => {
    const reply = p.closest('[data-slot="markdown"]');
    document.getSelection().setBaseAndExtent(reply, 0, p, p.childNodes.length);
  });
  await to.click({ button: "right", position: { x: 60, y: 8 } });
  await page
    .getByRole("menuitem", { name: /^(复制|Copy)(?!为| as)/ })
    .first()
    .click();
  await expect
    .poll(async () => {
      const text = await page.evaluate(() => navigator.clipboard.readText());
      // As it is drawn: a dash would come from the hidden text of the gap.
      if (text.includes("- two of")) return "the text as it was written";
      return ["Part 4\n", "part 150", "Part 300"].filter((part) => !text.includes(part));
    })
    .toEqual([]);
  await page.evaluate(() => document.getSelection().removeAllRanges());
});

test("find and the button in the gap reach the whole reply", async ({ page }) => {
  test.setTimeout(240_000);
  const chats = await setUp(page);
  const back = () => comeBack(page, chats);
  await back();
  const leftOut = page.locator(`${SPACER} [data-reply-left-out]`);
  expect(await leftOut.evaluate((el) => el.hidden)).toBe("until-found");
  expect(await leftOut.evaluate((el) => el.textContent)).toContain("part 150");
  await leftOut.evaluate((el) => el.dispatchEvent(new Event("beforematch", { bubbles: true })));
  await expect(page.locator(SPACER)).toHaveCount(0);

  await back();
  await page.locator(VIEW).focus();
  await page.keyboard.press("ControlOrMeta+f");
  await page.keyboard.type("one of part 2");
  // 2, 22 and 26, and every fourth of 200 to 299.
  // The bar floats beside the page where a notice lies over the header.
  await expect(page.locator("[data-find-panel]")).toContainText(/\/\s*28\b/);
  await expect(page.locator(SPACER)).toHaveCount(0);
  await page.keyboard.press("Escape");

  await back();
  const isLost = () => page.evaluate(() => document.activeElement === document.body);
  await page.locator(VIEW).focus();
  // Through the beginning, faster than it is drawn: past the gap, or onto its button for a moment.
  for (let i = 0; i < 12; i += 1) {
    await page.keyboard.press("Tab");
    expect(await isLost(), `the keyboard is somewhere after Tab ${i + 1}`).toBe(false);
  }
  await page.waitForTimeout(500);
  expect(await isLost(), "and stays there").toBe(false);

  await back();
  const rest = page.locator(SPACER).getByRole("button", { includeHidden: false });
  // Tab hardly gets here, as the text is drawn ahead of it: a screen reader goes to it directly.
  await rest.focus();
  await page.waitForTimeout(500);
  await expect(rest, "it is where the keyboard is").toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator(SPACER)).toHaveCount(0);
  const on = await page.evaluate(() => document.activeElement?.textContent);
  expect(on, "the text begins where the gap began").toMatch(/^Words of part 1,/);
});
