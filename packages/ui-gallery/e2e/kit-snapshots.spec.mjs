/**
 * Draws every surface of the app, the set of pictures Kit Checks compares (scripts/
 * check-pictures.mjs), into the folder `GALLERY_SET` names. It also breaks a few of the pages on
 * purpose and expects the comparison to see it: one that misses a blank column or a lost title says
 * nothing about the pages it passes.
 */
import { test as base, expect } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  comparePictures,
  limitsFor,
  overLimits,
  tellDrift,
  toWebp,
} from "../scripts/compare-pictures.mjs";
import { breakPage, faultsFor, mendPage } from "../scripts/picture-breaks.mjs";
import {
  LAUNCH,
  LOOKS,
  VIEWS,
  holdStill,
  openSurface,
  pagesOf,
  takePicture,
} from "../scripts/still-picture.mjs";
import { CAPTURE_CLOCK, SURFACES } from "../src/app/surfaces.ts";

const test = base.extend({
  open: [({ browser }, use) => use(pagesOf(browser, CAPTURE_CLOCK)), { scope: "worker" }],
});
test.use({ launchOptions: LAUNCH });
// A page is photographed once as it is and once for each fault.
test.describe.configure({ timeout: 180_000 });

const set = process.env.GALLERY_SET;
const everyFault = process.env.GALLERY_FAULTS === "all";

for (const [view, { scale }] of Object.entries(VIEWS)) {
  for (const [look, { mode, lang }] of Object.entries(LOOKS)) {
    test.describe(`Gallery ${view} ${look}`, () => {
      for (const surface of SURFACES) {
        test(surface.id, async ({ open, baseURL }) => {
          const page = await open(view);
          await holdStill(page, CAPTURE_CLOCK.time);
          await openSurface(page, new URL("app.html", baseURL), surface, { mode, lang });
          await expect(
            page.getByText(/Something broke the page|页面出错了/, { exact: true }),
          ).toHaveCount(0);
          const picture = await toWebp(page, await takePicture(page));
          if (set) {
            const file = path.join(set, view, look, `${surface.id}.webp`);
            await mkdir(path.dirname(file), { recursive: true });
            await writeFile(file, picture);
          }

          const told = [];
          for (const fault of faultsFor(surface, view, look, everyFault)) {
            const parts = await breakPage(page, fault);
            if (fault.shows(surface, view))
              expect.soft(parts, `${fault.name}: its parts are on screen`).toBeGreaterThan(0);
            if (parts > 0) {
              const broken = await toWebp(page, await takePicture(page));
              const drift = await comparePictures(page, picture, broken, scale);
              expect
                .soft(
                  overLimits(drift, limitsFor(view, surface.id)),
                  `the check sees ${fault.name}: ${tellDrift(drift)}`,
                )
                .not.toEqual([]);
              told.push(`${fault.name}: ${tellDrift(drift)}`);
            }
            await mendPage(page);
          }
          if (told.length > 0) console.log([`${view} ${look} ${surface.id}`, ...told].join(" | "));
          await page.close();
        });
      }
    });
  }
}
