/**
 * The two edges a person drags in the shell, the sidebar's and the side panel's: a drag ends
 * however the pointer goes, and the width shown, the width kept and the width the handle reports
 * are one number.
 */
import { test, expect } from "@playwright/test";
import { setAccountPrefs } from "./account-prefs.mjs";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const U = `handles${process.pid}`;
const P = "password123";

/** Opens a new conversation whose Workspace holds `files`. No `width`: the window has its own. */
async function openChat(page, { width = 1600, files = {} } = {}) {
  if (width !== null) await page.setViewportSize({ width, height: 900 });
  await provisionAndLogin(page.request, U, P);
  // The notice of the first password spans the page over both edges; a panel ends under it.
  await setAccountPrefs(page.request, { initialPasswordBannerDismissed: true });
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
  for (const [path, text] of Object.entries(files)) {
    const up = await page.request.put(
      `${BASE}/api/sessions/${sessionId}/files/content?path=${path}`,
      { data: { dataBase64: Buffer.from(text).toString("base64") } },
    );
    expect(up.ok(), `upload ${path}`).toBeTruthy();
  }
  await page.goto(`${BASE}/chat/${sessionId}`);
  await composer(page).waitFor();
}

const resizing = (page) => page.locator("[data-resizing]");
const composer = (page) => page.getByPlaceholder(/输入消息/);
const panel = (page) => page.locator('[data-testid="dock"][data-position="right"]');
const panelEdge = (page) => panel(page).getByTestId("dock-resizer");
const sidebar = (page) => page.locator('[data-slot="sidebar-container"]');
const sidebarEdge = (page) => page.locator('[data-slot="sidebar-resize-handle"]');
const widthOf = async (locator) => (await locator.boundingBox()).width;
const reported = async (handle) => Number(await handle.getAttribute("aria-valuenow"));

/** Opens the side panel on `kind` and waits until it stands still. */
async function openPanel(page, kind) {
  await page.getByTestId("dock-toggle-right").click();
  await page.getByTestId(`dock-pick-${kind}`).click();
  await expect(panel(page)).toHaveAttribute("data-open", "true");
  await settled(panel(page));
}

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

/** Presses `handle`, `off` px from its middle, and returns how to move and let go. */
async function press(page, handle, off = 0) {
  const box = await handle.boundingBox();
  const x = box.x + box.width / 2 + off;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  return {
    by: (dx, steps = 8) => page.mouse.move(x + dx, y, { steps }),
    release: () => page.mouse.up(),
  };
}

const frame = (page) =>
  page.evaluate(() => new Promise((done) => requestAnimationFrame(() => setTimeout(done))));

for (const edge of ["sidebar", "panel"]) {
  const box = (page) => (edge === "sidebar" ? sidebar(page) : panel(page));
  const handle = (page) => (edge === "sidebar" ? sidebarEdge(page) : panelEdge(page));
  /** The px a drag of `dx` adds. */
  const grown = (dx) => (edge === "sidebar" ? dx : -dx);
  const open = async (page, options) => {
    await openChat(page, options);
    if (edge === "panel") await openPanel(page, "memory");
    await settled(box(page));
  };

  test.describe(`the ${edge}'s edge`, () => {
    test("stays under the pointer where it was taken", async ({ page }) => {
      await open(page);
      const before = await widthOf(box(page));
      for (const off of [-2, 2]) {
        const drag = await press(page, handle(page), off);
        await drag.by(-1, 1);
        await frame(page);
        expect(await widthOf(box(page))).toBeCloseTo(before + grown(-1), 0);
        await drag.by(-40);
        await frame(page);
        expect(await widthOf(box(page))).toBeCloseTo(before + grown(-40), 0);
        await drag.by(0);
        await drag.release();
        expect(await widthOf(box(page))).toBeCloseTo(before, 0);
      }
    });

    test("is let go when the pointer is lost without a release", async ({ page }) => {
      await open(page);
      const before = await widthOf(box(page));
      const drag = await press(page, handle(page));
      await drag.by(-40);
      // The browser says so with the next pointer event.
      await handle(page).evaluate((el) => el.releasePointerCapture(1));
      await drag.by(-44, 2);
      await expect(resizing(page)).toHaveCount(0);
      await drag.by(-36, 2);
      await frame(page);
      expect(await widthOf(box(page))).toBeCloseTo(before + grown(-40), 0);
      await page.mouse.up();
      expect(await reported(handle(page))).toBeCloseTo(before + grown(-40), 0);
    });

    test("goes back where it was on Escape, and the drag is over", async ({ page }) => {
      await open(page);
      const before = await widthOf(box(page));
      await composer(page).focus();
      const drag = await press(page, handle(page));
      await drag.by(-60);
      await page.keyboard.press("Escape");
      await expect(resizing(page)).toHaveCount(0);
      await drag.by(-90);
      await drag.release();
      await settled(box(page));
      expect(await widthOf(box(page))).toBeCloseTo(before, 0);
      expect(await reported(handle(page))).toBeCloseTo(before, 0);
      await page.reload();
      await expect(handle(page)).toBeVisible();
      await settled(box(page));
      expect(await widthOf(box(page))).toBeCloseTo(before, 0);
    });

    test("reports its width before it has the focus", async ({ page }) => {
      for (const width of [1600, 1100]) {
        await open(page, { width });
        await expect
          .poll(async () => (await reported(handle(page))) - (await widthOf(box(page))))
          .toBeCloseTo(0, 0);
      }
    });

    test("moves from the width a double click went back to", async ({ page }) => {
      await open(page);
      const home = await widthOf(box(page));
      const drag = await press(page, handle(page));
      await drag.by(-60);
      await drag.release();
      expect(await widthOf(box(page))).toBeCloseTo(home + grown(-60), 0);
      await handle(page).dblclick();
      await settled(box(page));
      expect(await widthOf(box(page))).toBeCloseTo(home, 0);
      expect(await reported(handle(page))).toBeCloseTo(home, 0);
      await handle(page).focus();
      await page.keyboard.press("ArrowRight");
      await settled(box(page));
      expect(await widthOf(box(page))).toBeCloseTo(home + grown(16), 0);
    });

    test("ends its drag as it goes, and keeps the width", async ({ page }) => {
      await open(page);
      const before = await widthOf(box(page));
      const drag = await press(page, handle(page));
      await drag.by(-60);
      if (edge === "panel") {
        await panel(page)
          .getByTestId("dock-close")
          .evaluate((el) => el.click());
        await expect(panel(page)).not.toHaveAttribute("data-open", "true");
      } else {
        await page
          .getByRole("button", { name: /收起侧栏/ })
          .first()
          .evaluate((el) => el.click());
        await expect(sidebarEdge(page)).not.toBeVisible();
      }
      await expect(resizing(page)).toHaveCount(0);
      await drag.release();
      if (edge === "panel") {
        await page.getByTestId("dock-toggle-right").click();
      } else {
        await page
          .getByRole("button", { name: /展开侧栏/ })
          .first()
          .click();
      }
      await expect(handle(page)).toBeVisible();
      await settled(box(page));
      expect(await widthOf(box(page))).toBeCloseTo(before + grown(-60), 0);
    });
  });
}

test("a dragged edge is the only one lit", async ({ page }) => {
  await openChat(page);
  await openPanel(page, "memory");
  await page.mouse.move(700, 300);
  const line = (handle) =>
    handle.evaluate(async (el) => {
      await Promise.all(el.getAnimations({ subtree: true }).map((one) => one.finished));
      return getComputedStyle(el, "::after").backgroundColor;
    });
  const edges = [sidebarEdge(page), panelEdge(page)];
  for (const [dragged, other] of [edges, [...edges].reverse()]) {
    const rest = await line(other);
    expect(await line(dragged)).toBe(rest);
    const drag = await press(page, dragged);
    await drag.by(-20);
    expect(await line(dragged)).not.toBe(rest);
    expect(await line(other)).toBe(rest);
    await drag.release();
    await page.mouse.move(700, 300);
  }
});

test("either edge lights the same under the pointer", async ({ page }) => {
  await openChat(page);
  await openPanel(page, "memory");
  const lines = [];
  for (const edge of [sidebarEdge(page), panelEdge(page)]) {
    await edge.hover();
    lines.push(
      await edge.evaluate(async (el) => {
        await Promise.all(el.getAnimations({ subtree: true }).map((one) => one.finished));
        return getComputedStyle(el, "::after").backgroundColor;
      }),
    );
  }
  expect(lines[0]).toBe(lines[1]);
});

/** What a panel can hold, and how it comes to stand there. */
const CONTENTS = {
  "an app": async (page) => {
    await page.getByTestId("dock-pick-app-center").click();
    await expect(page.locator('[data-workspace-page="catalog"][data-pane="right"]')).toBeVisible();
  },
  "a web page": async (page, dock) => {
    await dock.getByTestId("dock-pick-workspace").click();
    await dock.getByText("page.html").first().click();
    await expect(dock.locator("iframe")).toBeVisible();
  },
  "a file": async (page, dock) => {
    await dock.getByTestId("dock-pick-workspace").click();
    await dock.getByText("notes.txt").first().click();
    await expect(dock.getByText("A line of the notes.").first()).toBeVisible();
  },
  "a terminal": async (page, dock) => {
    await dock.getByTestId("dock-pick-terminal").click();
    await expect(dock.locator(".xterm")).toBeVisible();
  },
};
const FILES = {
  "page.html": "<!doctype html><title>Page</title><h1>A page</h1><input>".padEnd(
    4000,
    "<p>text</p>",
  ),
  "notes.txt": "A line of the notes.\n".repeat(200),
};

for (const position of ["right", "bottom"]) {
  for (const [content, show] of Object.entries(CONTENTS)) {
    test(`the ${position} panel's edge can be taken anywhere along it, with ${content} in it`, async ({
      page,
    }) => {
      await openChat(page, { files: FILES });
      const dock = page.locator(`[data-testid="dock"][data-position="${position}"]`);
      // An app is opened at the side, and moves below from there.
      const moved = position === "bottom" && content === "an app";
      await page.getByTestId(`dock-toggle-${moved ? "right" : position}`).click();
      await show(page, dock);
      if (moved) await page.getByTestId("dock-move").click();
      await expect(dock).toHaveAttribute("data-open", "true");
      await page.waitForTimeout(600);
      const right = position === "right";
      const size = async () => (await dock.boundingBox())[right ? "width" : "height"];
      /** Moves the pointer to `across` px from the edge's line, `along` of the way down it. */
      const to = async (box, across, along, steps = 1) => {
        const [x, y] = right
          ? [box.x + across, box.y + box.height * along]
          : [box.x + box.width * along, box.y + across];
        await page.mouse.move(x, y, { steps });
      };
      const first = await size();
      for (const along of [0.02, 0.5, 0.97]) {
        // A pixel outside the line, the line, and inside it, over what the panel holds.
        for (const across of [-1, 0.5, 5]) {
          const box = await dock.boundingBox();
          const before = await size();
          await to(box, across, along);
          await page.mouse.down();
          await to(box, across - 30, along, 4);
          await frame(page);
          expect(await size(), `${across} px from the line, ${along} along it`).toBeCloseTo(
            before + 30,
            0,
          );
          await to(box, across, along, 4);
          await page.mouse.up();
          expect(await size()).toBeCloseTo(before, 0);
        }
      }
      // Far into the panel, past its smallest size: the pointer is over the content and still the edge's.
      const box = await dock.boundingBox();
      const before = await size();
      await to(box, 1, 0.5);
      await page.mouse.down();
      await to(box, before * 0.8, 0.5, 10);
      await to(box, 41, 0.5, 10);
      await frame(page);
      expect(await size()).toBeCloseTo(before - 40, 0);
      await page.mouse.up();
      await expect(page.locator("[data-resizing]")).toHaveCount(0);
      // A double click on its inside puts it back, as on the line.
      const now = await dock.boundingBox();
      const [x, y] = right
        ? [now.x + 4, now.y + now.height / 2]
        : [now.x + now.width / 2, now.y + 4];
      await page.mouse.dblclick(x, y);
      await expect.poll(size).toBeCloseTo(first, 0);
    });
  }
}

test("a drag goes on over a web page in the panel, which has its pointer back afterwards", async ({
  page,
}) => {
  await openChat(page, { files: FILES });
  await page.getByTestId("dock-toggle-right").click();
  await CONTENTS["a web page"](page, panel(page));
  await settled(panel(page));
  const frameBox = () => panel(page).locator("iframe").boundingBox();
  /** The page's own middle answers with the page: nothing is left lying over it. */
  const answers = async (after) => {
    await expect(resizing(page)).toHaveCount(0);
    const { x, y, width, height } = await frameBox();
    const at = [x + width / 2, y + height / 2];
    const tag = await page.evaluate((p) => document.elementFromPoint(...p)?.tagName, at);
    expect(tag, after).toBe("IFRAME");
  };
  const before = await widthOf(panel(page));

  // Under 480 px the page takes the panel's whole width, so the pointer is over it from there on.
  // At a hand's pace: the page's frame needs a moment before it would answer the pointer itself.
  let drag = await press(page, panelEdge(page));
  for (let dx = 20; dx <= 220; dx += 20) {
    await drag.by(dx, 1);
    await page.waitForTimeout(60);
    expect(await widthOf(panel(page)), `${dx} px in`).toBeCloseTo(before - dx, 0);
  }
  await drag.release();
  await answers("after the release");

  drag = await press(page, panelEdge(page));
  await drag.by(60);
  await page.keyboard.press("Escape");
  await drag.release();
  await answers("after Escape");
  // It glides back to the width it had.
  await expect.poll(() => widthOf(panel(page))).toBeCloseTo(before - 220, 0);

  // Who was writing in the page goes on writing there.
  const field = panel(page).frameLocator("iframe").locator("input");
  await field.click();
  await page.keyboard.type("one");
  drag = await press(page, panelEdge(page));
  await drag.by(-60);
  await drag.by(0);
  await drag.release();
  await page.keyboard.type(" two");
  await expect(field).toHaveValue("one two");

  const { x, y, height } = await panelEdge(page).boundingBox();
  await page.mouse.move(x + 4, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x - 40, -60, { steps: 12 });
  await page.mouse.up();
  await answers("after a release outside the window");
  expect(await widthOf(panel(page))).toBeCloseTo(before - 220 + 44, 0);
});

/** The line between the Files panel's tree and what it shows. */
const divider = (page) => panel(page).locator('[data-slot="resizable-handle"]');
const middleOf = async (handle) => {
  const { x, width } = await handle.boundingBox();
  return x + width / 2;
};

test("a drag of the Files panel's divider goes on over a web page too", async ({ page }) => {
  await openChat(page, { files: FILES });
  await page.getByTestId("dock-toggle-right").click();
  await CONTENTS["a web page"](page, panel(page));
  await settled(panel(page));
  const before = await middleOf(divider(page));
  // Past the page's smallest width the divider stays, and the pointer is over the page.
  let drag = await press(page, divider(page));
  for (const dx of [60, 140, 220, 260, 280, 290, 220, 140, 40]) {
    await drag.by(dx, 1);
    await page.waitForTimeout(60);
  }
  expect((await middleOf(divider(page))) - before, "back from over the page").toBeCloseTo(40, 0);
  await drag.by(260, 4);
  await page.waitForTimeout(200);
  await drag.by(270, 4);
  await drag.release();
  await expect(divider(page), "let go over the page").not.toHaveAttribute(
    "data-separator",
    "active",
  );
  const { x, y, width, height } = await panel(page).locator("iframe").boundingBox();
  const at = [x + width / 2, y + height / 2];
  expect(await page.evaluate((p) => document.elementFromPoint(...p)?.tagName, at)).toBe("IFRAME");
});

for (const [name, handle] of Object.entries({
  "the sidebar's edge": sidebarEdge,
  "the panel's edge": panelEdge,
  "the Files panel's divider": divider,
})) {
  test(`a drag of ${name} leaves the keyboard where it was`, async ({ page }) => {
    await openChat(page, { files: FILES });
    await page.getByTestId("dock-toggle-right").click();
    await CONTENTS["a file"](page, panel(page));
    await settled(panel(page));
    const pull = async (dx) => {
      const before = await middleOf(handle(page));
      const drag = await press(page, handle(page));
      await drag.by(dx);
      await drag.release();
      await expect.poll(async () => (await middleOf(handle(page))) - before).toBeCloseTo(dx, 0);
    };

    // In the middle of a word, and the message box hears nothing of the drag.
    await composer(page).fill("one two");
    await composer(page).evaluate((el) => {
      el.focus();
      el.setSelectionRange(3, 3);
      window.blurred = 0;
      el.addEventListener("blur", () => (window.blurred += 1));
    });
    await pull(30);
    await page.keyboard.type("X");
    await expect(composer(page)).toHaveValue("oneX two");
    expect(await page.evaluate(() => window.blurred)).toBe(0);

    // A press alone moves neither the edge nor the keyboard.
    const drag = await press(page, handle(page));
    await drag.release();
    await page.keyboard.type("Y");
    await expect(composer(page)).toHaveValue("oneXY two");

    // Reached by Tab, the edge keeps the keyboard.
    await handle(page).focus();
    await pull(-30);
    await expect(handle(page)).toBeFocused();
  });
}

for (const scale of [1, 2])
  test(`a press takes the panel's edge or the scrollbar beside it, never both, on a ${scale}x display`, async ({
    playwright,
    channel,
    launchOptions,
    locale,
  }) => {
    // Playwright hides the scrollbars unless it is told not to, and its own scale factor would leave
    // the layout that of 1x.
    const browser = await playwright.chromium.launch({
      ...launchOptions,
      channel,
      ignoreDefaultArgs: ["--hide-scrollbars"],
      args: [
        ...(launchOptions?.args ?? []),
        `--force-device-scale-factor=${scale}`,
        "--window-size=1600,900",
      ],
    });
    try {
      const page = await (await browser.newContext({ viewport: null, locale })).newPage();
      await openChat(page, { width: null });
      expect(await page.evaluate(() => devicePixelRatio)).toBe(scale);
      await composer(page).fill("follow resize test");
      await page.keyboard.press("Enter");
      await expect(page.getByText("End of the steps.").first()).toBeVisible();
      await openPanel(page, "memory");
      const transcript = page.locator('[data-find-region="conversation"]');
      const { x } = await panel(page).boundingBox();
      const size = await transcript.evaluate(
        (el) =>
          `bar ${el.offsetWidth - el.clientWidth}, ${el.clientHeight} of ${el.scrollHeight} px`,
      );
      // Everywhere a mouse can be: it goes by the display's own pixels, and the panel begins at a
      // part of one.
      for (let at = Math.ceil((x - 6) * scale); at <= (x + 4) * scale; at += 1) {
        const left = at / scale;
        await transcript.evaluate((el) => (el.scrollTop = 0));
        await page.mouse.move(left, 560);
        // The scrollbar takes a press where it was last painted.
        await frame(page);
        await frame(page);
        await page.mouse.down();
        const scrolled = async () => (await transcript.evaluate((el) => el.scrollTop)) > 0;
        const held = async () => (await resizing(page).count()) > 0;
        const over = await page.evaluate(
          ([left, top]) =>
            document
              .elementsFromPoint(left, top)
              .slice(0, 3)
              .map((el) => el.dataset.findRegion ?? el.role ?? el.className)
              .join(" over "),
          [left, 560],
        );
        await expect
          .poll(
            async () => (await held()) || (await scrolled()),
            `at ${left}, the panel from ${x}: a press takes one (${size}, ${over})`,
          )
          .toBe(true);
        // Time for the other to answer as well.
        await page.waitForTimeout(120);
        const edge = await held();
        await page.mouse.up();
        await page.waitForTimeout(60);
        const bar = await scrolled();
        const took = [edge && "the edge", bar && "the scrollbar"].filter(Boolean);
        expect.soft(took, `at ${left}, the panel from ${x}`).toHaveLength(1);
        if (left <= x - 4) expect.soft(took).toEqual(["the scrollbar"]);
        if (left >= x - 1) expect.soft(took).toEqual(["the edge"]);
      }
    } finally {
      await browser.close();
    }
  });

/** What lies over `handle`: asked at every px across it, 39 times along it. */
const over = (handle) =>
  handle.evaluate((el) => {
    const { left, top, width, height } = el.getBoundingClientRect();
    const upright = height > width;
    const found = new Set();
    for (let across = 0.5; across < Math.min(width, height); across += 1) {
      for (let along = 1 / 40; along < 1; along += 1 / 40) {
        const at = upright
          ? document.elementFromPoint(left + across, top + height * along)
          : document.elementFromPoint(left + width * along, top + across);
        // An app docked in the panel carries this part of the edge itself.
        if (at !== el && !at?.hasAttribute("data-dock-edge")) {
          found.add(at?.outerHTML.slice(0, 160) ?? "nothing");
        }
      }
    }
    return [...found];
  });

for (const position of ["right", "bottom"]) {
  test(`nothing lies over the ${position} panel's edge, whichever page it holds`, async ({
    page,
  }) => {
    test.setTimeout(300_000);
    await openChat(page);
    // Some pages draw their bars only once the conversation holds something.
    await composer(page).fill("follow resize test");
    await page.keyboard.press("Enter");
    await expect(page.getByText("End of the steps.").first()).toBeVisible();
    const dock = page.locator(`[data-testid="dock"][data-position="${position}"]`);
    const edge = dock.getByTestId("dock-resizer");
    await page.getByTestId(`dock-toggle-${position}`).click();
    const picks = dock.locator('[data-testid^="dock-pick-"]');
    await expect(picks.first()).toBeVisible();
    await settled(dock);
    expect.soft(await over(edge), "the start page").toEqual([]);
    const APPS = "dock-pick-app-center";
    const names = await picks.evaluateAll((all) => all.map((el) => el.dataset.testid));
    expect(names.length).toBeGreaterThan(5);
    for (const name of names.filter((one) => one !== APPS)) {
      await dock.getByTestId(name).click();
      await expect(picks).toHaveCount(0);
      await settled(dock);
      expect.soft(await over(edge), name).toEqual([]);
      // A page may have tabs of its own, as the terminal does; the panel's come first.
      await dock
        .locator('[data-slot="dock-tab-close"]')
        .first()
        .evaluate((el) => el.click());
      await expect(picks.first()).toBeVisible();
    }
    // The App Center opens at the side only, and the apps it holds in its place.
    if (!names.includes(APPS)) return;
    await dock.getByTestId(APPS).click();
    const catalog = page.locator('[data-workspace-page="catalog"]');
    const tiles = catalog.locator("li[data-app]");
    await expect(tiles.first()).toBeVisible();
    await settled(dock);
    expect.soft(await over(edge), APPS).toEqual([]);
    const apps = await tiles.evaluateAll((all) => [...new Set(all.map((el) => el.dataset.app))]);
    for (const app of apps) {
      await catalog.locator(`li[data-app="${app}"] > button`).first().click();
      const opened = page.locator(`[data-workspace-page="app:${app}"]`);
      await expect(opened).toHaveAttribute("data-pane", "right");
      expect.soft(await over(edge), app).toEqual([]);
      await page.goBack();
      await expect(catalog).toHaveAttribute("data-pane", "right");
    }
  });
}

test("nothing lies over the sidebar's edge, on any page", async ({ page }) => {
  test.setTimeout(300_000);
  await openChat(page);
  // Long enough to scroll, and for the outline that floats at the conversation's start.
  for (let turn = 0; turn < 4; turn += 1) {
    await composer(page).fill("follow resize test");
    await page.keyboard.press("Enter");
    await expect(page.getByText("End of the steps.")).toHaveCount(turn + 1, { timeout: 30_000 });
  }
  expect.soft(await over(sidebarEdge(page)), "a long conversation").toEqual([]);
  await page.getByTestId("dock-toggle-right").click();
  await settled(panel(page));
  expect.soft(await over(panelEdge(page)), "the panel beside it").toEqual([]);
  const links = await page
    .getByRole("navigation", { name: "主导航" })
    .getByRole("link")
    .evaluateAll((all) => all.map((el) => el.getAttribute("href")));
  expect(links.length).toBeGreaterThan(1);
  for (const path of [...links, "/settings"]) {
    await page.goto(`${BASE}${path}`);
    await expect(sidebarEdge(page)).toBeVisible();
    await settled(sidebar(page));
    expect.soft(await over(sidebarEdge(page)), path).toEqual([]);
  }
});
