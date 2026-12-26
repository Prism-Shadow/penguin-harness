/**
 * What makes a picture of a Gallery frame the same on any day and any machine. Used for the sets
 * Kit Checks compares (e2e/kit-snapshots.spec.mjs) and for the docs site's pictures (kit-site's
 * capture-gallery.mjs).
 */

/** The requests each page still waits for. */
const unanswered = new WeakMap();

/**
 * Prepares a page for its pictures, its iframes too; once, before it opens anything.
 *
 * Its date stays at `time`, and nothing else of its clock does. Playwright's own fixed clock also
 * replaces the timers, the animation frames and `performance.now`, which it carries on from one
 * page load to the next: a page that times its settling by them then settles elsewhere.
 *
 * And it counts what is still to come, read by `settled`: the requests without an answer, and what
 * the page's workers have been asked (`workersOwe`). Code takes its colours from one, which on a
 * busy machine outlasts any pause.
 */
export async function holdStill(page, time) {
  const requests = new Set();
  unanswered.set(page, requests);
  page.on("request", (request) => requests.add(request));
  for (const end of ["requestfinished", "requestfailed"])
    page.on(end, (request) => requests.delete(request));

  await page.addInitScript((at) => {
    globalThis.Date = new Proxy(Date, {
      construct: (target, args, newTarget) =>
        Reflect.construct(target, args.length === 0 ? [at] : args, newTarget),
      apply: (target) => new target(at).toString(),
      get: (target, key) => (key === "now" ? () => at : Reflect.get(target, key)),
    });

    const asked = new Map();
    globalThis.workersOwe = () => [...asked.values()].reduce((sum, ids) => sum + ids.size, 0);
    const { postMessage } = Worker.prototype;
    Worker.prototype.postMessage = function (question, ...rest) {
      if (question?.id !== undefined) {
        if (!asked.has(this)) {
          asked.set(this, new Set());
          this.addEventListener("message", (answer) => asked.get(this).delete(answer.data?.id));
          this.addEventListener("error", () => asked.get(this).clear());
        }
        asked.get(this).add(question.id);
      }
      return postMessage.call(this, question, ...rest);
    };
  }, Date.parse(time));
}

const STEP_MS = 100;
/** A machine at work on other things is slow, not wrong. */
const PATIENCE_MS = 120_000;

/**
 * What the page and its iframes have drawn, in numbers, and what they still wait for (`owed`): a
 * file, an iframe with nothing in it, an answer from a worker, an image on screen that has not
 * arrived. An image that arrives changes neither the elements nor the text, so nothing else would
 * tell.
 */
async function drawn(page) {
  try {
    const frames = await Promise.all(
      page.frames().map((frame) =>
        frame.evaluate(() => {
          const elements = document.querySelectorAll("*").length;
          const text = document.body.innerText.length;
          const owed = [...document.images]
            .filter((image) => {
              const box = image.getBoundingClientRect();
              return (
                !(image.complete && image.naturalWidth > 0) &&
                image.checkVisibility() &&
                box.bottom >= 0 &&
                box.right >= 0 &&
                box.top <= innerHeight &&
                box.left <= innerWidth
              );
            })
            .map((image) => `the image ${(image.currentSrc || image.src).slice(0, 120)}`);
          if (globalThis.workersOwe?.()) owed.push("a worker's answer");
          if (document.readyState !== "complete" || text === 0) owed.push(location.pathname);
          return { owed, seen: `${elements}:${text}` };
        }),
      ),
    );
    return {
      owed: [
        ...[...(unanswered.get(page) ?? [])].map((request) => request.url().slice(0, 120)),
        ...frames.flatMap((frame) => frame.owed),
      ],
      seen: frames.map((frame) => frame.seen).join(" "),
    };
  } catch {
    // An iframe left or navigated during the reading.
    return { owed: [], seen: null };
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
 * it is: the picture then shows it. A page still waiting for something is no such page: it is given
 * `patience` ms, and then there is no picture of it.
 */
export async function settled(page, { quiet = 1500, limit = 30_000, patience = PATIENCE_MS } = {}) {
  const begun = Date.now();
  let until = begun + limit;
  let last = null;
  let still = 0;
  while (still < quiet && Date.now() < until) {
    await page.waitForTimeout(STEP_MS);
    const { owed, seen } = await drawn(page);
    if (owed.length > 0) {
      if (Date.now() > begun + patience)
        throw new Error(`Still not there after ${patience / 1000} s: ${owed.join(", ")}`);
      until = Date.now() + limit;
    }
    still = owed.length === 0 && seen !== null && seen === last ? still + STEP_MS : 0;
    last = seen;
  }
}

/**
 * How the browser is started.
 *
 * - On Linux, headless Chromium fits glyphs to whole pixels, which makes text run wider than on
 *   macOS until a line breaks at another word; without hinting both lay it out alike. Elsewhere the
 *   flag changes nothing.
 * - Chromium draws only the part of a tile that has changed, and an icon cut by that part comes out
 *   a shade different: which parts, a busy machine decides anew each time. So it draws tiles whole.
 * - On Linux it smooths the letters of a window now with coloured edges, now in grey, by chance. So
 *   it always takes grey, as on macOS.
 */
export const LAUNCH = {
  args: ["--font-render-hinting=none", "--disable-partial-raster", "--disable-lcd-text"],
};

/** The windows a surface is photographed in: CSS pixels, and device pixels to each. */
export const VIEWS = {
  desktop: { width: 1440, height: 900, scale: 1 },
  phone: { width: 390, height: 844, scale: 2 },
};

/** The looks it is photographed in. */
export const LOOKS = Object.fromEntries(
  ["light", "dark"].flatMap((mode) =>
    ["en", "zh"].map((lang) => [`${mode}-${lang}`, { mode, lang }]),
  ),
);

/**
 * Opens blank pages of a view, one at a time, all of a view in one browser context: what a page has
 * loaded and compiled the next one need not, which more than halves the time. It stays the only
 * thing they share, for app.html gives each a storage of its own.
 */
export function pagesOf(browser, { timezoneId }) {
  const contexts = new Map();
  return async (view) => {
    if (!contexts.has(view)) {
      const { width, height, scale } = VIEWS[view];
      const window = { viewport: { width, height }, deviceScaleFactor: scale };
      contexts.set(view, await browser.newContext({ ...window, timezoneId }));
    }
    return contexts.get(view).newPage();
  };
}

/**
 * Opens a surface of the Gallery as its picture shows it, on the capture's date, and waits until
 * the page stands still. `base` is the served framed document (`…/app.html`); the page's own
 * context gives the window (`VIEWS`) and the timezone (`CAPTURE_CLOCK`). A page opened before
 * keeps its date, so one page can be led through many surfaces.
 */
export async function openSurface(page, base, surface, { mode, lang, quiet } = {}) {
  const url = new URL(base);
  const { route, signedOut, open, window, company } = surface;
  const query = {
    route,
    mode,
    lang,
    still: "1",
    auth: signedOut && "out",
    open,
    window,
    company: company && "1",
  };
  for (const [name, value] of Object.entries(query)) if (value) url.searchParams.set(name, value);
  const timeout = PATIENCE_MS;
  await page.goto(url.href, { waitUntil: "load", timeout });
  await page.waitForSelector("html[data-gallery-ready]", { timeout });
  // A surface that opens Settings is not ready until its page is on screen.
  if (open) await page.waitForSelector("[data-settings-page]", { timeout });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await settled(page, { quiet });
}

/**
 * The picture itself, with what loops for ever (a spinner, a shimmer) at the start of its loop.
 *
 * A line of text that lies between two pixels is drawn on the one or the other, and one page does
 * now this, now that. Hidden and shown again before its picture, it is drawn alike each time.
 */
export async function takePicture(page) {
  await page.evaluate(async () => {
    const drawn = () =>
      new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    document.body.style.opacity = "0";
    await drawn();
    document.body.style.opacity = "";
    await drawn();
  });
  const shoot = () => page.screenshot({ animations: "disabled", timeout: PATIENCE_MS });
  // On Linux the first one after that lacks a part of the App Center's cards, every other time: the
  // browser has not painted them again yet. The next one had them 120 times of 120. (24 December 2026)
  await shoot();
  return shoot();
}
