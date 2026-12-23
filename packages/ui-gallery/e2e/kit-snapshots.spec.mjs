/**
 * Holds every surface of the app to its reviewed picture (packages/kit-site/public/gallery/after),
 * then breaks some of the pages on purpose and expects the same comparison to fail: a check that
 * cannot see a blank column or a missing title says nothing about the page that passed.
 *
 * A change that is meant to alter what a page looks like takes new pictures in the same branch, on
 * CI: packages/kit-site/scripts/capture-gallery.mjs says how. On another system a few pages fail.
 */
import { test as base, expect } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import { comparePictures, pictureFails, tellDrift } from "../scripts/compare-pictures.mjs";
import { PICTURE_BREAKS, breakPage, faultsFor, mendPage } from "../scripts/picture-breaks.mjs";
import {
  LAUNCH,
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

/** A fault shows alike in every language: two looks put it on each surface, light and dark. */
const FAULT_LOOKS = ["light-en", "dark-zh"];

for (const [view, { scale }] of Object.entries(VIEWS)) {
  for (const mode of ["light", "dark"]) {
    for (const lang of ["en", "zh"]) {
      test.describe(`Gallery ${view} ${mode} ${lang}`, () => {
        for (const surface of SURFACES) {
          test(surface.id, async ({ open, baseURL }, testInfo) => {
            const page = await open(view);
            await holdStill(page, CAPTURE_CLOCK.time);
            await openSurface(page, new URL("app.html", baseURL), surface, { mode, lang });
            await expect(
              page.getByText(/Something broke the page|页面出错了/, { exact: true }),
            ).toHaveCount(0);
            const reference = await readFile(
              new URL(
                `../../kit-site/public/gallery/after/${view}/${mode}-${lang}/${surface.id}.webp`,
                import.meta.url,
              ),
            );
            const compare = async (picture) => {
              const drift = await comparePictures(page, reference, picture, scale);
              expect(drift, "the picture and the page are of one size").not.toBeNull();
              return drift;
            };
            const actual = await takePicture(page);
            const drift = await compare(actual);
            const told = [`${view} ${mode} ${lang} ${surface.id}: ${tellDrift(drift)}`];
            if (pictureFails(drift)) {
              // The list reporter embeds byte attachments only in the trace.
              // Keep the originals directly inspectable in the uploaded job artifact.
              await Promise.all([
                writeFile(testInfo.outputPath("reference.webp"), reference),
                writeFile(testInfo.outputPath("actual.png"), actual),
              ]);
              await testInfo.attach("reference", { body: reference, contentType: "image/webp" });
              await testInfo.attach("actual", { body: actual, contentType: "image/png" });
              throw new Error(
                `${surface.id} no longer looks like its picture: ${tellDrift(drift)}. ` +
                  "If the change is meant, take new pictures (kit-site's scripts/capture-gallery.mjs).",
              );
            }
            const faults =
              process.env.GALLERY_FAULTS === "all"
                ? PICTURE_BREAKS
                : faultsFor(surface, view, SURFACES);
            for (const fault of FAULT_LOOKS.includes(`${mode}-${lang}`) ? faults : []) {
              const parts = await breakPage(page, fault);
              if (fault.shows(surface, view))
                expect.soft(parts, `${fault.name}: its parts are on screen`).toBeGreaterThan(0);
              if (parts > 0) {
                const seen = await compare(await takePicture(page));
                expect
                  .soft(pictureFails(seen), `the check sees ${fault.name}: ${tellDrift(seen)}`)
                  .toBe(true);
                told.push(`${fault.name}: ${tellDrift(seen)}`);
              }
              await mendPage(page);
            }
            // How far each page is from its limits (compare-pictures.mjs).
            console.log(told.join(" | "));
            await page.close();
          });
        }
      });
    }
  }
}
