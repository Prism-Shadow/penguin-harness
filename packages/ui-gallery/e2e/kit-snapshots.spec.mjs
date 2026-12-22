/**
 * The Gallery's reviewed WebPs are the single baseline. Compare low-frequency layout and
 * colour so font hinting and WebP compression differences do not count as a redesign.
 * On failure the full-resolution pair goes to the test report for inspection.
 */
import { test, expect } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import { CAPTURE_CLOCK, SURFACES } from "../src/app/surfaces.ts";

const views = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } };

for (const [view, viewport] of Object.entries(views)) {
  for (const mode of ["light", "dark"]) {
    for (const lang of ["en", "zh"]) {
      test.describe(`Gallery ${view} ${mode} ${lang}`, () => {
        test.use({
          viewport,
          deviceScaleFactor: view === "phone" ? 2 : 1,
          timezoneId: CAPTURE_CLOCK.timezoneId,
        });
        for (const surface of SURFACES) {
          test(surface.id, async ({ page }, testInfo) => {
            const query = new URLSearchParams({ route: surface.route, mode, lang });
            if (surface.signedOut) query.set("auth", "out");
            if (surface.open) query.set("open", surface.open);
            if (surface.window) query.set("window", surface.window);
            if (surface.company) query.set("company", "1");
            await page.clock.setFixedTime(new Date(CAPTURE_CLOCK.time));
            await page.goto(`/app.html?${query}`);
            await page.locator("html[data-gallery-ready]").waitFor();
            if (surface.open) await page.locator("[data-settings-page]").waitFor();
            await page.evaluate(() => document.fonts.ready.then(() => undefined));
            // Match capture-gallery.mjs, including the wait for lazy plugin sections: first their
            // code, however slow the machine, then the time their data takes to land.
            await page.waitForLoadState("networkidle");
            await page.waitForTimeout(1500);
            await expect(
              page.getByText(/Something broke the page|页面出错了/, { exact: true }),
            ).toHaveCount(0);
            const path = new URL(
              `../../kit-site/public/gallery/after/${view}/${mode}-${lang}/${surface.id}.webp`,
              import.meta.url,
            );
            const expected = await readFile(path);
            const actual = await page.screenshot();
            const delta = await page.evaluate(
              async ([reference, screenshot]) => {
                const canvas = document.createElement("canvas");
                canvas.width = Math.round(innerWidth / 16);
                canvas.height = Math.round(innerHeight / 16);
                const ctx = canvas.getContext("2d", { willReadFrequently: true });
                const pixels = async (source) => {
                  const image = new Image();
                  image.src = source;
                  await image.decode();
                  if (
                    image.width !== innerWidth * devicePixelRatio ||
                    image.height !== innerHeight * devicePixelRatio
                  )
                    throw new Error("Wrong capture dimensions");
                  ctx.imageSmoothingQuality = "high";
                  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
                  return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
                };
                const a = await pixels(reference),
                  b = await pixels(screenshot);
                let changed = 0,
                  total = 0;
                for (let i = 0; i < a.length; i += 4) {
                  const gap = Math.max(...[0, 1, 2].map((c) => Math.abs(a[i + c] - b[i + c])));
                  total += gap;
                  if (gap > 32) changed++;
                }
                return { mean: (total * 4) / a.length, changed: (changed * 4) / a.length };
              },
              [
                `data:image/webp;base64,${expected.toString("base64")}`,
                `data:image/png;base64,${actual.toString("base64")}`,
              ],
            );
            if (delta.mean > 7 || delta.changed > 0.06) {
              // The list reporter embeds byte attachments only in the trace.
              // Keep the originals directly inspectable in the uploaded job artifact.
              await Promise.all([
                writeFile(testInfo.outputPath("reference.webp"), expected),
                writeFile(testInfo.outputPath("actual.png"), actual),
              ]);
              await testInfo.attach("reference", { body: expected, contentType: "image/webp" });
              await testInfo.attach("actual", { body: actual, contentType: "image/png" });
              throw new Error(`Gallery changed on ${surface.id}: ${JSON.stringify(delta)}`);
            }
          });
        }
      });
    }
  }
}
