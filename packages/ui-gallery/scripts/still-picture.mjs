/**
 * What makes a picture of a Gallery frame the same on any day and any machine. Used by the capture
 * script (kit-site's capture-gallery.mjs) and by the comparison with what it took
 * (e2e/kit-snapshots.spec.mjs).
 */

/**
 * Holds the page's date at `time`, in its iframes too, and nothing else. Playwright's own fixed
 * clock also replaces the timers, the animation frames and `performance.now`, which it carries on
 * from one page load to the next: a page that times its settling by them then settles elsewhere.
 */
export async function fixDate(page, time) {
  await page.addInitScript((at) => {
    globalThis.Date = new Proxy(Date, {
      construct: (target, args, newTarget) =>
        Reflect.construct(target, args.length === 0 ? [at] : args, newTarget),
      apply: (target) => new target(at).toString(),
      get: (target, key) => (key === "now" ? () => at : Reflect.get(target, key)),
    });
  }, Date.parse(time));
}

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
 * Waits until a frame has stopped changing: the page's lazy code, its data, and a plugin's own app
 * in an iframe all land after `data-gallery-ready`. Playwright's `networkidle` does not say this:
 * it is reached before a lazy page has attached its iframe, and at times is never reached once it
 * has.
 *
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
