/**
 * A long reply still being written, when its reader comes back to it. Only what is on the screen is
 * drawn then; the rest keeps its room and is drawn when it is needed (reply-parts.tsx). Every
 * painted frame is read between its layout and its paint.
 *
 * - Back at the end: the first frame shows the end of all that has arrived, with no empty part, and
 *   the reply is as tall as if it were all drawn.
 * - Back in the middle: the line the reader left stands where it stood, from the first frame on.
 * - Home, End and a pull of the scrollbar through the whole length: no two frames in a row leave a
 *   part of the screen without its text, and where it comes to rest the text is all there.
 * - A reply first seen while it is written, whose heights are all guesses: a pull of the scrollbar to
 *   the top, and Home, end at its first line, and stay there.
 * - What is drawn later changes the height of the transcript by no more than a few lines.
 * - Select all takes the whole reply, though its rest is drawn in steps after it, and a copy pressed
 *   at once after it has the whole text. Find counts every hit in it.
 * - A block that grows on the screen after it was drawn there (a picture that has loaded) leaves the
 *   lines above it where they are.
 * - The menu stays open on a reply drawn in part. Its Copy as plain text has the whole reply, and its Copy of a selection the whole of that.
 * - Left in the middle with the find bar open and come back to with it closed, and the other way
 *   round, the reader is at the same line.
 * - The browser's own find has the text that is left out, unseen, and a hit in it draws the rest.
 * - A button in the gap is reached by Tab and stays in view. It draws the rest, and the keyboard goes
 *   on where the gap began.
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

test("the line is kept when find is opened or closed meanwhile", async ({ page }) => {
  test.setTimeout(240_000);
  const { id, other } = await setUp(page);
  const lineNow = async () => {
    const frames = await watch(page, id);
    await page.waitForTimeout(300);
    return (await frames()).at(-1).line;
  };
  await page.locator(VIEW).hover();
  for (let i = 0; i < 40; i += 1) {
    await page.mouse.wheel(0, -200);
    await page.waitForTimeout(16);
  }
  await page.waitForTimeout(500);
  const closed = await lineNow();
  await leave(page, other);
  await page.keyboard.press("ControlOrMeta+f");
  // A word makes the bar open what it searches.
  await page.keyboard.type("two of part");
  await page.waitForTimeout(500);
  await row(page, id).click();
  await expect(page.locator(SPACER)).toHaveCount(0);
  expect.soft(await lineNow(), "left with find closed, back with it open").toBe(closed);

  await leave(page, other);
  await page.getByRole("search").locator("input").press("Escape");
  await row(page, id).click();
  await expect(page.locator(SPACER)).not.toHaveCount(0);
  expect(await lineNow(), "left with find open, back with it closed").toBe(closed);
});

test("Home, End and the scrollbar find the text of a reply drawn in part", async ({ page }) => {
  test.setTimeout(240_000);
  const { id, other } = await setUp(page);
  await leave(page, other);
  await row(page, id).click();
  await expect(page.locator(SPACER)).toHaveCount(1);
  const scroller = page.locator(VIEW);
  await scroller.focus();
  const ways = {
    Home: () => page.keyboard.press("Home"),
    End: () => page.keyboard.press("End"),
    "the scrollbar": () =>
      scroller.evaluate(async (el) => {
        el.dispatchEvent(new WheelEvent("wheel", { deltaY: -100, bubbles: true }));
        const from = el.scrollTop;
        for (let i = 1; i <= 40; i += 1) {
          el.scrollTop = from * (1 - i / 40);
          // Between two frames, as a hand on the scrollbar does.
          await new Promise((done) => setTimeout(done, 16));
        }
      }),
  };
  for (const [name, go] of Object.entries(ways)) {
    const frames = await watch(page, id);
    await go();
    await page.waitForTimeout(700);
    const read = await frames();
    expect(read.at(-1).empty, `${name}, at rest`).toBe(0);
    expect(longestEmpty(read), name).toBeLessThanOrEqual(2);
    // What a frame adds or takes beside the new parts, each of them up to 160px tall. A part can take
    // its room a frame before its number can be read.
    const steps = read.slice(1).map((frame, i) => {
      const parts = Math.max(0, frame.last - read[i].last) || 0;
      const by = frame.tall - read[i].tall;
      return by < 0 ? by : Math.max(0, by - 160 * (parts + 1));
    });
    expect(Math.min(...steps), `${name}: the transcript gets shorter`).toBeGreaterThan(-80);
    expect(Math.max(...steps), `${name}: the transcript gets taller`).toBeLessThan(80);
  }
});

test("a block that grows under the reader's line does not move it", async ({ page }) => {
  test.setTimeout(240_000);
  const { id, other } = await setUp(page);
  for (let round = 0; round < 6; round += 1) {
    await leave(page, other);
    await row(page, id).click();
    await expect(page.locator(SPACER)).not.toHaveCount(0);
    await page.locator(VIEW).hover();
    await page.waitForTimeout(300);
    for (let i = 0; i < 5; i += 1) {
      await page.mouse.wheel(0, -500);
      await page.waitForTimeout(30);
    }
    await page.waitForTimeout(400);
    const moved = await page.locator(VIEW).evaluate(async (view) => {
      const { top } = view.getBoundingClientRect();
      const blocks = [...view.querySelectorAll('[data-slot="markdown"] > *')];
      const at = blocks.findIndex((el) => el.getBoundingClientRect().top >= top);
      const before = blocks[at].getBoundingClientRect().top;
      blocks[at + 1].style.paddingBottom = "360px";
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      const after = blocks[at].getBoundingClientRect().top;
      blocks[at + 1].style.paddingBottom = "";
      return after - before;
    });
    expect(Math.abs(moved), `round ${round}`).toBeLessThan(1);
    await page.locator(VIEW).focus();
    await page.keyboard.press("End");
    await page.waitForTimeout(300);
  }
});

test("the top of a reply never seen before is reached", async ({ page }) => {
  test.setTimeout(240_000);
  const { id } = await setUp(page);
  const scroller = page.locator(VIEW);
  const toTop = {
    "the scrollbar": () =>
      scroller.evaluate(async (el) => {
        el.dispatchEvent(new WheelEvent("wheel", { deltaY: -100, bubbles: true }));
        const from = el.scrollTop;
        for (let i = 1; i <= 36; i += 1) {
          el.scrollTop = from * (1 - i / 36);
          await new Promise((done) => setTimeout(done, 16));
        }
      }),
    Home: async () => {
      await scroller.focus();
      await page.keyboard.press("Home");
    },
  };
  for (const [name, go] of Object.entries(toTop)) {
    await page.goto(`${BASE}/chat/${id}`);
    await expect(page.locator(SPACER), "drawn in part").toHaveCount(1);
    await page.waitForTimeout(500);
    await go();
    await page.waitForTimeout(1500);
    expect(await scroller.evaluate((el) => el.scrollTop), name).toBe(0);
    await expect(page.locator(VIEW).getByText("Words of part 1,"), name).toBeInViewport();
  }
});

test("select all, find and the button in the gap reach the whole reply", async ({
  page,
  context,
}) => {
  test.setTimeout(240_000);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const { id, other } = await setUp(page);
  const back = async () => {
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
  };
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
  await expect(page.locator("[data-pane]")).toContainText(/\/\s*28\b/);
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
  // Tab hardly gets here, as the text is drawn ahead of it: a screen reader goes to it directly. The
  // key makes it the keyboard's focus, which is seen.
  await page.locator(VIEW).focus();
  await page.keyboard.press("ArrowDown");
  await rest.focus();
  await page.waitForTimeout(500);
  await expect(rest, "it is where the keyboard is").toBeFocused();
  await expect(rest).toBeInViewport({ ratio: 1 });
  const { height } = await rest.boundingBox();
  expect(height, "and can be seen").toBeGreaterThan(20);
  await page.keyboard.press("Enter");
  await expect(page.locator(SPACER)).toHaveCount(0);
  const on = await page.evaluate(() => document.activeElement?.textContent);
  expect(on).toBe(
    "Words of part 1, long enough to go on in a second line of the column they are in, whatever its width may be at the time.",
  );
});
