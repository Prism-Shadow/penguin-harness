/**
 * The pictures of the home page's cases, taken from the page itself: every workbench as it starts,
 * which is how it stands with reduced motion.
 *
 *   node scripts/case-pictures.mjs [--base http://127.0.0.1:7366] [--only wiki,orders] [--out <dir>]
 *
 * Needs the dev server of this package and an ffmpeg with libwebp. Take them again after a change
 * to what a workbench shows first.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { chromium } from "@playwright/test";

const CASES = ["raffle", "orders", "plates", "wiki", "approval"];
const LAYOUTS = {
  desktop: { viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1.5 },
  phone: {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  },
};
const { values } = parseArgs({
  options: {
    base: { type: "string", default: "http://127.0.0.1:7366" },
    only: { type: "string", default: CASES.join(",") },
    out: {
      type: "string",
      default: fileURLToPath(new URL("../src/sections/cases/pictures", import.meta.url)),
    },
  },
});

const webp = (from, to, more = []) => {
  const { status } = spawnSync(
    "ffmpeg",
    [
      ...["-y", "-loglevel", "error", "-i", from, ...more],
      ...["-c:v", "libwebp", "-preset", "text", "-quality", "80", "-compression_level", "6", to],
    ],
    { stdio: "inherit" },
  );
  if (status !== 0) throw new Error(`ffmpeg: ${to}`);
};

mkdirSync(values.out, { recursive: true });
const shot = path.join(values.out, "shot.png");
// The racing game further up is not needed here, and heavy without a graphics card.
const browser = await chromium.launch({ args: ["--disable-3d-apis"] });
for (const [layout, device] of Object.entries(LAYOUTS)) {
  for (const lang of ["zh", "en"]) {
    for (const mode of ["light", "dark"]) {
      const page = await browser.newPage({
        ...device,
        locale: lang === "zh" ? "zh-CN" : "en-US",
        colorScheme: mode,
        reducedMotion: "reduce",
      });
      page.on("pageerror", (error) => {
        throw error;
      });
      await page.goto(`${values.base}/#cases`, { waitUntil: "load" });
      // The window's round corners are its own, not the workbench's.
      await page.addStyleTag({ content: ".case-window { border-radius: 0 !important }" });
      for (const id of values.only.split(",")) {
        await page.locator("#cases").getByRole("tab").nth(CASES.indexOf(id)).click();
        const app = page.locator(`.case-app .case-${id}`);
        await app.waitFor({ timeout: 30_000 });
        await app.scrollIntoViewIfNeeded();
        await page.mouse.move(2, 2);
        await page.waitForTimeout(900);
        await app.screenshot({ path: shot });
        const look = `${lang}-${mode}`;
        webp(shot, path.join(values.out, `${id}-${layout}-${look}.webp`));
        if (layout === "desktop")
          webp(shot, path.join(values.out, `${id}-small-${look}.webp`), [
            "-vf",
            "scale=480:-1:flags=lanczos",
          ]);
      }
      await page.close();
    }
  }
}
rmSync(shot);
await browser.close();
