/**
 * The Files panel's two panes, the tree and the open file, while a person drags one of its edges.
 *
 * - The divider between the panes stays under the pointer through the whole drag, stops where the
 *   file has its least room, and the width it is let go at is kept. Dragged shut, the tree is
 *   hidden and its toggle says so. Shut from the keyboard, the toggle takes the focus.
 * - One layout of the panel at a new width puts both panes where they stay: nothing moves them
 *   again in the same frame.
 * - Under 480 px the panes share one column. A drag of the panel's edge through that width and back
 *   keeps the open file's element with its scroll, the tree's width, and the keyboard where it was:
 *   in the composer, in the file being edited at its caret, in the document's find field.
 * - In the narrowest panel and the largest text the file's icon buttons take a line together, in the
 *   preview and in the source: none stands alone.
 * - What is being read in the open file stays at its top edge while the window gets narrower, past
 *   the width where the panel moves to the bottom, and wide again. (In between, the panel can be
 *   kept behind its button while the sidebar needs the room: switch-steady-sidebar.spec.mjs.)
 * - The same holds when the window crosses that width eight times in a row, however fast.
 * - While the panel's edge is dragged, all of a long file can be copied, dragged out, found and
 *   printed, though most of it is not laid out then.
 * - A scroll by a pixel or two at a time that begins just after a drag goes all the way, and a
 *   jump to a word found in the file ends at that word.
 * - A file that stands at its end stands there again after a rest at a wider width and the way back.
 * - The panel is the same one there: the file is on screen in every frame, nothing is read again,
 *   and the keyboard stays in the field it was in.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const U = `fileslayout${process.pid}`;
const P = "password123";
/** A window with room for the sidebar, the conversation and the panel. */
const WIDE = 1400;
const README = `# Guide\n\n${["Install", "Configure", "Run", "Extend"]
  .map((name) => `## ${name}\n\n${"A paragraph of the guide. ".repeat(40)}\n`)
  .join("\n")}`;

/** A long text in which each word is another one. */
const LONG = Array.from(
  { length: 60 },
  (_, i) =>
    `${i % 9 === 0 ? `## Part ${i}\n\n` : ""}${Array.from({ length: 60 }, (_, k) => `p${i}w${k}`).join(" ")}`,
).join("\n\n");

/** Opens a new conversation whose Workspace holds `guide.md`, with that file in the Files panel. */
async function openGuide(page, guide = README) {
  await page.setViewportSize({ width: 1600, height: 900 });
  await provisionAndLogin(page.request, U, P);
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
  const { sessionId } = (await created.json()).session;
  const up = await page.request.put(
    `${BASE}/api/sessions/${sessionId}/files/content?path=guide.md`,
    { data: { dataBase64: Buffer.from(guide).toString("base64") } },
  );
  expect(up.ok(), "upload guide.md").toBeTruthy();
  await page.goto(`${BASE}/chat/${sessionId}`);
  await composer(page).waitFor();
  await page.getByTestId("dock-toggle-right").click();
  await page.getByTestId("dock-pick-workspace").click();
  await expect(panel(page)).toHaveAttribute("data-open", "true");
  await settled(panel(page));
  await panel(page).getByText("guide.md").first().click();
  await expect(reader(page)).toBeVisible();
}

const composer = (page) => page.getByPlaceholder(/输入消息/);
const panel = (page) => page.locator('[data-testid="dock"][data-position="right"]');
const panelEdge = (page) => panel(page).getByTestId("dock-resizer");
const reader = (page) => panel(page).locator('[data-slot="document-reader-body"]');
const editor = (page) => panel(page).locator("textarea");
const divider = (page) => panel(page).getByRole("separator", { name: "调整文件树宽度" });
const tree = (page) => panel(page).locator("#files-tree");
const file = (page) => panel(page).locator("#files-preview");
const widthOf = async (locator) => (await locator.boundingBox()).width;

/** Waits until `locator` has kept its width for a few frames. */
async function settled(locator) {
  await expect
    .poll(() =>
      locator.evaluate(async (el) => {
        const before = el.getBoundingClientRect().width;
        for (let i = 0; i < 6; i += 1) await new Promise(requestAnimationFrame);
        return Math.abs(el.getBoundingClientRect().width - before);
      }),
    )
    .toBeLessThan(0.1);
}

/** Presses `handle` at its middle, and returns how to move and let go. */
async function press(page, handle) {
  const box = await handle.boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  return {
    by: async (dx, steps = 8) => {
      await page.mouse.move(x + dx, y, { steps });
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => setTimeout(r))));
    },
    release: () => page.mouse.up(),
  };
}

test("the divider follows the pointer through a whole drag, and its width is kept", async ({
  page,
}) => {
  await openGuide(page);
  const before = await widthOf(tree(page));
  const room = before + (await widthOf(file(page)));
  let drag = await press(page, divider(page));
  for (const dx of [12, 24, 36, 48, 60, 30, -20, 40]) {
    await drag.by(dx, 2);
    expect(await widthOf(tree(page)), `the tree with the pointer at ${dx}`).toBeCloseTo(
      before + dx,
      0,
    );
  }
  // The file keeps 240 px, however far the pointer goes, and the divider meets the pointer again.
  await drag.by(900, 4);
  expect(await widthOf(file(page))).toBeCloseTo(240, 0);
  await drag.by(40);
  await drag.release();
  expect(await widthOf(tree(page))).toBeCloseTo(before + 40, 0);
  await divider(page).focus();
  await page.keyboard.press("ArrowRight");
  const kept = await widthOf(tree(page));
  expect(kept).toBeGreaterThan(before + 40);
  expect(kept).toBeLessThan(room - 240);
  await page.reload();
  await expect(divider(page)).toBeVisible();
  await settled(panel(page));
  expect(Math.abs((await widthOf(tree(page))) - kept)).toBeLessThanOrEqual(1);

  const toggle = panel(page).getByRole("button", { name: "文件树", exact: true });
  drag = await press(page, divider(page));
  await drag.by(-kept + 10);
  await drag.release();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(divider(page)).toBeHidden();
  await toggle.click();
  await expect(divider(page)).toBeVisible();
  await settled(tree(page));
  expect(Math.abs((await widthOf(tree(page))) - kept)).toBeLessThanOrEqual(1);
});

test("the keyboard goes to the tree's toggle when the divider folds the tree away", async ({
  page,
}) => {
  await openGuide(page);
  const toggle = panel(page).getByRole("button", { name: "文件树", exact: true });
  for (const key of ["Home", "Enter"]) {
    await divider(page).focus();
    await page.keyboard.press(key);
    await expect(toggle, key).toHaveAttribute("aria-pressed", "false");
    await expect(toggle, key).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(divider(page), key).toBeVisible();
    await settled(tree(page));
  }
});

test("a new width of the panel lays its panes out once", async ({ page }) => {
  await openGuide(page);
  /** The panes' widths right after the panel took `px`, and some frames later. */
  const at = (px) =>
    panel(page).evaluate(async (dock, px) => {
      const widths = () =>
        ["files-tree", "files-preview"].map((id) =>
          Math.round(document.getElementById(id).getBoundingClientRect().width),
        );
      dock.style.transition = "none";
      dock.style.setProperty("--dock-size", `${px}px`);
      const first = widths();
      for (let i = 0; i < 6; i += 1) await new Promise(requestAnimationFrame);
      return { first, last: widths() };
    }, px);
  // A width nobody chose is a share of the panel; one set by hand stays, and gives way to the file.
  for (const px of [700, 560, 500, 640]) {
    const { first, last } = await at(px);
    expect(first, `untouched, at ${px}`).toEqual(last);
  }
  const drag = await press(page, divider(page));
  await drag.by(70);
  await drag.release();
  for (const px of [700, 520, 490, 640]) {
    const { first, last } = await at(px);
    expect(first, `dragged, at ${px}`).toEqual(last);
  }
});

test("the file's icon buttons take one line together in the narrowest panel", async ({ page }) => {
  await openGuide(page);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "20px";
  });
  const drag = await press(page, panelEdge(page));
  await drag.by(900);
  await drag.release();
  await settled(panel(page));
  const lines = () =>
    Promise.all(
      ["编辑", "下载", "在文档中查找"].map(async (name) => {
        const box = await panel(page).getByRole("button", { name, exact: true }).boundingBox();
        return Math.round(box.y + box.height / 2);
      }),
    ).then((middles) => new Set(middles).size);
  expect(await lines(), "in the preview").toBe(1);
  await panel(page).getByRole("radio", { name: "源码" }).click();
  expect(await lines(), "in the source").toBe(1);
});

test("the open file stays at what is being read as the window gets narrow and wide again", async ({
  page,
}) => {
  await openGuide(page);
  const text = page.locator('[data-testid="dock"] [data-slot="document-reader-body"]:visible');
  /** How many characters of the document stand before the one at the reader's top edge. */
  const read = () =>
    text.evaluateAll((boxes) => {
      // While the layout changes, the one that leaves is still there: read again.
      if (boxes.length !== 1) return NaN;
      const [box] = boxes;
      const { left, top } = box.getBoundingClientRect();
      const at = document.caretRangeFromPoint(left + 60, top + 4);
      // No text there while the panel is on its way: read again.
      if (at === null) return NaN;
      const before = document.createRange();
      before.selectNodeContents(box);
      before.setEnd(at.startContainer, at.startOffset);
      return before.toString().length;
    });
  await text.evaluate((box) => (box.scrollTop = 420));
  // The place is taken once the scroll has rested.
  await page.waitForTimeout(400);
  await expect.poll(read).toBeGreaterThan(300);
  const start = await read();
  for (const width of [1300, 1100, 900]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(text).toHaveCount(1);
    // Another width breaks the lines elsewhere: the same words, within a row of them.
    await expect
      .poll(async () => Math.abs((await read()) - start), `${width} px`)
      .toBeLessThan(110);
  }
  await page.setViewportSize({ width: 1600, height: 900 });
  await expect.poll(async () => Math.abs((await read()) - start), "wide again").toBeLessThan(3);
});

test("the open file keeps its place when the window crosses that width again and again", async ({
  page,
}) => {
  await openGuide(page, LONG);
  // Wide enough for the sidebar and the panel, so the panel comes back each time.
  await page.setViewportSize({ width: WIDE, height: 900 });
  await settled(panel(page));
  const text = page.locator('[data-testid="dock"] [data-slot="document-reader-body"]:visible');
  const offset = () => text.evaluate((box) => box.scrollTop);
  // Slower than a frame and faster than the sidebar slides away and back.
  for (const gap of [400, 150, 25]) {
    await text.evaluate((box) => (box.scrollTop = 1500));
    await page.waitForTimeout(400);
    for (let i = 0; i < 8; i += 1) {
      await page.setViewportSize({ width: i % 2 ? WIDE : 1010, height: 900 });
      await page.waitForTimeout(gap);
    }
    await expect
      .poll(async () => Math.abs((await offset()) - 1500), `${gap} ms apart`)
      .toBeLessThan(3);
  }
});

test("the panel moves to the bottom of a narrow window and back as it is", async ({ page }) => {
  await openGuide(page);
  const text = page.locator('[data-testid="dock"] [data-slot="document-reader-body"]:visible');
  await text.evaluate((el) => el.setAttribute("data-same", ""));
  await reader(page).click();
  await page.keyboard.press("ControlOrMeta+f");
  await page.keyboard.type("para");
  const asked = [];
  page.on("request", (request) => {
    if (/\/files(\/|\?|$)/.test(new URL(request.url()).pathname)) asked.push(request.url());
  });
  /** Resizes the window, and returns in how many of the frames painted since no file is shown. */
  const empty = async (width) => {
    await page.evaluate(() => {
      const shown = () =>
        [...document.querySelectorAll('[data-slot="document-reader-body"]')].some(
          (el) => el.clientWidth > 0 && el.textContent.length > 100,
        );
      window.empty = 0;
      const frame = () => {
        if (!shown()) window.empty += 1;
        window.sampling = requestAnimationFrame(frame);
      };
      window.sampling = requestAnimationFrame(frame);
    });
    await page.setViewportSize({ width, height: 900 });
    const position = width < 1024 ? "bottom" : "right";
    await expect(page.locator(`[data-testid="dock"][data-position="${position}"]`)).toBeVisible();
    await page.waitForTimeout(600);
    return page.evaluate(() => {
      cancelAnimationFrame(window.sampling);
      return window.empty;
    });
  };
  expect(await empty(1010)).toBe(0);
  await expect(text).toHaveAttribute("data-same", "");
  await page.keyboard.type("gr");
  expect(await empty(WIDE)).toBe(0);
  await expect(text).toHaveAttribute("data-same", "");
  await page.keyboard.type("aph");
  const find = panel(page).locator('[data-slot="find-bar"] input');
  await expect(find).toHaveValue("paragraph");
  await expect(find).toBeFocused();
  expect(asked).toEqual([]);
});

test("the whole of a long file can be taken along while the panel's edge is dragged", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openGuide(page, LONG);
  const text = reader(page);
  /** The words of the file, without the marks of its headings. */
  const file = LONG.replaceAll("## ", "").split(/\s+/);
  const words = (value) => value.trim().split(/\s+/);
  const out = () =>
    text.evaluate(
      (box) =>
        [...box.querySelectorAll("*")].filter((el) => el.style.contentVisibility === "hidden")
          .length,
    );
  const select = () =>
    text.evaluate((box) => getSelection().selectAllChildren(box.querySelector("h2").parentElement));
  const clipboard = () => page.evaluate(() => navigator.clipboard.readText());

  /** Holds the edge, most of the text being left out; returns how to let go. */
  const hold = async () => {
    // A key has all of it laid out until the width has rested.
    await page.waitForTimeout(500);
    const stop = await sway(page);
    await expect.poll(out).toBeGreaterThan(10);
    return stop;
  };

  // Selected while the edge is held, and copied with the key.
  let stop = await hold();
  await select();
  await page.keyboard.press("ControlOrMeta+c");
  expect(words(await clipboard())).toEqual(file);
  // Selected and copied in one go, as a menu of the app's or the system's does it.
  await stop();
  await page.evaluate(() => navigator.clipboard.writeText(""));
  await page.evaluate(() => getSelection().removeAllRanges());
  stop = await hold();
  await text.evaluate((box) => {
    getSelection().selectAllChildren(box.querySelector("h2").parentElement);
    document.execCommand("copy");
  });
  expect(words(await clipboard())).toEqual(file);
  // It stays whole at each step that follows. The text of the selection is what a right click and
  // a drag out of the window are given.
  for (let i = 0; i < 5; i += 1) {
    await page.waitForTimeout(100);
    expect(words(await page.evaluate(() => String(getSelection())))).toEqual(file);
  }
  await stop();
  await text.evaluate((box) =>
    box.addEventListener("dragstart", (event) => {
      window.dragged = event.dataTransfer.getData("text/plain");
      event.preventDefault();
    }),
  );
  const line = await text.locator("p").first().boundingBox();
  await page.mouse.move(line.x + 40, line.y + 10);
  await page.mouse.down();
  // macOS drags text only after a short hold.
  await page.waitForTimeout(300);
  await page.mouse.move(line.x + 90, line.y + 40, { steps: 5 });
  await page.mouse.up();
  expect(words(await page.evaluate(() => window.dragged))).toEqual(file);

  // A word far below is found while the edge is held.
  await page.evaluate(() => getSelection().removeAllRanges());
  await text.click({ position: { x: 5, y: 5 } });
  await page.keyboard.press("ControlOrMeta+f");
  const find = panel(page).locator('[data-slot="find-bar"]');
  await expect(find.locator("input")).toBeFocused();
  stop = await hold();
  await page.keyboard.type("p58w7");
  await expect(find).toContainText(/1\s*\/\s*1/);
  await expect.poll(() => fromTop(text, "p58w7")).toBeGreaterThan(0);
  await expect.poll(() => fromTop(text, "p58w7")).toBeLessThan(900);
  await stop();
  // And a page is printed whole.
  await text.evaluate((box) => (box.scrollTop = 0));
  stop = await hold();
  const printed = await text.evaluate((box) => {
    window.dispatchEvent(new Event("beforeprint"));
    return [...box.querySelectorAll("*")].every((el) => el.style.contentVisibility !== "hidden");
  });
  expect(printed).toBe(true);
  await stop();
});

test("a slow scroll just after the panel's edge is let go goes as far as it was turned", async ({
  page,
}) => {
  await openGuide(page, LONG);
  const text = reader(page);
  // Narrower first: the panel may be as wide as it gets.
  for (const [dx, top] of [
    [160, 1500],
    [-160, 3000],
  ]) {
    await text.evaluate((el, to) => (el.scrollTop = to), top);
    await page.waitForTimeout(400);
    // As the text far from the view comes back, 2 px in each of 30 frames. Where a paragraph in
    // view stands is noted in every frame from the moment the edge is let go.
    await text.evaluate((el) => {
      const blocks = [...el.querySelectorAll("p, h2")];
      const inView = blocks.find(
        (block) => block.getBoundingClientRect().bottom > el.getBoundingClientRect().top + 200,
      );
      const out = () => blocks.filter((block) => block.style.contentVisibility === "hidden").length;
      window.stood = new Promise((done) => {
        const frames = [];
        let first = 0;
        let left = 30;
        const frame = () => {
          frames.push(inView.getBoundingClientRect().top);
          const now = out();
          if (now < first && left > 0) {
            left -= 1;
            el.scrollTop += 2;
          } else if (left === 0 && now === 0) {
            left -= 1;
            setTimeout(() => done(frames), 300);
          }
          if (left >= -1) requestAnimationFrame(frame);
        };
        addEventListener("pointerup", () => ((first = out()), frame()), { once: true });
      });
    });
    await dragAtOnce(page, dx);
    const stood = await page.evaluate(() => window.stood);
    expect(Math.abs(stood[0] - stood.at(-1) - 60), `${dx} px`).toBeLessThan(1);
    const back = stood.slice(1).map((y, i) => y - stood[i]);
    expect(Math.max(...back), `${dx} px, a step back`).toBeLessThan(0.5);
  }
});

test("a jump just after the panel's edge is let go arrives where it goes", async ({ page }) => {
  await openGuide(page, LONG);
  const text = reader(page);
  await text.click({ position: { x: 5, y: 5 } });
  await page.keyboard.press("ControlOrMeta+f");
  await page.keyboard.type("p52w7");
  const find = panel(page).locator('[data-slot="find-bar"]');
  await expect(find).toContainText(/1\s*\/\s*1/);
  for (const dx of [160, -160]) {
    // Enter goes to the word again, as the text far from the view comes back.
    await text.evaluate((el) => (el.scrollTop = 1500));
    await page.waitForTimeout(400);
    await find.locator("input").evaluate((input) => {
      const out = () =>
        [...document.querySelectorAll('[data-testid="dock"] p')].filter(
          (block) => block.style.contentVisibility === "hidden",
        ).length;
      window.jumped = new Promise((done) =>
        addEventListener(
          "pointerup",
          () => {
            const first = out();
            const frame = () => {
              if (first > 0 && out() === first) return requestAnimationFrame(frame);
              input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
              done(first);
            };
            frame();
          },
          { once: true },
        ),
      );
    });
    await dragAtOnce(page, dx);
    expect(await page.evaluate(() => window.jumped), "blocks left out").toBeGreaterThan(10);
    await page.waitForTimeout(1200);
    const landed = await fromTop(text, "p52w7");
    await find.locator("input").press("Enter");
    await page.waitForTimeout(300);
    expect(Math.abs(landed - (await fromTop(text, "p52w7"))), `${dx} px`).toBeLessThan(2);
    expect(landed).toBeGreaterThan(100);
    expect(landed).toBeLessThan(800);
  }
});

test("the end of the open file is still its end after a rest at a wider width", async ({
  page,
}) => {
  await openGuide(page, LONG);
  const text = reader(page);
  await text.evaluate((el) => (el.scrollTop = el.scrollHeight));
  await page.waitForTimeout(400);
  const place = () =>
    text.evaluate((el) => ({
      top: el.scrollTop,
      left: el.scrollHeight - el.clientHeight - el.scrollTop,
    }));
  const before = await place();
  expect(before.top).toBeGreaterThan(1000);
  const drag = await press(page, panelEdge(page));
  // Wider, until the text far from the view is laid out again; narrower; and where it began.
  for (const dx of [-80, 20, 0]) {
    await drag.by(dx, 16);
    await page.waitForTimeout(1000);
  }
  await drag.release();
  await page.waitForTimeout(1000);
  const after = await place();
  expect(Math.abs(after.top - before.top), "the end moved").toBeLessThan(2);
  expect(Math.abs(after.left), "short of the end").toBeLessThan(2);
});

/** How far `word` stands from the top of `text`, in px. */
function fromTop(text, word) {
  return text.evaluate((box, word) => {
    const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    while (!walk.nextNode()?.data.includes(word));
    const range = document.createRange();
    const at = walk.currentNode.data.indexOf(word);
    range.setStart(walk.currentNode, at);
    range.setEnd(walk.currentNode, at + word.length);
    return range.getBoundingClientRect().top - box.getBoundingClientRect().top;
  }, word);
}

/**
 * Drags the panel's edge by `dx` px in 16 frames and lets go. The page moves the pointer itself: a
 * move sent to it may come so late on a busy machine that the width has rested before the next.
 */
async function dragAtOnce(page, dx) {
  const drag = await press(page, panelEdge(page));
  await panelEdge(page).evaluate(async (edge, dx) => {
    const { left, top, width, height } = edge.getBoundingClientRect();
    const send = (type, by) =>
      edge.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          clientX: left + width / 2 + by,
          clientY: top + height / 2,
        }),
      );
    for (let i = 1; i <= 16; i += 1) {
      send("pointermove", (dx * i) / 16);
      await new Promise((r) => requestAnimationFrame(() => setTimeout(r)));
    }
    send("pointerup", dx);
  }, dx);
  await drag.release();
}

/** Drags the panel's edge to and fro, a few px each frame, until it is told to stop: then back. */
async function sway(page) {
  const drag = await press(page, panelEdge(page));
  let on = true;
  const moving = (async () => {
    for (let i = 0; on; i += 1) await drag.by(-40 - 30 * Math.sin(i / 4), 1);
  })();
  return async () => {
    on = false;
    await moving;
    await drag.by(0, 1);
    await drag.release();
  };
}

/** Drags the panel's edge to one column, does `narrow`, drags back to two and does `wide`. */
async function throughOneColumn(page, narrow, wide) {
  const drag = await press(page, panelEdge(page));
  await drag.by(280, 20);
  await expect(divider(page)).toBeHidden();
  await narrow();
  await drag.by(0, 20);
  await expect(divider(page)).toBeVisible();
  await wide();
  await drag.release();
}

test.describe("a drag of the panel's edge through one column and back", () => {
  test("keeps the open file, its scroll and the tree's width", async ({ page }) => {
    await openGuide(page);
    const drag = await press(page, divider(page));
    await drag.by(37);
    await drag.release();
    const before = await widthOf(tree(page));
    await reader(page).evaluate((el) => {
      el.setAttribute("data-same", "");
      el.scrollTop = 120;
    });
    await throughOneColumn(
      page,
      async () => {
        await expect(reader(page)).toHaveAttribute("data-same", "");
        await expect(tree(page)).toHaveAttribute("inert", "");
      },
      async () => {},
    );
    await expect(reader(page)).toHaveAttribute("data-same", "");
    expect(await reader(page).evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    expect(Math.abs((await widthOf(tree(page))) - before)).toBeLessThanOrEqual(1);
  });

  test("leaves the keyboard in the composer, beside a document", async ({ page }) => {
    await openGuide(page);
    await composer(page).fill("half a ");
    await throughOneColumn(
      page,
      () => page.keyboard.type("mess"),
      () => page.keyboard.type("age"),
    );
    await expect(composer(page)).toHaveValue("half a message");
    await expect(composer(page)).toBeFocused();
  });

  test("leaves the keyboard in the composer, beside a file being edited", async ({ page }) => {
    await openGuide(page);
    await panel(page).getByRole("button", { name: "编辑", exact: true }).click();
    await expect(editor(page)).toBeFocused();
    await composer(page).fill("half a ");
    await throughOneColumn(
      page,
      () => page.keyboard.type("mess"),
      () => page.keyboard.type("age"),
    );
    await expect(composer(page)).toHaveValue("half a message");
    await expect(editor(page)).toHaveValue(README);
  });

  test("leaves the keyboard in the file being edited, at its caret", async ({ page }) => {
    await openGuide(page);
    await panel(page).getByRole("button", { name: "编辑", exact: true }).click();
    await editor(page).evaluate((el) => el.setSelectionRange(7, 7));
    await throughOneColumn(
      page,
      () => page.keyboard.type("!"),
      () => page.keyboard.type("?"),
    );
    await expect(editor(page)).toHaveValue(README.replace("# Guide", "# Guide!?"));
  });

  test("leaves the keyboard in the document's find field", async ({ page }) => {
    await openGuide(page);
    await reader(page).click();
    await page.keyboard.press("ControlOrMeta+f");
    const find = panel(page).locator('[data-slot="find-bar"] input');
    await expect(find).toBeFocused();
    await page.keyboard.type("para");
    await throughOneColumn(
      page,
      () => page.keyboard.type("gr"),
      () => page.keyboard.type("aph"),
    );
    await expect(find).toHaveValue("paragraph");
    await expect(find).toBeFocused();
  });
});
