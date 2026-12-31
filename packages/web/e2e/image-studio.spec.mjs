/**
 * Image Studio: the picture is the page, and what it should show is written in the box below it.
 *
 * - Given a Project without an image model, then the page says so and its one button opens Models.
 * - Given a model, when a description is sent with another ratio, then a sheet of that ratio stands
 *   where the picture will be, the button cancels, and the picture comes without moving anything.
 * - And a press on the button that cancels, by the mouse or a key, sends nothing: a picture costs money.
 * - And where the history can't be read, that stands in its place, and the box takes words all the same.
 * - And a request that fails keeps the words and the reference images for another try.
 * - And a picture taken as a reference goes with the next description, beside the words there are.
 * - And what a person wrote over a brief, or in a new one, is there again when they come back, and so
 *   is a picture they took, or a file they added, before the brief's own references were read.
 * - And one of several pictures shows its buttons under the mouse and under the keyboard's focus,
 *   and on a touch screen each shows them all the time.
 * - And the history begins with the second brief; one without a picture says so.
 * - And at every width, in the largest text too, nothing hangs over the page's edge, and the ratio
 *   and the send button are there whole. An open history doesn't take the picture's place by itself,
 *   also not where it was opened in that place before the window was made wide.
 *
 * What the server knows is made up here: no image model is asked for anything.
 */
import { crc32, deflateSync } from "node:zlib";
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { standInBridge } from "./shell-pages.mjs";

const BASE = process.env.BASE_URL;
const PLUGIN = "@penguinharness/multimodal-tools";

/** A grey PNG of these proportions. */
function png(ratio) {
  const [width, height] = ratio.split(":").map((n) => Number(n) * 20);
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    size.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([size, body, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head[8] = 8; // bits for each pixel, all of them grey
  const rows = Buffer.alloc((width + 1) * height, 128);
  for (let y = 0; y < height; y++) rows[y * (width + 1)] = 0;
  return Buffer.concat([
    Buffer.from("\x89PNG\r\n\x1a\n", "latin1"),
    chunk("IHDR", head),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
const PNG = png("1:1");

test.use({ viewport: { width: 1440, height: 860 }, locale: "zh-CN" });
test.describe.configure({ timeout: 180_000 });

const briefOf = (n, more) => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  sessionId: "s" + n,
  prompt: "灯塔 " + n,
  ratio: "16:9",
  created: "2026-12-24T09:00:00.000Z",
  ...more,
});

/** The page with a server of its own: `world` is what that server knows, and may change meanwhile. */
async function open(page, world) {
  Object.assign(world, {
    textSize: "m",
    jobs: [],
    model: true,
    pictures: {},
    refuse: false,
    sent: [],
    reading: Promise.resolve(),
    ...world,
  });
  await page.addInitScript(standInBridge, "darwin");
  await provisionAndLogin(page.request, "image_studio", "password123");
  await setAccountPrefs(page.request, {
    initialPasswordBannerDismissed: true,
    lang: "zh",
    textSize: world.textSize,
  });
  await page.route("**/models/tool-bindings", (route) =>
    route.fulfill({
      json: {
        bindings: [
          {
            key: "t2i",
            package: PLUGIN,
            model: world.model ? { provider: "p", modelId: "m" } : null,
          },
        ],
      },
    }),
  );
  await page.route("**/workbenches/images/api/jobs**", (route) => {
    const request = route.request();
    if (request.url().endsWith("/stop-requested")) {
      const id = request.url().split("/").at(-2);
      world.jobs.find((one) => one.id === id).stopRequested = true;
      return route.fulfill({ json: {} });
    }
    if (request.method() === "POST") {
      if (world.refuse) return route.fulfill({ status: 500, json: {} });
      const brief = request.postDataJSON();
      world.sent.push(brief);
      const { prompt, ratio, id } = brief;
      const job = briefOf(world.jobs.length + 1, { id, prompt, ratio });
      world.jobs = [job, ...world.jobs];
      return route.fulfill({ json: { job } });
    }
    if (request.url().includes("/references/"))
      return world.reading.then(() => route.fulfill({ contentType: "image/png", body: PNG }));
    const id = /\/jobs\/([^/]+)$/.exec(new URL(request.url()).pathname)?.[1];
    if (!id)
      return route.fulfill(world.lost ? { status: 500, json: {} } : { json: { jobs: world.jobs } });
    const job = world.jobs.find((one) => one.id === id);
    const made = (world.pictures[job.sessionId] ?? 1) > 0;
    const running = world.busy && !made && !job.stopRequested;
    return route.fulfill({
      json: { job, session: { status: running ? "running" : "completed", text: "" } },
    });
  });
  await page.route("**/sessions/*/abort", (route) => route.fulfill({ status: 202, json: {} }));
  await page.route("**/multimodal-tools/sessions/**", (route) => {
    const [, sessionId, rest] = /\/sessions\/([^/]+)\/(.*)$/.exec(
      new URL(route.request().url()).pathname,
    );
    if (rest === "runs") return route.fulfill({ json: { runs: [] } });
    if (rest !== "files") {
      const { ratio } = world.jobs.find((one) => one.sessionId === sessionId);
      return route.fulfill({ contentType: "image/png", body: png(ratio) });
    }
    const count = world.pictures[sessionId] ?? 1;
    return route.fulfill({
      json: {
        files: Array.from({ length: count }, (_, k) => ({
          name: `picture-${k}.png`,
          operation: "t2i",
          mimeType: "image/png",
        })),
      },
    });
  });
  await page.goto(`${BASE}/apps?app=default_agent%2Fimages`);
  return page.frameLocator("[data-window]:not([inert]) iframe");
}

const words = (frame) => frame.getByRole("textbox", { name: "描述想要的图像" });

test("without an image model the page says so, and its button opens Models", async ({ page }) => {
  const frame = await open(page, { model: false });
  await expect(frame.getByText("本 Project 还没有图像模型")).toBeVisible({ timeout: 60_000 });
  await expect(frame.getByRole("button")).toHaveCount(1);
  await frame.getByRole("button", { name: "选择图像模型" }).click();
  await expect(page).toHaveURL(/\/models/);
});

test("a history that can't be read stands beside a box that works", async ({ page }) => {
  const world = { jobs: [briefOf(1), briefOf(2)], lost: true, busy: true, pictures: { s3: 0 } };
  const frame = await open(page, world);
  const history = frame.getByRole("navigation", { name: "历史记录" });
  await expect(history.getByText("无法读取历史记录")).toBeVisible({ timeout: 60_000 });
  await words(frame).fill("黄昏的港湾");
  // Trying again takes nothing from the box, whether it helps or not.
  await history.getByRole("button", { name: "重试" }).click();
  await expect(history.getByText("无法读取历史记录")).toBeVisible();
  await expect(words(frame)).toHaveValue("黄昏的港湾");
  world.lost = false;
  await history.getByRole("button", { name: "重试" }).click();
  await expect(history.getByRole("button", { name: /^灯塔/ })).toHaveCount(2);
  await expect(history.getByText("无法读取历史记录")).toHaveCount(0);
  await expect(words(frame)).toHaveValue("黄昏的港湾");
  await words(frame).press("Enter");
  await expect(history.getByRole("listitem")).toHaveCount(3);
  expect(world.sent).toMatchObject([{ prompt: "黄昏的港湾" }]);
});

test("a description is drawn where its sheet stood, and nothing moves", async ({ page }) => {
  const world = { busy: true, pictures: { s1: 0 } };
  const frame = await open(page, world);
  await expect(words(frame)).toBeVisible({ timeout: 60_000 });
  await frame.getByRole("combobox", { name: "画幅比例" }).click();
  await frame.getByRole("option", { name: /^4:3/ }).click();
  await words(frame).fill("黄昏的港湾");
  await words(frame).press("Enter");
  await expect(frame.getByRole("button", { name: "取消生成" })).toBeVisible();
  expect(world.sent).toMatchObject([{ prompt: "黄昏的港湾", ratio: "4:3" }]);

  const sheet = await frame.locator('[data-slot="image"]').boundingBox();
  expect(sheet.width / sheet.height).toBeCloseTo(4 / 3, 1);
  const box = await frame.locator('[data-slot="prompt-input"]').boundingBox();
  world.pictures.s1 = 1;
  const picture = frame.getByRole("img", { name: "黄昏的港湾" });
  await expect(picture).toBeVisible();
  await expect(frame.getByRole("link", { name: "下载" })).toBeVisible();
  const drawn = await picture.boundingBox();
  for (const side of ["x", "y", "width", "height"])
    expect(Math.abs(drawn[side] - sheet[side]), side).toBeLessThanOrEqual(1);
  expect(await frame.locator('[data-slot="prompt-input"]').boundingBox()).toEqual(box);
  await expect(frame.getByRole("button", { name: "生成图像" })).toBeEnabled();
});

test("the button that cancels sends nothing, whichever way it is pressed", async ({ page }) => {
  const world = { busy: true, pictures: { s1: 0, s2: 0, s3: 0 } };
  const frame = await open(page, world);
  const cancel = frame.getByRole("button", { name: "取消生成" });
  await words(frame).fill("黄昏的灯塔", { timeout: 60_000 });
  for (const [turn, press] of [
    () => cancel.click(),
    () => cancel.press("Enter"),
    () => cancel.press("Space"),
  ].entries()) {
    await frame.getByRole("button", { name: "生成图像" }).click();
    await expect(cancel).toBeVisible();
    await press();
    await expect(frame.getByText("已取消")).toBeVisible();
    // A second request would have gone out with the press.
    await page.waitForTimeout(500);
    expect(world.sent).toHaveLength(turn + 1);
  }
});

test("a request that fails keeps the words and the reference images", async ({ page }) => {
  const world = { refuse: true };
  const frame = await open(page, world);
  await expect(words(frame)).toBeVisible({ timeout: 60_000 });
  await frame
    .locator("input[type=file]")
    .setInputFiles({ name: "buoy.png", mimeType: "image/png", buffer: PNG });
  await words(frame).fill("同一个浮标，换成蓝色");
  await frame.getByRole("button", { name: "生成图像" }).click();
  await expect(frame.getByRole("alert")).toContainText("请求失败");
  await expect(words(frame)).toHaveValue("同一个浮标，换成蓝色");
  await expect(frame.getByText("buoy.png")).toBeVisible();

  world.refuse = false;
  await frame.getByRole("button", { name: "生成图像" }).click();
  await expect(frame.getByRole("img", { name: "同一个浮标，换成蓝色" })).toBeVisible();
  expect(world.sent[0].references).toEqual([{ data: PNG.toString("base64") }]);
});

test("a picture is taken as the reference of the next one", async ({ page }) => {
  const world = { jobs: [briefOf(1)] };
  const frame = await open(page, world);
  await frame.getByRole("button", { name: "用作参考图" }).click({ timeout: 60_000 });
  await expect(frame.getByText("第 1 张参考图")).toBeVisible();
  await expect(words(frame)).toHaveValue("灯塔 1");
  await expect(words(frame)).toBeFocused();
  await words(frame).fill("加一艘渡轮");
  await words(frame).press("Enter");
  await expect(frame.getByRole("img", { name: "加一艘渡轮" })).toBeVisible();
  expect(world.sent).toMatchObject([{ prompt: "加一艘渡轮", ratio: "16:9" }]);
  expect(world.sent[0].references).toHaveLength(1);
});

test("what is written over a brief or in a new one is there again on the way back", async ({
  page,
}) => {
  const world = { jobs: [briefOf(2), briefOf(1)] };
  const frame = await open(page, world);
  const past = frame.getByRole("navigation", { name: "历史记录" });
  const row = page.locator('[data-slot="page-bar-row"]').filter({ visible: true });
  const fresh = row.getByRole("button", { name: "新建创作" });
  await expect(words(frame)).toHaveValue("灯塔 2", { timeout: 60_000 });

  // A picture taken as a reference goes beside the words.
  await words(frame).fill("灯塔 2，加一艘渡轮");
  await frame.getByRole("button", { name: "用作参考图" }).click();
  await expect(frame.getByText("第 1 张参考图")).toBeVisible();
  await expect(words(frame)).toHaveValue("灯塔 2，加一艘渡轮");

  // A new brief leaves the open one's words, ratio and pictures where they were.
  await fresh.click();
  await expect(words(frame)).toHaveValue("");
  await expect(frame.getByText("第 1 张参考图")).toHaveCount(0);
  await words(frame).fill("一只浮标");
  await frame.getByRole("combobox", { name: "画幅比例" }).click();
  await frame.getByRole("option", { name: /^3:4/ }).click();
  await frame
    .locator("input[type=file]")
    .setInputFiles({ name: "buoy.png", mimeType: "image/png", buffer: PNG });
  await expect(frame.getByText("buoy.png")).toBeVisible();

  // So does another brief of the history, which has its own.
  await past.getByRole("button", { name: /灯塔 1/ }).click();
  await expect(words(frame)).toHaveValue("灯塔 1");
  await expect(frame.getByText("buoy.png")).toHaveCount(0);
  await past.getByRole("button", { name: /灯塔 2/ }).click();
  await expect(words(frame)).toHaveValue("灯塔 2，加一艘渡轮");
  await expect(frame.getByText("第 1 张参考图")).toBeVisible();
  await fresh.click();
  await expect(words(frame)).toHaveValue("一只浮标");
  await expect(frame.getByText("buoy.png")).toBeVisible();
  await expect(frame.getByRole("combobox", { name: "画幅比例" })).toContainText("3:4");

  // Once it is sent, the next new brief begins empty.
  await words(frame).press("Enter");
  await expect(frame.getByRole("img", { name: "一只浮标" })).toBeVisible();
  expect(world.sent).toMatchObject([{ prompt: "一只浮标", ratio: "3:4" }]);
  expect(world.sent[0].references).toEqual([{ data: PNG.toString("base64") }]);
  await fresh.click();
  await expect(words(frame)).toHaveValue("");
  await expect(frame.getByText("buoy.png")).toHaveCount(0);
});

test("a picture taken before the brief's own references are read is never lost", async ({
  page,
}) => {
  let read;
  const world = {
    jobs: [briefOf(2, { references: [{ name: "own.png", mimeType: "image/png" }] }), briefOf(1)],
    reading: new Promise((done) => (read = done)),
  };
  const frame = await open(page, world);
  const past = frame.getByRole("navigation", { name: "历史记录" });
  await expect(words(frame)).toHaveValue("灯塔 2", { timeout: 60_000 });
  await frame.getByRole("button", { name: "用作参考图" }).click();
  // It would go without the picture now.
  await expect(frame.getByRole("button", { name: "生成图像" })).toBeDisabled();
  await past.getByRole("button", { name: /灯塔 1/ }).click();
  await expect(words(frame)).toHaveValue("灯塔 1");
  await past.getByRole("button", { name: /灯塔 2/ }).click();
  await expect(words(frame)).toHaveValue("灯塔 2");
  read();
  const staged = frame.getByText(/^第 \d 张参考图$/);
  await expect(staged).toHaveText(["第 1 张参考图", "第 2 张参考图"]);

  // And once only, also after another brief was opened in between.
  await past.getByRole("button", { name: /灯塔 1/ }).click();
  await expect(words(frame)).toHaveValue("灯塔 1");
  await expect(staged).toHaveCount(0);
  await past.getByRole("button", { name: /灯塔 2/ }).click();
  await expect(staged).toHaveText(["第 1 张参考图", "第 2 张参考图"]);
  await frame.getByRole("button", { name: "生成图像" }).click();
  await expect.poll(() => world.sent.length).toBe(1);
  expect(world.sent[0].references).toHaveLength(2);
});

test("a file added before the brief's own references are read is never lost", async ({ page }) => {
  let read;
  const world = {
    jobs: [briefOf(2, { references: [{ name: "own.png", mimeType: "image/png" }] }), briefOf(1)],
    reading: new Promise((done) => (read = done)),
  };
  const frame = await open(page, world);
  const past = frame.getByRole("navigation", { name: "历史记录" });
  const away = async () => {
    await past.getByRole("button", { name: /灯塔 1/ }).click();
    await expect(words(frame)).toHaveValue("灯塔 1");
    await expect(frame.getByText("buoy.png")).toHaveCount(0);
    await past.getByRole("button", { name: /灯塔 2/ }).click();
    await expect(words(frame)).toHaveValue("灯塔 2");
  };
  await expect(words(frame)).toHaveValue("灯塔 2", { timeout: 60_000 });
  // Dropped anywhere on the page, as from the Finder.
  const dropped = await frame.locator("body").evaluateHandle((_, data) => {
    const all = new DataTransfer();
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    all.items.add(new File([bytes], "buoy.png", { type: "image/png" }));
    return all;
  }, PNG.toString("base64"));
  await frame.locator("body").dispatchEvent("dragover", { dataTransfer: dropped });
  await frame.locator("body").dispatchEvent("drop", { dataTransfer: dropped });
  await expect(frame.getByText("buoy.png")).toHaveCount(1);

  await away();
  await expect(frame.getByText("buoy.png")).toHaveCount(1);
  read();
  await expect(frame.getByText("第 1 张参考图")).toHaveCount(1);
  await expect(frame.getByText("buoy.png")).toHaveCount(1);

  // And once only, also after another brief was opened in between.
  await away();
  await expect(frame.getByText("buoy.png")).toHaveCount(1);
  await frame.getByRole("button", { name: "生成图像" }).click();
  await expect.poll(() => world.sent.length).toBe(1);
  expect(world.sent[0].references).toHaveLength(2);
});

test("a history opened in the picture's place is not there again on the next narrowing", async ({
  page,
}) => {
  await page.setViewportSize({ width: 900, height: 860 });
  const frame = await open(page, { jobs: [briefOf(2), briefOf(1)] });
  const past = frame.getByRole("navigation", { name: "历史记录" });
  const picture = frame.getByRole("img", { name: "灯塔 2" }).and(frame.locator("main img"));
  await expect(picture).toBeVisible({ timeout: 60_000 });
  // Beside the sidebar the page is narrow, and the window still has its top row.
  const drawn = (width) =>
    expect
      .poll(() =>
        frame.locator("body").evaluate(async () => {
          for (let n = 0; n < 2; n++) await new Promise((next) => requestAnimationFrame(next));
          return window.innerWidth < 768 ? "narrow" : "wide";
        }),
      )
      .toBe(width);
  await drawn("narrow");
  const row = page.locator('[data-slot="page-bar-row"]').filter({ visible: true });
  await row.getByRole("button", { name: "历史记录" }).click();
  await expect(past).toBeVisible();
  await expect(picture).toBeHidden();
  await page.setViewportSize({ width: 1440, height: 860 });
  await drawn("wide");
  await expect(picture).toBeVisible();
  await page.setViewportSize({ width: 900, height: 860 });
  await drawn("narrow");
  await expect(picture).toBeVisible();
  await expect(words(frame)).toBeVisible();
  await expect(past).toBeHidden();
});

test("one of several pictures is taken with the mouse or the keyboard", async ({ page }) => {
  const world = { jobs: [briefOf(1)], pictures: { s1: 4 } };
  const frame = await open(page, world);
  const second = frame.locator('[data-slot="image-grid"] > div').nth(1);
  const shown = second.getByRole("link", { name: "下载" }).locator("xpath=..");
  await expect(shown).toHaveCSS("opacity", "0", { timeout: 60_000 });
  await second.hover();
  await expect(shown).toHaveCSS("opacity", "1");
  await page.mouse.move(0, 0);
  await expect(shown).toHaveCSS("opacity", "0");
  await second.getByRole("button", { name: "用作参考图" }).focus();
  await expect(shown).toHaveCSS("opacity", "1");
  await page.keyboard.press("Enter");
  await expect(words(frame)).toBeFocused();
  await expect(frame.getByText("第 1 张参考图")).toBeVisible();
  await words(frame).fill("只留这一张");
  await words(frame).press("Enter");
  await expect.poll(() => world.sent.length).toBe(1);
  expect(world.sent[0].references).toHaveLength(1);
});

test.describe("touch", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("every one of several pictures shows its buttons", async ({ page }) => {
    const world = { jobs: [briefOf(1)], pictures: { s1: 4 } };
    const frame = await open(page, world);
    const cells = frame.locator('[data-slot="image-grid"] > div');
    await expect(cells).toHaveCount(4, { timeout: 60_000 });
    for (const cell of await cells.all()) {
      await expect(cell.getByRole("link", { name: "下载" }).locator("xpath=..")).toHaveCSS(
        "opacity",
        "1",
      );
      await expect(cell.getByRole("button", { name: "用作参考图" })).toBeInViewport({ ratio: 1 });
    }
    await cells.nth(2).getByRole("button", { name: "用作参考图" }).tap();
    await expect(frame.getByText("第 1 张参考图")).toBeVisible();
  });
});

test("the history begins with the second brief and says which has no picture", async ({ page }) => {
  const world = { jobs: [briefOf(1)] };
  const frame = await open(page, world);
  await expect(frame.getByRole("img", { name: "灯塔 1" })).toBeVisible({ timeout: 60_000 });
  await expect(frame.getByRole("navigation", { name: "历史记录" })).toHaveCount(0);

  world.jobs = [briefOf(3), briefOf(2), briefOf(1)];
  world.pictures = { s2: 0 };
  await page.reload();
  const past = frame.getByRole("navigation", { name: "历史记录" });
  await expect(past.getByRole("button")).toHaveCount(3, { timeout: 60_000 });
  await expect(past.getByRole("button", { name: /灯塔 2/ })).toContainText("没有图像");
  await past.getByRole("button", { name: /灯塔 2/ }).click();
  await expect(words(frame)).toHaveValue("灯塔 2");
  await expect(frame.getByText("没有生成图像")).toBeVisible();
  await expect(frame.getByRole("button", { name: "重试" })).toBeVisible();

  // Both of the page's buttons stand on the window's top row.
  const row = page.locator('[data-slot="page-bar-row"]').filter({ visible: true });
  const shown = row.getByRole("button", { name: "历史记录" });
  await expect(shown).toHaveAttribute("aria-pressed", "true");
  await shown.click();
  await expect(past).toHaveCount(0);
  await expect(shown).toHaveAttribute("aria-pressed", "false");
  await row.getByRole("button", { name: "新建创作" }).click();
  await expect(words(frame)).toHaveValue("");
  await expect(words(frame)).toBeFocused();
});

for (const textSize of ["m", "xl"])
  test(`nothing hangs over the page's edge at any width, text ${textSize}`, async ({ page }) => {
    const long = "一座灯塔".repeat(60);
    const frame = await open(page, {
      textSize,
      jobs: [briefOf(1, { prompt: long }), briefOf(2, { prompt: long })],
      pictures: { s1: 4 },
    });
    await expect(frame.getByRole("img", { name: long }).first()).toBeVisible({ timeout: 60_000 });
    for (const width of [1440, 1180, 1000, 860, 700, 560, 390, 1440]) {
      await page.setViewportSize({ width, height: 700 });
      await expect
        .poll(
          () =>
            frame.locator("main").evaluate((main) => {
              const edge = document.documentElement.clientWidth + 0.5;
              const over = [...document.body.querySelectorAll("main button, main img, nav button")]
                .filter((el) => !el.closest(".overflow-x-auto"))
                .filter((el) => {
                  const { left, right, width } = el.getBoundingClientRect();
                  return width > 0 && (left < -0.5 || right > edge);
                });
              return [over.length, main.scrollWidth - main.clientWidth];
            }),
          { message: `at ${width} px` },
        )
        .toEqual([0, 0]);
      for (const part of [
        frame.getByRole("combobox", { name: "画幅比例" }),
        frame.getByRole("button", { name: "生成图像" }),
      ])
        await expect(part, `at ${width} px`).toBeInViewport({ ratio: 1 });
      // The open history gives way to the picture on a narrow page and is back on a wide one.
      const room = await frame.locator("main").evaluate(() => window.innerWidth);
      await expect(
        frame.getByRole("navigation", { name: "历史记录" }),
        `at ${width} px`,
      ).toHaveCount(room < 768 ? 0 : 1);
    }
  });
