/**
 * A long conversation while its width changes. Most of it is off screen, and that part is not laid
 * out until the width rests. Nobody may notice:
 *
 * - What is in view is there in every frame of the drag, at the end and further up.
 * - After the edge is let go the text in view stays exactly where it is as the rest comes back, and
 *   there all of it is within half a second, in the same order for a screen reader.
 * - While the edge is held the whole conversation can be selected and copied, a word far up can be
 *   found, and a page is printed whole.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const P = "password123";
const EDGE = '[data-position="right"] [data-testid="dock-resizer"]';

test.use({ viewport: { width: 1600, height: 900 } });

const composer = (page) => page.getByPlaceholder(/输入消息/);
const transcript = (page) => page.locator('[data-find-region="conversation"]');
const leftOut = (page) => transcript(page).evaluate(() => window.leftOut().length);

/** Opens a conversation of two long replies with the side panel beside it. */
test.beforeEach(async ({ page }) => {
  await provisionAndLogin(page.request, `width${process.pid}`, P);
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const { projectId } = projects[0];
  const put = await page.request.put(`${BASE}/api/projects/${projectId}/models`, {
    data: {
      defaultModel: { provider: "custom", modelId: "claude-4-8" },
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
  const created = await page.request.post(
    `${BASE}/api/projects/${projectId}/agents/default_agent/sessions`,
    { data: {} },
  );
  expect(created.ok(), "create session").toBeTruthy();
  await page.goto(`${BASE}/chat/${(await created.json()).session.sessionId}`);
  await composer(page).waitFor();
  for (let i = 1; i <= 2; i += 1) {
    await composer(page).fill("follow resize test");
    await page.keyboard.press("Enter");
    await expect(page.getByText("End of the steps.")).toHaveCount(i, { timeout: 30_000 });
  }
  await page.getByTestId("dock-toggle-right").click();
  await page.getByTestId("dock-pick-memory").click();
  await expect(page.locator('[data-testid="dock"][data-position="right"]')).toHaveAttribute(
    "data-open",
    "true",
  );
  await page.waitForTimeout(1000);
  await transcript(page).evaluate((box) => {
    const blocks = () => [...box.querySelectorAll('[data-slot="markdown"] > *')];
    window.leftOut = () => blocks().filter((el) => el.style.contentVisibility === "hidden");
    // What `read` says of the next frame as it is painted: after the page's own observers, which
    // put a followed conversation at its end again. A timer may run before them, on a layout that
    // is never shown.
    window.painted = (read) =>
      new Promise((done) => {
        requestAnimationFrame(() => {
          const last = new ResizeObserver(() => {
            last.disconnect();
            const value = read();
            setTimeout(() => done(value));
          });
          last.observe(box);
        });
      });
    const { top, bottom } = box.getBoundingClientRect();
    window.inView = () =>
      blocks().filter((el) => {
        const rect = el.getBoundingClientRect();
        return rect.bottom > top && rect.top < bottom;
      });
  });
});

/** Presses the panel's edge; `to` puts it `dx` px from there, `up` lets go. */
async function press(page) {
  const box = await page.locator(EDGE).boundingBox();
  const x = box.x + box.width / 2;
  await page.mouse.move(x, 450);
  await page.mouse.down();
  return { to: (dx, steps = 1) => page.mouse.move(x + dx, 450, { steps }) };
}

/** Holds the edge with most of the conversation left out, going to and fro; returns how to stop. */
async function hold(page) {
  // A key has all of it laid out until the width has rested.
  await page.waitForTimeout(500);
  const edge = await press(page);
  let on = true;
  const moving = (async () => {
    for (let i = 0; on; i += 1) await edge.to(40 + 30 * Math.sin(i / 4));
  })();
  await expect.poll(() => leftOut(page)).toBeGreaterThan(10);
  return async () => {
    on = false;
    await moving;
    await page.mouse.up();
  };
}

for (const [where, share] of [
  ["at its end", 1],
  ["further up", 0.4],
]) {
  test(`the text in view is there in every frame, and rests with the edge, ${where}`, async ({
    page,
  }) => {
    if (share < 1) {
      await transcript(page).hover();
      await page.mouse.wheel(0, -400);
      await page.waitForTimeout(300);
      await transcript(page).evaluate((box, share) => {
        box.scrollTop = (box.scrollHeight - box.clientHeight) * share;
      }, share);
      await page.waitForTimeout(500);
    }
    const order = () => transcript(page).ariaSnapshot();
    const before = await order();
    await press(page);
    // To and fro, so that it ends at the width it began with.
    for (const dx of [120, -120]) {
      const seen = await page.locator(EDGE).evaluate(async (edge, dx) => {
        const { left, width } = edge.getBoundingClientRect();
        const send = (type, by) =>
          edge.dispatchEvent(
            new PointerEvent(type, { bubbles: true, clientX: left + width / 2 + by, clientY: 450 }),
          );
        const drag = { mostOut: 0, missing: 0, bare: 0 };
        for (let i = 1; i <= 24; i += 1) {
          send("pointermove", (dx * i) / 24);
          const [out, shown, missing] = await window.painted(() => {
            const shown = window.inView();
            const missing = shown.filter((el) => el.style.contentVisibility === "hidden");
            return [window.leftOut().length, shown.length, missing.length];
          });
          drag.mostOut = Math.max(drag.mostOut, out);
          drag.missing += missing;
          drag.bare += shown === 0 ? 1 : 0;
        }
        // The frame that shows the width it ends with is the first to compare with.
        const [first] = window.inView();
        const stood = [];
        const start = performance.now();
        while (performance.now() - start < 1200) {
          stood.push(
            await window.painted(() => [
              first.getBoundingClientRect().top,
              window.leftOut().length,
            ]),
          );
        }
        return { drag, stood };
      }, dx);
      expect(seen.drag.mostOut, "blocks left out").toBeGreaterThan(10);
      expect(seen.drag.missing, "blocks missing in view").toBe(0);
      expect(seen.drag.bare, "frames without text").toBe(0);
      const tops = seen.stood.map(([top]) => top);
      expect(Math.max(...tops) - Math.min(...tops), `${dx} px, at rest`).toBeLessThan(0.1);
      expect(seen.stood.at(-1)[1], "still left out").toBe(0);
    }
    await page.mouse.up();
    await page.waitForTimeout(600);
    expect(await order()).toBe(before);
  });
}

test("a flick just after the edge is let go finds the text everywhere it goes", async ({
  page,
}) => {
  await press(page);
  const seen = await page.locator(EDGE).evaluate(async (edge, region) => {
    const box = document.querySelector(region);
    const { left, width } = edge.getBoundingClientRect();
    const send = (type, by) =>
      edge.dispatchEvent(
        new PointerEvent(type, { bubbles: true, clientX: left + width / 2 + by, clientY: 450 }),
      );
    for (let i = 1; i <= 12; i += 1) {
      send("pointermove", 8 * i);
      await window.painted(() => {});
    }
    const flick = { mostOut: window.leftOut().length, missing: 0, went: box.scrollTop };
    send("pointerup", 96);
    box.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: -150 }));
    while (box.scrollTop > 0) {
      box.scrollTop -= 150;
      flick.missing += await window.painted(
        () => window.inView().filter((el) => el.style.contentVisibility === "hidden").length,
      );
    }
    return flick;
  }, '[data-find-region="conversation"]');
  await page.mouse.up();
  expect(seen.mostOut, "blocks left out").toBeGreaterThan(10);
  expect(seen.went, "how far it went").toBeGreaterThan(2000);
  expect(seen.missing, "blocks missing in view").toBe(0);
  await expect.poll(() => leftOut(page)).toBe(0);
});

test("the whole conversation can be taken along while the edge is held", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const select = () => transcript(page).evaluate((box) => getSelection().selectAllChildren(box));
  /** The words, without the speed of a reply, which is there only where it has room. */
  const words = (text) =>
    text
      .replace(/(输出 TPS|\S+ tok\/s)/g, "")
      .trim()
      .split(/\s+/)
      .join(" ");
  const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
  const clear = () => page.evaluate(() => getSelection().removeAllRanges());
  await select();
  await page.keyboard.press("ControlOrMeta+c");
  const all = words(await clipboard());
  expect(all.length).toBeGreaterThan(5000);
  await clear();

  let stop = await hold(page);
  await page.evaluate(() => navigator.clipboard.writeText(""));
  await select();
  await page.keyboard.press("ControlOrMeta+c");
  expect(words(await clipboard())).toBe(all);
  await stop();
  await clear();

  // A word far up is found.
  await composer(page).click();
  await page.keyboard.press("ControlOrMeta+f");
  const find = page.locator('[data-slot="find-bar"]').first();
  await expect(find.locator("input")).toBeFocused();
  stop = await hold(page);
  await page.keyboard.type("step3 =");
  await expect(find).toContainText(/\d+\s*\/\s*\d+/);
  await page.keyboard.press("Enter");
  const hit = () =>
    transcript(page).evaluate((box) => {
      const [range] = CSS.highlights.get("pk-find-current") ?? [];
      if (range === undefined) return -1;
      const { top, height } = box.getBoundingClientRect();
      return (range.getBoundingClientRect().top - top) / height;
    });
  await expect.poll(hit).toBeGreaterThan(0);
  await expect.poll(hit).toBeLessThan(1);
  await stop();
  await page.waitForTimeout(800);
  expect(await hit()).toBeGreaterThan(0);
  expect(await hit()).toBeLessThan(1);
  await page.keyboard.press("Escape");

  // And a page is printed whole.
  stop = await hold(page);
  const missing = await page.evaluate(() => {
    window.dispatchEvent(new Event("beforeprint"));
    return window.leftOut().length;
  });
  expect(missing).toBe(0);
  await stop();
});
