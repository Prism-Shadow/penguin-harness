/**
 * Doodle on the kit. The theme sets the paper, the ink, the faces and the shadows; which boxes have
 * an outline is the kit's, the same in every theme (packages/kit/DESIGN.md, Theme packs).
 *
 * - Small grey text (a work group's step count and time, a provider's number of models) reads at 4.5:1 on
 *   the paper it is written on.
 * - A notice and a password field show their whole edge, painted, in light and dark.
 * - The password reminder opens its dialog, whose fields the keyboard reaches; Escape closes it.
 * - A start-page example fills the draft and is marked while the draft is untouched; picking an app
 *   to optimize asks before it replaces words the user typed.
 *
 * Check the paint rather than a particular CSS rule.
 */
import { expect, test } from "@playwright/test";
import { contrastRatio, parseColor } from "../../ui/src/testing/color.ts";

/** The text's contrast against the first opaque fill behind it. */
async function expectCaptionInk(text) {
  await expect(text).toBeVisible();
  const [ink, stock] = await text.evaluate((el) => {
    const canvas = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true });
    const pixel = (css) => {
      canvas.clearRect(0, 0, 1, 1);
      canvas.fillStyle = css;
      canvas.fillRect(0, 0, 1, 1);
      return [...canvas.getImageData(0, 0, 1, 1).data];
    };
    let paper = el;
    while (paper && pixel(getComputedStyle(paper).backgroundColor)[3] < 255) {
      paper = paper.parentElement;
    }
    const fill = pixel(paper ? getComputedStyle(paper).backgroundColor : "white");
    return [pixel(getComputedStyle(el).color), fill].map((c) => `rgb(${c.slice(0, 3).join(" ")})`);
  });
  expect(
    contrastRatio(parseColor(ink), parseColor(stock)),
    `small text ${ink} against its paper ${stock}`,
  ).toBeGreaterThanOrEqual(4.5);
}

async function expectPaperEdge(page, surface) {
  await expect(surface).toBeVisible();
  const { edge, radius } = await surface.evaluate((el) => {
    const style = getComputedStyle(el);
    return {
      edge: style.borderLeftColor,
      radius: Math.max(
        ...[
          style.borderTopLeftRadius,
          style.borderTopRightRadius,
          style.borderBottomLeftRadius,
          style.borderBottomRightRadius,
        ].map(parseFloat),
      ),
    };
  });
  const png = await surface.screenshot({ animations: "disabled", scale: "css" });
  const sides = await page.evaluate(
    async ({ png, edge, radius }) => {
      const image = await createImageBitmap(
        await (await fetch("data:image/png;base64," + png)).blob(),
      );
      const { width, height } = image;
      const ctx = new OffscreenCanvas(width, height).getContext("2d");
      ctx.fillStyle = edge;
      ctx.fillRect(0, 0, 1, 1);
      const ink = ctx.getImageData(0, 0, 1, 1).data;
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(image, 0, 0);
      const pixels = ctx.getImageData(0, 0, width, height).data;
      const matches = (x, y) => {
        const offset = 4 * (y * width + x);
        return (
          ink[3] === 255 && [0, 1, 2].every((c) => Math.abs(pixels[offset + c] - ink[c]) <= 14)
        );
      };
      // A fractional layout box can round either way when the browser crops the screenshot.
      // Sample one to three device pixels inside the long straight portion of each edge.
      return ["top", "right", "bottom", "left"].map((side) => {
        const horizontal = side === "top" || side === "bottom";
        const length = horizontal ? width : height;
        const fractions = length >= 4 * radius ? [0.25, 0.5, 0.75] : [0.5];
        return fractions.every((fraction) => {
          const line = Math.floor(length * fraction);
          return [0, 1, 2].some((depth) =>
            horizontal
              ? matches(line, side === "top" ? depth : height - 1 - depth)
              : matches(side === "left" ? depth : width - 1 - depth, line),
          );
        });
      });
    },
    { png: png.toString("base64"), edge, radius },
  );
  expect(sides, "painted top, right, bottom and left borders").toEqual([true, true, true, true]);
}

// Compact starts folded. Let the opening transition finish before sampling the closing edge.
async function openRunningGroup(page) {
  const frame = page
    .locator(".ui-frame")
    .filter({ has: page.locator('[data-group-header][data-state="running"]') })
    .first();
  const head = frame.locator("[data-group-header]");
  await expect(head).toHaveAttribute("aria-expanded", "false");
  await head.click();
  await expect(head).toHaveAttribute("aria-expanded", "true");
  await expect(frame.locator(":scope > [data-fold]")).toHaveAttribute("data-fold", "settled");
  return { frame, head };
}

for (const [mode, lang, width] of [
  ["light", "en", 1280],
  ["dark", "zh", 390],
]) {
  test(`Doodle's small text reads on its paper, and its notices and fields show their edge (${mode})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 850 });
    const prefs = new URLSearchParams({ theme: "doodle", mode, lang });
    await page.goto(`/app.html?route=/chat/s-link-check&${prefs}`);
    const head = page.locator('[data-group-header][data-state="running"]').first();
    // A phone leaves the step count out of the line.
    if (width >= 640) await expectCaptionInk(head.locator("[data-step-count]"));
    await expectCaptionInk(head.locator('[data-slot="elapsed-time"]'));

    await page.goto(`/app.html?route=/chat/s-harness-rows&${prefs}`);
    await expectPaperEdge(page, page.locator('[data-slot="alert"]').first());
    await expectCaptionInk(page.locator('[data-slot="harness-note"] span span').first());

    await page.goto(`/app.html?route=/chat/new&notices=1&${prefs}`);
    const banner = page.locator('[data-slot="alert-banner"]').first();
    await banner.getByRole("button", { name: lang === "en" ? "Change now" : "去修改" }).click();
    const password = page.getByRole("dialog");
    const field = password.locator('input[type="password"]');
    await expectPaperEdge(page, password.locator('[data-slot="password-input"]').nth(1));
    for (
      let i = 0;
      i < 8 && !(await field.first().evaluate((el) => el === document.activeElement));
      i++
    ) {
      await page.keyboard.press("Tab");
    }
    await expect(field.first()).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(password).toHaveCount(0);

    await page.goto(`/app.html?route=/models&${prefs}`);
    await expectCaptionInk(
      page.locator('main [data-group] [data-sidebar="menu-badge"]').getByText(/^\d+$/).first(),
    );
  });
}

for (const [lang, mode, width] of [
  ["zh", "light", 1280],
  ["en", "dark", 390],
]) {
  test(`Doodle preset shortcuts fill the draft and pick an existing app to optimize (${lang})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 850 });
    await page.goto(`/app.html?route=/chat/new&theme=doodle&mode=${mode}&lang=${lang}`);
    const box = page.locator('[data-slot="examples"]');
    const examples = box.locator('[data-slot="suggestion"]');
    await expect(examples).toHaveCount(3);
    const first = examples.first();
    // Suggestions accept keyboard focus after the Agent’s Skills have loaded.
    await expect(first).toBeEnabled();
    await first.focus();
    await page.keyboard.press("Enter");
    await expect(first).toHaveAttribute("aria-current", "true");
    const draft = page.locator('[data-slot="composer"] textarea');
    const text = await draft.inputValue();
    expect(text).not.toBe("");
    await draft.fill(text + "!");
    await expect(box.locator('[aria-current="true"]')).toHaveCount(0);
    const optimizeBtn = examples.nth(1);
    await optimizeBtn.click();
    await expect(page.getByRole("combobox", { name: /Search apps|搜索应用/ })).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    const confirmation = page.getByRole("alertdialog");
    await expect(confirmation).toBeVisible();
    await confirmation.getByRole("button", { name: /^(Cancel|取消)$/ }).click();
    await expect(box.locator('[aria-current="true"]')).toHaveCount(0);
  });
}
