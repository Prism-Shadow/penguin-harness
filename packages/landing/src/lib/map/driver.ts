/**
 * Moves the map. It owns the camera and the pointer, wheel and touch gestures on the stage, and
 * writes the camera to the layer's style itself: a frame of panning changes one transform, a
 * frame of zooming one variable (`--z`, from which every place's box is computed), and React
 * renders only when what is on screen changes.
 */
import { clamp, flight, hold, zoomAt } from "./geometry";
import type { Camera, Rect, Size } from "./geometry";

export interface DriverOptions {
  world: Size;
  /** The part of the stage no panel covers. */
  area: Rect;
  minScale: number;
  maxScale: number;
  reducedMotion: boolean;
  /** After every change of the camera. `byHand`: the reader's own gesture, not a flight. */
  onMove: (camera: Camera, byHand: boolean) => void;
  /** Once a gesture has come to rest. */
  onRest: () => void;
}

/** A press that travels further than this is a drag, not a click. */
const DRAG_PX = 4;
const REST_MS = 260;

export class MapDriver {
  camera: Camera = { x: 0, y: 0, z: 1 };
  /** Where the camera is going: the end of the flight, or where it is. */
  destination: Camera = this.camera;
  private options!: DriverOptions;
  private frameId = 0;
  private tick: ((now: number) => boolean) | null = null;
  private restTimer: ReturnType<typeof setTimeout> | undefined;
  private pointers = new Map<number, { x: number; y: number }>();
  private dragged = false;
  private pressed: { x: number; y: number } | null = null;
  private trail: { x: number; y: number; t: number }[] = [];
  private zoomGoal: { z: number; point: { x: number; y: number } } | null = null;
  private scaleWritten = Number.NaN;

  constructor(
    private stage: HTMLElement,
    private layer: HTMLElement,
  ) {
    stage.addEventListener("wheel", this.onWheel, { passive: false });
    stage.addEventListener("pointerdown", this.onPointerDown);
    stage.addEventListener("pointermove", this.onPointerMove);
    stage.addEventListener("pointerup", this.onPointerUp);
    stage.addEventListener("pointercancel", this.onPointerUp);
    stage.addEventListener("click", this.onClickCapture, true);
    stage.addEventListener("dragstart", preventDefault);
  }

  dispose(): void {
    this.stop();
    clearTimeout(this.restTimer);
    this.stage.removeEventListener("wheel", this.onWheel);
    this.stage.removeEventListener("pointerdown", this.onPointerDown);
    this.stage.removeEventListener("pointermove", this.onPointerMove);
    this.stage.removeEventListener("pointerup", this.onPointerUp);
    this.stage.removeEventListener("pointercancel", this.onPointerUp);
    this.stage.removeEventListener("click", this.onClickCapture, true);
    this.stage.removeEventListener("dragstart", preventDefault);
  }

  configure(options: DriverOptions): void {
    this.options = options;
  }

  jump(camera: Camera): void {
    this.stop();
    this.write(camera, false);
  }

  fly(to: Camera): void {
    this.stop();
    if (this.options.reducedMotion) return this.write(to, false);
    const from = this.camera;
    const path = flight(from, to, this.options.area);
    if (path.length < 0.002) return this.write(to, false);
    this.destination = to;
    const duration = clamp(path.length * 420, 260, 1100);
    let start = 0;
    this.run((now) => {
      start ||= now;
      const t = Math.min(1, (now - start) / duration);
      this.write(path.at(ease(t)), false);
      this.destination = to;
      return t < 1;
    });
  }

  /** Zooms by `factor` around the middle of the free area: the buttons and the +/- keys. */
  zoomBy(factor: number): void {
    const { area } = this.options;
    this.zoomTowards(factor, { x: area.x + area.w / 2, y: area.y + area.h / 2 });
  }

  /** Moves the view by a distance on screen: Shift with the arrow keys. */
  panBy(dx: number, dy: number): void {
    const { x, y, z } = this.camera;
    this.fly(this.held({ x: x + dx, y: y + dy, z }));
  }

  stop(): void {
    cancelAnimationFrame(this.frameId);
    this.frameId = 0;
    this.tick = null;
    this.zoomGoal = null;
  }

  private held(camera: Camera): Camera {
    return hold(camera, this.options.world, this.options.area);
  }

  private write(camera: Camera, byHand: boolean): void {
    this.camera = this.destination = camera;
    if (camera.z !== this.scaleWritten) {
      this.scaleWritten = camera.z;
      this.layer.style.setProperty("--z", String(camera.z));
    }
    // Whole pixels: text on the moving layer stays sharp.
    this.layer.style.transform = `translate3d(${Math.round(camera.x)}px, ${Math.round(camera.y)}px, 0)`;
    this.options.onMove(camera, byHand);
    if (byHand) {
      clearTimeout(this.restTimer);
      this.restTimer = setTimeout(() => this.options.onRest(), REST_MS);
    }
  }

  private run(tick: (now: number) => boolean): void {
    this.tick = tick;
    const frame = (now: number) => {
      if (this.tick === null) return;
      if (this.tick(now)) this.frameId = requestAnimationFrame(frame);
      else this.stop();
    };
    this.frameId = requestAnimationFrame(frame);
  }

  private point(event: { clientX: number; clientY: number }): { x: number; y: number } {
    const box = this.stage.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }

  private zoomTowards(factor: number, point: { x: number; y: number }): void {
    const { minScale, maxScale, reducedMotion } = this.options;
    const z = clamp((this.zoomGoal?.z ?? this.camera.z) * factor, minScale, maxScale);
    if (reducedMotion) {
      this.write(this.held(zoomAt(this.camera, point, z)), true);
      return;
    }
    const running = this.zoomGoal !== null;
    if (!running) this.stop();
    this.zoomGoal = { z, point };
    if (running) return;
    let last = 0;
    this.run((now) => {
      const goal = this.zoomGoal!;
      const dt = last === 0 ? 16 : Math.min(now - last, 50);
      last = now;
      // Closes the same share of what is left in the same time, whatever the frame rate.
      const left = Math.log(goal.z / this.camera.z);
      const done = Math.abs(left) < 0.002;
      const next = done ? goal.z : this.camera.z * Math.exp(left * (1 - Math.exp(-dt / 55)));
      this.write(this.held(zoomAt(this.camera, goal.point, next)), true);
      return !done;
    });
  }

  private onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    const unit = event.deltaMode === 1 ? 32 : event.deltaMode === 2 ? 400 : 1;
    // A trackpad pinch arrives as a wheel with Ctrl held, in much smaller steps.
    const rate = event.ctrlKey ? 0.009 : 0.0019;
    const delta = clamp(event.deltaY * unit, -240, 240);
    if (delta !== 0) this.zoomTowards(Math.exp(-delta * rate), this.point(event));
  };

  private onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0) return;
    this.stop();
    const at = this.point(event);
    this.pointers.set(event.pointerId, at);
    if (this.pointers.size === 1) {
      this.pressed = at;
      this.dragged = false;
      this.trail = [{ ...at, t: event.timeStamp }];
    } else {
      this.dragged = true;
      for (const id of this.pointers.keys()) this.capture(id);
    }
  };

  private onPointerMove = (event: PointerEvent): void => {
    const before = this.pointers.get(event.pointerId);
    if (!before) return;
    const at = this.point(event);
    if (!this.dragged) {
      if (Math.hypot(at.x - this.pressed!.x, at.y - this.pressed!.y) < DRAG_PX) return;
      this.dragged = true;
      this.capture(event.pointerId);
      this.stage.dataset.dragging = "";
    }
    const { x, y, z } = this.camera;
    if (this.pointers.size === 1) {
      this.write(this.held({ x: x + at.x - before.x, y: y + at.y - before.y, z }), true);
      this.trail = [...this.trail, { ...at, t: event.timeStamp }].slice(-6);
    } else {
      const other = [...this.pointers].find(([id]) => id !== event.pointerId)![1];
      const spread = (p: { x: number; y: number }) => Math.hypot(p.x - other.x, p.y - other.y);
      const middle = { x: (at.x + other.x) / 2, y: (at.y + other.y) / 2 };
      const { minScale, maxScale } = this.options;
      const scale = clamp((z * spread(at)) / Math.max(1, spread(before)), minScale, maxScale);
      const moved = { x: x + (at.x - before.x) / 2, y: y + (at.y - before.y) / 2, z };
      this.write(this.held(zoomAt(moved, middle, scale)), true);
    }
    this.pointers.set(event.pointerId, at);
  };

  private onPointerUp = (event: PointerEvent): void => {
    if (!this.pointers.delete(event.pointerId)) return;
    if (this.pointers.size > 0) {
      this.trail = [];
      return;
    }
    delete this.stage.dataset.dragging;
    if (this.dragged && event.type === "pointerup") this.glide(event.timeStamp);
  };

  /** A flick keeps going a little, and slows down. */
  private glide(now: number): void {
    const first = this.trail[0];
    const last = this.trail[this.trail.length - 1];
    if (!first || !last || this.options.reducedMotion || now - last.t > 60) return;
    const time = Math.max(1, last.t - first.t);
    let vx = (last.x - first.x) / time;
    let vy = (last.y - first.y) / time;
    if (Math.hypot(vx, vy) < 0.25) return;
    let before = 0;
    this.run((at) => {
      const dt = before === 0 ? 16 : Math.min(at - before, 50);
      before = at;
      const { x, y, z } = this.camera;
      this.write(this.held({ x: x + vx * dt, y: y + vy * dt, z }), true);
      const slow = Math.exp(-dt / 160);
      vx *= slow;
      vy *= slow;
      return Math.hypot(vx, vy) > 0.02;
    });
  }

  private capture(id: number): void {
    try {
      this.stage.setPointerCapture(id);
    } catch {
      // The pointer left between the event and here: there is nothing to capture.
    }
  }

  /** The click a drag ends with is not a choice. */
  private onClickCapture = (event: MouseEvent): void => {
    if (!this.dragged) return;
    this.dragged = false;
    event.preventDefault();
    event.stopPropagation();
  };
}

function preventDefault(event: Event): void {
  event.preventDefault();
}

function ease(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}
