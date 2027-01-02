/**
 * The real app on a stage whose time stands still between two frames.
 *
 * The page's clock is Playwright's: timers, `Date`, `performance.now` and animation frames move
 * only when the film does. CSS transitions and animations do not follow that clock, so each is
 * paused as it appears and put to its place for every frame. What comes out is the same film on
 * any machine, however slowly the frames are taken.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const APPS = path.join(path.dirname(fileURLToPath(import.meta.url)), "apps");
const TYPES = { ".html": "text/html", ".svg": "image/svg+xml" };
export const FPS = 30;

/** Where a scene's app is served; the gallery's own apps live beside it. */
export const appUrl = (id, file) =>
  `/api/projects/demo/agents/default_agent/workbenches/${id}/ui/${file}`;

/** An installed app of the scene, from its folder in apps/. */
export const app = (id, title, rev) => ({
  id,
  title,
  rev,
  icon: appUrl(id, "icon.svg"),
  src: `${appUrl(id, "index.html")}?version=${rev}`,
});

const ARROW =
  "M5.5 3.21V20.8c0 .45.54.67.85.35l4.86-4.86a.5.5 0 0 1 .35-.15h6.87a.5.5 0 0 0 .35-.85L6.35 2.86a.5.5 0 0 0-.85.35Z";

/** Runs in every document of the page before anything else does. */
function prepare(arrow) {
  // Scrolling is the browser's own animation, which nothing outside can hold.
  for (const name of ["scrollTo", "scrollBy", "scrollIntoView"]) {
    const native = Element.prototype[name];
    Element.prototype[name] = function (...args) {
      const [first] = args;
      if (first && typeof first === "object" && first.behavior) {
        args[0] = { ...first, behavior: "instant" };
      }
      return native.apply(this, args);
    };
  }
  // When each animation began, and null once it has ended: one that holds its last frame stays
  // listed, and must not begin again.
  const known = new WeakMap();
  /** Puts every CSS animation of this document where it is at `now`, ms. */
  window.filmAnimations = (now) => {
    for (const animation of document.getAnimations()) {
      // Streamed words fade from the moment they arrived, which the app writes on them
      // (packages/ui: stream-arrivals.ts) and sets again after every render.
      const arrived = animation.effect?.target?.dataset?.arrive;
      if (!known.has(animation)) known.set(animation, now);
      const began = known.get(animation);
      if (arrived === undefined && began === null) continue;
      const at = arrived === undefined ? now - began : performance.now() - Number(arrived);
      const end = animation.effect?.getComputedTiming().endTime ?? 0;
      animation.pause();
      if (Number.isFinite(end) && at >= end) {
        animation.finish();
        known.set(animation, null);
      } else {
        animation.currentTime = Math.max(0, at);
      }
    }
  };
  if (window.parent !== window) return;
  /** The person's finger: a dot under it, only around a tap. */
  window.filmFinger = (x, y, since) => {
    let dot = document.getElementById("film-pointer");
    if (!dot) {
      dot = document.createElement("div");
      dot.id = "film-pointer";
      dot.style.cssText =
        "position:fixed;left:-22px;top:-22px;z-index:2147483647;pointer-events:none;width:44px;height:44px;border-radius:50%;background:rgb(120 130 150/.45);box-shadow:0 0 0 1.5px rgb(255 255 255/.7)";
      document.documentElement.append(dot);
    }
    const near = Math.max(0, 1 - Math.abs(since) / 260);
    dot.style.opacity = String(Math.min(1, near * 2));
    dot.style.transform = `translate(${x}px, ${y}px) scale(${1.35 - 0.45 * near})`;
  };
  /** The person's hand. */
  window.filmPointer = (x, y, press) => {
    let hand = document.getElementById("film-pointer");
    if (!hand) {
      hand = document.createElement("div");
      hand.id = "film-pointer";
      hand.style.cssText =
        "position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;width:26px;height:26px;transform-origin:5.5px 3px";
      hand.innerHTML = `<svg viewBox="0 0 24 24" width="26" height="26" style="overflow:visible;filter:drop-shadow(0 1.5px 2.5px rgb(0 0 0/.35))"><path d="${arrow}" fill="#111" stroke="#fff" stroke-width="1.5"/></svg>`;
      document.documentElement.append(hand);
    }
    hand.style.transform = `translate(${x - 6}px, ${y - 3.3}px) scale(${press ? 0.84 : 1})`;
  };
}

const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

export class Stage {
  /** Film time, ms from the first frame. */
  now = 0;
  frames = 0;
  #cues = [];
  #hand = null;
  #move = null;
  #press = -1000;

  constructor(page, { onFrame, touch }) {
    this.page = page;
    this.onFrame = onFrame;
    this.touch = touch;
  }

  /** Opens the app on the scene and stops its clock. */
  static async open(context, { base, scene, route, mode, touch, start, onFrame }) {
    await context.clock.install({ time: start });
    await context.addInitScript(prepare, ARROW);
    await context.addInitScript((value) => {
      window.galleryFilmScene = value;
    }, scene);
    // On a phone what the agent made comes up under the conversation: the divider a little higher.
    if (touch) {
      await context.addInitScript(() =>
        localStorage.setItem(
          "penguin.dock.layout",
          JSON.stringify({ scopes: {}, bottomRatio: 0.46 }),
        ),
      );
    }
    const page = await context.newPage();
    page.on("pageerror", (error) => console.error(`page: ${error.message}`));
    await page.route(
      /\/api\/projects\/demo\/agents\/default_agent\/workbenches\//,
      async (route) => {
        const url = new URL(route.request().url());
        const [, id, file] = /\/workbenches\/([^/]+)\/ui\/(.+)$/.exec(url.pathname) ?? [];
        const body = id && (await readFile(path.join(APPS, id, file)).catch(() => null));
        if (!body) return route.fallback();
        return route.fulfill({ body, contentType: TYPES[path.extname(file)] ?? "text/plain" });
      },
    );
    const query = new URLSearchParams({ route, theme: "modern", mode, lang: "en" });
    await page.goto(`${base}/app.html?${query}`, { waitUntil: "load" });
    await page.waitForSelector('[data-gallery-ready="1"]', { timeout: 120_000 });
    // A staged conversation has used no tokens and no time: its header keeps the narrow form,
    // where one icon stands for the readings. A preview's white ground shows as a line beside a
    // dark page when the panel's width is a fraction of a pixel.
    await page.addStyleTag({
      content: `[data-session-toolbar] button > span[class*="session-toolbar:flex"] { display: none !important }
        [data-session-toolbar] button > span[class*="session-toolbar:hidden"] { display: flex !important }
        iframe { background: transparent !important }`,
    });
    return new Stage(page, { onFrame, touch });
  }

  /** Clicks something before the film begins. */
  async click(target) {
    await this.page.waitForTimeout(900);
    await target(this.page).click({ timeout: 8000 });
  }

  /** Lets the app settle, unseen, then holds its clock. */
  async settle(ms = 3000) {
    // A finger rests on nothing: no hint stays open where it last tapped.
    if (this.touch) await this.page.mouse.move(8, 400);
    else if (this.#hand) await this.page.mouse.move(this.#hand.x, this.#hand.y);
    await this.page.waitForTimeout(ms);
    await this.page.clock.pauseAt(await this.page.evaluate(() => Date.now() + 1000));
    await this.#animations(-10_000);
    await this.#animations(0);
  }

  /** Does `run` at `ms` of film time. */
  at(ms, run) {
    this.#cues.push({ ms, run });
    return this;
  }

  /** What the server sends, at `ms`: a scene's call on `window.galleryFilm`. */
  send(ms, method, ...args) {
    return this.at(ms, () =>
      this.page.evaluate(([name, values]) => window.galleryFilm[name](...values), [method, args]),
    );
  }

  /** `[at, records]` pairs of a conversation, from `ms` on. */
  say(ms, sessionId, steps) {
    for (const [at, records] of steps) this.send(ms + at, "say", sessionId, records);
    return this;
  }

  /** The hand sets off at `ms`, is on `target` after `travel`, and clicks unless told not to. */
  point(ms, target, { travel = 520, click = true, at = [0.55, 0.6] } = {}) {
    this.at(ms, async () => {
      const box = await target(this.page).boundingBox();
      if (!box) throw new Error(`Nothing to point at, at ${ms} ms`);
      const to = { x: box.x + box.width * at[0], y: box.y + box.height * at[1] };
      this.#move = { from: this.#hand ?? to, to, start: this.now, travel };
      // A finger does not travel: it is there when it taps.
      if (this.touch) this.#move.from = to;
      if (click) this.#press = this.now + travel + 60;
    });
    if (click) {
      this.at(ms + travel + 60, async () => {
        this.#press = this.now;
        await this.page.mouse.click(this.#hand.x, this.#hand.y);
      });
    }
    return this;
  }

  /** Types `text` into what has the focus, over `length` ms. */
  type(ms, text, length) {
    const keys = [...text];
    keys.forEach((key, i) => {
      this.at(ms + (length * i) / keys.length, () => this.page.keyboard.insertText(key));
    });
    return this;
  }

  press(ms, key) {
    return this.at(ms, () => this.page.keyboard.press(key));
  }

  /** Where the hand is before it moves. */
  hand(x, y) {
    this.#hand = { x, y };
    return this;
  }

  /** Plays to `ms`, handing every frame to `onFrame`. */
  async play(ms) {
    this.#cues.sort((a, b) => a.ms - b.ms);
    for (;;) {
      while (this.#cues[0] && this.#cues[0].ms <= this.now + 0.01) await this.#cues.shift().run();
      await this.#frame();
      await this.onFrame(this.page, this.frames, this.now);
      this.frames += 1;
      if (this.now >= ms) return;
      const next = (this.frames * 1000) / FPS;
      await this.page.clock.runFor(Math.round(next) - Math.round(this.now));
      this.now = next;
    }
  }

  async #frame() {
    // Pictures load in real time too; one that does not come must not hold the film.
    await Promise.race([
      this.page.evaluate(() =>
        Promise.all(
          [...document.images]
            .filter((image) => !image.complete && image.getBoundingClientRect().width > 0)
            .map((image) => image.decode().catch(() => undefined)),
        ),
      ),
      new Promise((done) => setTimeout(done, 400)),
    ]);
    // React hands its work to a message channel, which runs in real time: let it.
    await this.page.evaluate(async () => {
      for (let i = 0; i < 3; i += 1) {
        await new Promise((done) => {
          const { port1, port2 } = new MessageChannel();
          port1.onmessage = done;
          port2.postMessage(0);
        });
      }
    });
    await this.#animations(this.now);
    if (this.#move) {
      const { from, to, start, travel } = this.#move;
      const t = Math.min(1, (this.now - start) / travel);
      const e = ease(t);
      // A hand's way is a shallow arc, not a line.
      const lift =
        Math.sin(Math.PI * e) * Math.min(26, Math.hypot(to.x - from.x, to.y - from.y) / 12);
      this.#hand = { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e - lift };
      if (t === 1) this.#move = null;
      if (!this.touch) await this.page.mouse.move(this.#hand.x, this.#hand.y);
    }
    if (this.#hand && this.touch) {
      await this.page.evaluate(
        ([x, y, since]) => window.filmFinger(x, y, since),
        [this.#hand.x, this.#hand.y, this.now - this.#press],
      );
    } else if (this.#hand) {
      await this.page.evaluate(
        ([x, y, press]) => window.filmPointer(x, y, press),
        [this.#hand.x, this.#hand.y, this.now >= this.#press && this.now - this.#press < 130],
      );
    }
  }

  async #animations(now) {
    await Promise.all(
      this.page
        .frames()
        .map((frame) =>
          frame.evaluate((at) => window.filmAnimations?.(at), now).catch(() => undefined),
        ),
    );
  }
}
