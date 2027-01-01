/**
 * What the field does, frame by frame: where the ring stands between the first screen's window
 * and the RSI Loop, and which lights run on it. The app's films tell it what the agent does; the
 * scroll tells it where the reader is. Runs only while the stage is on screen.
 */
import { createField } from "./field";
import type { Field } from "./field";
import { between, poseOf } from "./pose";
import type { Stance } from "./pose";

/** What an agent does that is seen in the field. */
export type Signal =
  /** Something is written: the ring is awake. */
  | "write"
  /** A tool is at work: a light sets off round the ring. */
  | "work"
  /** An evaluation was not passed: the ring loses its light and its order. */
  | "fail"
  /** It was passed: the loop closes and a wave goes out. */
  | "pass";

/** What a section of the stage gives the director. */
export interface Station {
  /** The window the ring goes round. */
  window: HTMLElement;
  stance(box: DOMRect, view: { width: number; height: number }): Stance;
}

/** The run of the RSI Loop: where it is on the ring, and what state its work is in. */
export interface LoopRun {
  angle: number;
  light: number;
  disorder: number;
}

/**
 * What a slow device gives up, in this order: sharpness, points, every second frame and with it
 * the blur of the glass (`data-thrift`).
 */
const LEVELS: readonly { dpr: number; share: number; half: boolean }[] = [
  { dpr: 2, share: 1, half: false },
  { dpr: 1.5, share: 0.7, half: false },
  { dpr: 1, share: 0.45, half: false },
  { dpr: 1, share: 0.25, half: true },
];

const TAU = Math.PI * 2;
const smooth = (t: number) => t * t * (3 - 2 * t);
const clamp = (t: number) => Math.min(1, Math.max(0, t));
/** A step towards a value that takes `half` seconds for half of the way, at any frame rate. */
const ease = (from: number, to: number, seconds: number, half: number) =>
  to + (from - to) * 2 ** (-seconds / half);

interface Light {
  born: number;
  from: number;
  /** Radians a second. */
  speed: number;
  light: number;
  tail: number;
  life: number;
}

export class Director {
  readonly stations = new Map<"hero" | "loop", Station>();
  /** Set by the loop section on every scroll. */
  run: LoopRun | null = null;

  #field: Field | null;
  #paper = false;
  #host: HTMLElement;
  #still: boolean;
  #small: boolean;
  #width = 1;
  #height = 1;
  #level = 0;
  #skipped = false;
  #away = false;
  #frame = 0;
  #last = 0;
  #time = 12;
  #lights: Light[] = [];
  #energy = 0.25;
  #excited = 0;
  #disorder = 0;
  #broken = 0;
  #wave = 1;
  #angle: number | null = null;
  /** How long it has run, and how much of the last second came late. */
  #ran = 0;
  #slow = 0;

  constructor(host: HTMLElement, canvas: HTMLCanvasElement, still: boolean) {
    this.#host = host;
    this.#still = still;
    this.#small = window.innerWidth < 768;
    this.#field = createField(canvas, this.#small);
    this.resize();
  }

  /** Ink on paper instead of light in the dark. */
  setPaper(paper: boolean) {
    this.#paper = paper;
    this.#away = false;
    this.redraw();
  }

  resize() {
    this.#width = this.#host.clientWidth;
    this.#height = this.#host.clientHeight;
    this.#resize();
  }

  /** A still page draws when something about it changes, and not otherwise. */
  redraw() {
    if (this.#still || this.#frame === 0) this.#draw(0);
  }

  start() {
    if (this.#frame !== 0 || this.#still || !this.#field) return;
    this.#last = performance.now();
    const next = (now: number) => {
      this.#frame = requestAnimationFrame(next);
      const seconds = Math.min(0.05, (now - this.#last) / 1000);
      this.#pace(now - this.#last);
      this.#last = now;
      this.#skipped = LEVELS[this.#level]!.half && !this.#skipped;
      this.#draw(seconds, this.#skipped);
    };
    this.#frame = requestAnimationFrame(next);
  }

  stop() {
    cancelAnimationFrame(this.#frame);
    this.#frame = 0;
  }

  dispose() {
    this.stop();
    this.#field?.dispose();
    this.#field = null;
  }

  signal(kind: Signal) {
    if (this.#still) return;
    if (kind === "write") this.#excited = Math.max(this.#excited, 0.55);
    if (kind === "work") {
      this.#excited = 1;
      this.#lights.push({
        born: this.#time,
        from: 2.75,
        speed: 1.55,
        light: 1,
        tail: 0.5,
        life: 4.4,
      });
    }
    if (kind === "fail") this.#broken = 1;
    if (kind === "pass") {
      this.#excited = 1;
      this.#broken = 0;
      this.#wave = 0;
    }
  }

  /** Where frames come late the field gives way, step by step, before the film has to. */
  #pace(ms: number) {
    this.#ran += ms;
    // Everything is late while the page is still loading; that says nothing about the device.
    if (this.#ran < 2500 || this.#level === LEVELS.length - 1) return;
    this.#slow = ease(this.#slow, ms > 22 && ms < 250 ? 1 : 0, ms / 1000, 0.8);
    if (this.#slow < 0.45) return;
    this.#slow = 0;
    this.#level += 1;
    if (this.#level === LEVELS.length - 1)
      this.#host.closest(".stage")?.toggleAttribute("data-thrift", true);
    this.#resize();
  }

  #resize() {
    const ratio = Math.min(window.devicePixelRatio || 1, LEVELS[this.#level]!.dpr);
    this.#field?.resize(this.#width, this.#height, ratio);
    // Its new size has emptied the canvas, and the next frame may be one that is left out.
    this.#away = false;
    this.#draw(0);
  }

  #draw(seconds: number, skip = false) {
    const field = this.#field;
    const hero = this.stations.get("hero");
    if (!field || !hero) return;
    this.#time += seconds;
    const host = this.#host.getBoundingClientRect();
    const view = { width: this.#width, height: this.#height };
    const box = (station: Station) => {
      const { x, y, width, height } = station.window.getBoundingClientRect();
      return station.stance(new DOMRect(x - host.x, y - host.y, width, height), view);
    };
    const loop = this.stations.get("loop");
    const heroStance = box(hero);
    let stance = heroStance;
    let t = 0;
    if (loop) {
      const loopStance = box(loop);
      // The loop's ring opens as its window comes up, and rests from
      // the moment that window's middle is at three fifths of the screen.
      t = smooth(clamp((view.height * 1.25 - loopStance.y) / (view.height * 0.62)));
      stance = between(heroStance, loopStance, t);
    }
    const pose = poseOf(stance);

    this.#excited = ease(this.#excited, 0, seconds, 1.1);
    this.#broken = ease(this.#broken, 0, seconds, 1.3);
    if (this.#wave < 1) this.#wave = Math.min(1, this.#wave + seconds / 2.2);
    const run = this.run;
    const disorder = Math.max(this.#broken * (1 - t), (run?.disorder ?? 0) * t);
    this.#disorder = ease(this.#disorder, disorder, seconds, 0.22);
    this.#energy = ease(this.#energy, Math.max(0.25, this.#excited, t * 0.45), seconds, 0.25);

    this.#lights = this.#lights.filter((light) => this.#time - light.born < light.life);
    // On a phone only a short arc is in view, where a full light would be a white spot.
    const strength = view.width < 768 ? 0.5 : 1;
    const runs = this.#lights.map(({ born, from, speed, light, tail, life }) => {
      const age = (this.#time - born) / life;
      const lit = smooth(clamp(age * 8)) * smooth(clamp((1 - age) * 3));
      return {
        angle: from + (this.#time - born) * speed,
        light: light * strength * lit * (1 - t),
        tail,
      };
    });
    if (this.#still) runs.push({ angle: 0.62, light: 1 - t, tail: 0.6 });
    else if (runs.length === 0 || t > 0) {
      // Between two steps of the agent one quiet light keeps the time.
      runs.push({ angle: this.#time * 0.42, light: 0.42 * (1 - t), tail: 0.7 });
    }
    if (run && t > 0) {
      this.#angle = this.#still
        ? run.angle
        : ease(this.#angle ?? run.angle, run.angle, seconds, 0.09);
      runs.unshift({ angle: this.#angle, light: run.light * t, tail: 0.62 });
    } else this.#angle = null;

    // Scrolled away with its window, the ring is drawn once more, as nothing, and then not at all.
    const reach = pose.radius * 1.8;
    const away = pose.y + reach < 0 || pose.y - reach > view.height;
    if (skip || (away && this.#away)) return;
    this.#away = away;
    field.draw({
      paper: this.#paper,
      share: LEVELS[this.#level]!.share,
      time: this.#time,
      pose,
      energy: this.#energy,
      disorder: this.#disorder,
      wave: this.#wave,
      runs: runs.map((light) => ({ ...light, angle: ((light.angle % TAU) + TAU) % TAU })),
      quiet: [...this.#host.closest(".stage")!.querySelectorAll("[data-quiet]")]
        .map((words) => {
          const { x, y, width, height } = words.getBoundingClientRect();
          return { x: x - host.x, y: y - host.y, w: width, h: height };
        })
        // Those near the screen: the field knows no more than four at a time.
        .filter(({ y, h }) => y + h > -100 && y < view.height + 100),
    });
  }
}
