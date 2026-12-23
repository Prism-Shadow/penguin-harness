import { expect, test } from "@playwright/test";

/** A place on the canvas, by its id. */
const place = (page, id) => page.locator(`.map-face[data-place="${id}"]`);
const panel = (page) => page.getByRole("complementary");
const canvas = (page) => page.getByRole("region", { name: /map of penguinharness|地图/i });

/** The map has come to rest: two looks a moment apart find it in the same spot. */
async function still(page) {
  const layer = page.locator(".map-layer");
  let before = "";
  await expect
    .poll(async () => {
      const now = await layer.getAttribute("style");
      const same = now === before;
      before = now;
      return same;
    })
    .toBe(true);
}

async function open(page, path = "/map/", { locale = "en", width = 1440, height = 900 } = {}) {
  await page.setViewportSize({ width, height });
  await page.addInitScript((lang) => localStorage.setItem("penguin-site.lang", lang), locale);
  await page.goto(path);
  await expect(page.locator(".map-place, .map-outline").first()).toBeVisible();
}

test("opens on the capabilities, and zooming in says more about them", async ({ page }) => {
  await open(page);
  await expect(place(page, "capabilities/chat")).toBeVisible();
  await expect(place(page, "libraries")).toBeVisible();
  await expect(place(page, "libraries/session")).toHaveCount(0);
  await expect(place(page, "capabilities/chat").locator(".map-line")).toHaveCount(0);
  await place(page, "capabilities/chat").hover();
  await expect(async () => {
    await page.mouse.wheel(0, -240);
    await expect(place(page, "capabilities/chat").locator(".map-line")).toBeVisible({
      timeout: 300,
    });
  }).toPass();
  await still(page);
  await expect(page).toHaveURL(/\/map\/capabilities/);
});

test("names what is in every region from afar, and what a thread touches in the same spot", async ({
  page,
}) => {
  await open(page);
  const slot = (region) => page.locator(`.map-place[data-region="${region}"] > .map-slot`);
  for (const region of ["scenarios", "entrances", "libraries", "engine", "extensions", "rules"])
    await expect(slot(region).locator("> *").first()).toBeVisible();
  await expect(slot("entrances")).toContainText("Desktop");
  await slot("entrances").getByRole("link", { name: "CLI" }).click();
  await expect(page).toHaveURL(/\/map\/entrances\/cli\/$/);
});

test("the parts of a capability say where they are in the code", async ({ page }) => {
  await open(page, "/map/capabilities/chat/?inside");
  const card = page.locator('.map-place:has(> [data-place="capabilities/chat/approvals"])');
  await expect(card.locator("code").first()).toHaveText(/\.ts/);
});

test("cards in a crowded place still say what they are, not only their names", async ({ page }) => {
  for (const [id, one, width, height] of [
    ["repositories", "repositories/penguin-harness", 1440, 900],
    ["engine/packages", "engine/core", 1024, 768],
    ["extensions/plugins", "extensions/plugins/goal", 1024, 768],
  ]) {
    await open(page, `/map/${id}/`, { width, height });
    await expect(place(page, one).locator(".map-line")).toBeVisible();
  }
});

test("libraries stand in bands, each with its sentence", async ({ page }) => {
  await open(page, "/map/libraries/");
  await expect(page.locator(".map-band")).toHaveCount(3);
  await expect(place(page, "libraries/session").locator(".map-line")).toBeVisible();
});

test("a capability shows what carries it, and Back returns to the whole map", async ({ page }) => {
  await open(page);
  await place(page, "capabilities/chat").click();
  await expect(page).toHaveURL(/\/map\/capabilities\/chat\/$/);
  await expect(panel(page).getByRole("heading", { level: 2, name: "Chat" })).toBeVisible();
  await expect(page.locator('.map-slot [data-place="libraries/session"]')).toBeVisible();
  // A command names the file that registers it, as a link to the source.
  await expect(panel(page).locator(".map-commands .map-source").first()).toHaveAttribute(
    "href",
    /^https:\/\/github\.com\/Prism-Shadow\/penguin-harness\/blob\/(?:[0-9a-f]{40}|main)\/.+#L\d+$/,
  );
  await page.goBack();
  await expect(page).toHaveURL(/\/map\/$/);
  await expect(panel(page)).toHaveCount(0);
});

test("an address opens the map where it points", async ({ page }) => {
  await open(page, "/map/capabilities/chat/?inside");
  await expect(place(page, "capabilities/chat/approvals")).toBeInViewport();
  await page.goto("/map/libraries/session/");
  await expect(place(page, "libraries/session")).toHaveAttribute("aria-current", "true");
  await expect(place(page, "libraries/session")).toBeInViewport();
  // A region too, where it takes some scale to open.
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto("/map/libraries/");
  await expect(place(page, "libraries/session")).toBeInViewport();
  // A place that has gone leads to the nearest one that has not.
  await page.goto("/map/capabilities/chat/no-such-place/");
  await expect(page).toHaveURL(/\/map\/capabilities\/chat\/$/);
});

test("the map and the text of a place stay when the text cannot be formatted", async ({ page }) => {
  await page.route(/map-markdown/, (route) => route.abort());
  await open(page, "/map/capabilities/chat/");
  await expect(page.locator(".map-about p").first()).toContainText("Session");
  await expect(place(page, "capabilities/chat")).toBeVisible();
});

test("finds a place by name and flies there", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Control+k");
  await page.keyboard.type("compaction");
  await expect(page.getByRole("option").first()).toContainText(/compaction/i);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/compaction/);
  await still(page);
  const id = new URL(page.url()).pathname.replace(/^\/map\/|\/$/g, "");
  await expect(place(page, id)).toBeInViewport();
  await expect(panel(page)).toBeVisible();
});

test("works from the keyboard alone", async ({ page }) => {
  await open(page);
  const focused = () => page.evaluate(() => document.activeElement?.dataset?.place ?? "");
  for (let press = 0; press < 60 && (await focused()) === ""; press++)
    await page.keyboard.press("Tab");
  await expect(canvas(page).locator("a:focus")).toHaveCount(1);
  for (let press = 0; press < 4 && !/^capabilities\/[^/]+$/.test(await focused()); press++) {
    const before = await focused();
    await page.keyboard.press("ArrowDown");
    await expect.poll(focused).not.toBe(before);
  }
  const id = await focused();
  expect(id).toMatch(/^capabilities\/[^/]+$/);
  await page.keyboard.press("ArrowRight");
  await expect.poll(focused).not.toBe(id);
  const next = await focused();
  await page.keyboard.press("Space");
  await expect(page).toHaveURL(new RegExp(`/map/${next}/$`));
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/map/${next}/\\?inside$`));
  // Out again, one step at a time, to the whole map.
  await expect(async () => {
    await page.keyboard.press("Escape");
    expect(new URL(page.url()).pathname).toBe("/map/");
  }).toPass();
});

test("walks a worked example over the map", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Follow an example" }).click();
  await page.locator(".map-choices button").first().click();
  await expect(page).toHaveURL(/example=.+&step=1$/);
  await panel(page).getByRole("button", { name: "Next" }).click();
  await expect(page).toHaveURL(/step=2$/);
  await still(page);
  await expect(page.locator('.map-place[data-step="current"]')).toHaveCount(1);
  await expect(panel(page).locator('[aria-current="step"]')).toContainText("2");
});

test("opens as a list on a phone, with the map one press away", async ({ page }) => {
  await open(page, "/map/", { width: 360, height: 740 });
  const list = page.getByRole("navigation", { name: "The map as a list" });
  await list.getByRole("link", { name: "Chat", exact: true }).click();
  await expect(panel(page).getByRole("heading", { level: 2, name: "Chat" })).toBeVisible();
  await page.getByRole("button", { name: "Map", exact: true }).click();
  await expect(place(page, "capabilities/chat")).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});

/** Text on the canvas that is cut off, or lies over other text or under a line. */
const untidy = async (page) => {
  // The minimap goes a moment after the map has come to rest.
  await expect(page.locator(".map-minimap[data-shown]")).toHaveCount(0);
  await expect(page.locator(".map-minimap")).toBeHidden();
  return page.evaluate(() => {
    const stage = document.querySelector(".map-stage").getBoundingClientRect();
    const words = [
      ...document.querySelectorAll(
        ".map-title, .map-line, .map-stat, .map-meter, .map-holds > span, .map-slot > *, .map-code > span > *, .map-ties > *, .map-reach > span > *, .map-band > *, .map-step",
      ),
    ].filter((one) => Number(getComputedStyle(one).opacity) > 0.05);
    const boxes = words.map((one) => {
      const range = document.createRange();
      range.selectNodeContents(one);
      return { one, box: range.getBoundingClientRect(), text: one.textContent };
    });
    const found = [];
    for (const { one, box, text } of boxes) {
      if (one.scrollHeight > one.clientHeight + 2) found.push(`cut: ${text}`);
      // Text ends where its card does; only a step's number stands on the card's corner.
      if (one.matches(".map-step")) continue;
      const card = (one.closest(".map-face") ?? one.closest(".map-place"))?.getBoundingClientRect();
      if (card && box.height > 0 && (box.bottom > card.bottom + 1 || box.right > card.right + 1))
        found.push(`past its card: ${text}`);
    }
    for (const [i, a] of boxes.entries()) {
      if (a.box.right < stage.left || a.box.left > stage.right) continue;
      if (a.box.bottom < stage.top || a.box.top > stage.bottom) continue;
      for (const b of boxes.slice(i + 1)) {
        const w = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left);
        const h = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top);
        if (w > 1 && h > 3) found.push(`over: ${a.text} / ${b.text}`);
      }
    }
    // A line keeps clear of every word, and at rest nothing lies on the map but the buttons.
    for (const path of document.querySelectorAll(".map-lines path")) {
      const matrix = path.getScreenCTM();
      const steps = Math.ceil((path.getTotalLength() * matrix.a) / 4);
      const crossed = new Set();
      for (let step = 0; step <= steps; step++) {
        const at = path
          .getPointAtLength((path.getTotalLength() * step) / steps)
          .matrixTransform(matrix);
        for (const { box, text } of boxes)
          if (at.x > box.left && at.x < box.right && at.y > box.top && at.y < box.bottom)
            crossed.add(text);
      }
      for (const text of crossed) found.push(`line through: ${text}`);
    }
    const minimap = document.querySelector(".map-minimap");
    if (minimap && getComputedStyle(minimap).visibility !== "hidden") found.push("minimap");
    return found;
  });
};

test("no text is cut or covered in the regions of a phone's map", async ({ page }) => {
  test.slow();
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const region of ["scenarios", "libraries", "engine", "rules", "repositories"]) {
    await open(page, `/map/${region}/`, { width: 360, height: 740 });
    await page.locator(".map-tools > .map-tool").click();
    await expect(place(page, region)).toBeVisible();
    await still(page);
    expect(await untidy(page), region).toEqual([]);
  }
});

for (const [locale, width, height] of [
  ["en", 1440, 900],
  ["zh", 1440, 900],
  ["en", 1024, 768],
])
  test(`no text is cut or covered at any zoom, ${locale} at ${width}`, async ({ page }) => {
    test.slow();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page, "/map/", { locale, width, height });
    expect(await untidy(page)).toEqual([]);
    for (const id of ["chat", "session", "model", "resources"]) {
      await place(page, `capabilities/${id}`).click();
      await still(page);
      expect(await page.locator(".map-lines path").count()).toBeGreaterThan(0);
      expect(await untidy(page), id).toEqual([]);
    }
    await page.goto("/map/");
    for (const region of ["scenarios", "entrances", "libraries", "engine", "extensions", "rules"]) {
      await page.goto(`/map/${region}/`);
      await still(page);
      expect(await untidy(page), region).toEqual([]);
    }
    await page.goto("/map/");
    await place(page, "capabilities/model").hover();
    for (let turn = 0; turn < 14; turn++) {
      await page.mouse.wheel(0, -90);
      await still(page);
      expect(await untidy(page), `turn ${turn}`).toEqual([]);
    }
    await page.goto("/map/capabilities/session/");
    await still(page);
    expect(await untidy(page)).toEqual([]);
  });
