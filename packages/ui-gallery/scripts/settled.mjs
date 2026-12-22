/**
 * Waits until a Gallery frame has stopped changing, so a still picture shows the whole page on a
 * slow machine as on a fast one: the page's lazy code, its data, and a plugin's own app in an
 * iframe all land after `data-gallery-ready`. Used by the capture script (kit-site's
 * capture-gallery.mjs) and by the comparison with what it took (e2e/kit-snapshots.spec.mjs).
 *
 * Playwright's `networkidle` does not say this: it is reached before a lazy page has attached its
 * iframe, and at times is never reached once it has.
 */

const STEP_MS = 100;

/** What the page and its iframes have drawn, in numbers; null while an iframe is still empty. */
async function drawn(page) {
  try {
    const frames = await Promise.all(
      page.frames().map((frame) =>
        frame.evaluate(() => ({
          loaded: document.readyState === "complete",
          elements: document.querySelectorAll("*").length,
          text: document.body.innerText.length,
        })),
      ),
    );
    if (frames.some((frame) => !frame.loaded || frame.text === 0)) return null;
    return frames.map((frame) => `${frame.elements}:${frame.text}`).join(" ");
  } catch {
    // An iframe left or navigated during the reading.
    return null;
  }
}

/**
 * Returns once `quiet` ms of readings in a row are the same. Each reading waits for the page's
 * main thread, so a busy page is given longer. A page still changing after `limit` ms is left as
 * it is: the picture then shows it.
 */
export async function settled(page, { quiet = 1500, limit = 30_000 } = {}) {
  const until = Date.now() + limit;
  let last = null;
  let still = 0;
  while (still < quiet && Date.now() < until) {
    await page.waitForTimeout(STEP_MS);
    const now = await drawn(page);
    still = now !== null && now === last ? still + STEP_MS : 0;
    last = now;
  }
}
