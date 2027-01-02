/**
 * The racing game on a canvas: the loop, its pace and what it tells the page. It races from the
 * moment it is played, by itself for as long as `hands` is null.
 */
import { newRace, rank, step } from "./drive";
import type { Features, Hands, Race } from "./drive";
import { Pace, QUALITIES, sizeOf } from "./pace";
import { Renderer } from "./renderer";

export interface Dials {
  /** mph. */
  speed: number;
  rank: 1 | 2;
  /** The turbo's charge, 0 to 1, and whether it burns. */
  charge: number;
  burning: boolean;
}

interface Page {
  /** The first picture is on the canvas. */
  onReady(): void;
  onDials(dials: Dials): void;
  /** The machine cannot draw this fast enough, or lost its canvas: the game is over for good. */
  onGiveUp(): void;
}

/** The race a page left under `key`, so that a page that is loaded anew goes on with it. */
function kept(key: string): Race {
  const race = newRace();
  try {
    return { ...race, ...(JSON.parse(sessionStorage.getItem(key) ?? "{}") as Partial<Race>) };
  } catch {
    return race;
  }
}

/** Frames after a start that say more about the start than about the machine. */
const WARM_UP = 12;
const DIALS_MS = 90;

export class Game {
  hands: Hands | null = null;
  features: Features = { rain: false, rival: false, turbo: false };
  private race: Race;
  private renderer: Renderer;
  private pace = new Pace();
  private request = 0;
  private last = 0;
  private told = 0;
  private frames = 0;
  private shown = false;
  private size: ResizeObserver;

  constructor(
    private canvas: HTMLCanvasElement,
    private page: Page,
    /** Where the race is kept while the page is loaded anew; not kept without it. */
    private keep?: string,
  ) {
    this.race = keep ? kept(keep) : newRace();
    if (keep) window.addEventListener("pagehide", this.leave);
    this.renderer = new Renderer(canvas);
    this.size = new ResizeObserver(() => this.fit());
    this.size.observe(canvas);
    canvas.addEventListener("webglcontextlost", this.lost);
  }

  /** Where the car is across the road, m from its middle. */
  get lane() {
    return this.race.car.x;
  }

  /** Whether this machine draws it at its best without falling behind. */
  get fluent() {
    return this.shown && this.pace.level === 0;
  }

  play() {
    if (this.request) return;
    this.last = 0;
    this.frames = 0;
    this.pace.rest();
    this.request = requestAnimationFrame(this.frame);
  }

  pause() {
    cancelAnimationFrame(this.request);
    this.request = 0;
  }

  dispose() {
    this.pause();
    window.removeEventListener("pagehide", this.leave);
    this.size.disconnect();
    this.canvas.removeEventListener("webglcontextlost", this.lost);
    this.renderer.dispose();
  }

  /** The quality is another one from the next frame on. */
  private changed = false;

  private leave = () => {
    try {
      sessionStorage.setItem(this.keep!, JSON.stringify(this.race));
    } catch {
      // No room or no permission: the next page starts a new race.
    }
  };

  private lost = () => {
    this.pause();
    this.page.onGiveUp();
  };

  private fit() {
    const { clientWidth, clientHeight } = this.canvas;
    if (!clientWidth || !clientHeight) return;
    this.changed = false;
    const quality = QUALITIES[this.pace.level]!;
    const [width, height] = sizeOf(quality, clientWidth, clientHeight, window.devicePixelRatio);
    this.renderer.resize(width, height, quality);
    // A canvas forgets its picture with its size.
    if (this.shown) this.renderer.draw(this.race);
  }

  private frame = (now: number) => {
    this.request = requestAnimationFrame(this.frame);
    if (!this.renderer.ready()) return;
    // Before this frame is drawn, not after it: WebKit shows a canvas resized after its drawing black.
    if (this.changed) this.fit();
    const passed = this.last ? now - this.last : 16;
    this.last = now;
    this.frames += 1;
    // Never more than a twentieth of a second at once, in steps the arithmetic can bear.
    const time = Math.min(0.05, passed / 1000);
    const parts = Math.ceil(time * 60 - 0.1);
    for (let i = 0; i < parts; i += 1) step(this.race, time / parts, this.features, this.hands);
    this.renderer.draw(this.race);
    if (!this.shown) {
      this.shown = true;
      this.page.onReady();
    }
    if (now - this.told > DIALS_MS) {
      this.told = now;
      const { car, charge, boost } = this.race;
      this.page.onDials({
        speed: Math.round(car.v * 2.237),
        rank: rank(this.race),
        charge,
        burning: boost > 0.3,
      });
    }
    if (this.frames < WARM_UP) return;
    const verdict = this.pace.frame(passed);
    if (verdict === "change") this.changed = true;
    if (verdict === "stop") this.lost();
  };
}
