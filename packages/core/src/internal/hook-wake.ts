/**
 * When a stop hook wants to be asked again although nothing happens: a flow that waits for
 * background work cannot tell from inside whether that work still moves, and with nobody to ask it
 * would wait for ever. The Session keeps one of these. It holds the time each hook asked for, one
 * timer, and a file in the Session's scratchpad, so that a restarted server knows of it as soon as
 * it opens the Session again.
 *
 * A hook cannot keep a Session awake for ever: the wait has a lower and an upper bound, and after
 * {@link MAX_WAKES_IN_A_ROW} asks with nothing else in between there are no more until a message or
 * a background report comes.
 */
import fs from "node:fs";
import path from "node:path";

/** The bounds of the wait a hook may ask for, in seconds. */
export const MIN_WAKE_S = 10;
export const MAX_WAKE_S = 3600;
/** How often in a row hooks are asked again before something else has to happen. */
export const MAX_WAKES_IN_A_ROW = 20;

const FILE = "hook-wake.json";

/** A hook that asked to be asked again after so many seconds. */
export interface WakeRequest {
  hook: string;
  afterS: number;
}

/** Whether a Session whose scratchpad is `dir` was left with a hook to ask again. */
export const hasHookWake = (dir: string): boolean => fs.existsSync(path.join(dir, FILE));

export class HookWake {
  /** By hook, when it is due. */
  private readonly at = new Map<string, number>();
  private inARow = 0;
  private timer: NodeJS.Timeout | null = null;
  private fired = false;
  /** Whether the file is there. */
  private saved = false;

  /** `onDue` is called once when a hook's time has come; the Session then takes it with `take`. */
  constructor(
    private readonly dir: string,
    private readonly onDue: () => void,
  ) {
    try {
      const { hooks, in_a_row } = JSON.parse(fs.readFileSync(this.file, "utf8"));
      for (const [hook, at] of Object.entries(hooks)) this.at.set(hook, Date.parse(String(at)));
      this.inARow = Number(in_a_row) || 0;
      this.saved = true;
    } catch {
      // None was left, or it cannot be read: the hooks are asked after the next Task anyway.
    }
    this.start();
  }

  private get file(): string {
    return path.join(this.dir, FILE);
  }

  /** Whether a hook waits to be asked again. */
  get pending(): boolean {
    return this.at.size > 0;
  }
  /** Whether its time has come and nobody has taken it. */
  get due(): boolean {
    return this.fired;
  }

  /** The hooks to ask now. */
  take(): string[] {
    this.stop();
    const now = Date.now();
    const names = [...this.at].filter(([, at]) => at <= now).map(([hook]) => hook);
    this.inARow += 1;
    return names;
  }

  /** A Task begins, and all hooks are asked at its end. One that no wake opened counts as something that happened. */
  pause(woken: boolean): void {
    this.stop();
    if (!woken) this.inARow = 0;
  }

  /** What stood when the Task began stands again: it ended without its hooks being asked. */
  resume(): void {
    this.start();
  }

  /** Takes over what hooks answered: all of them, or only those just asked, whose earlier wish is over. */
  set(requests: readonly WakeRequest[], asked: Iterable<string> = [...this.at.keys()]): void {
    for (const hook of asked) this.at.delete(hook);
    if (this.inARow < MAX_WAKES_IN_A_ROW) {
      for (const { hook, afterS } of requests) {
        const wait = Math.min(Math.max(afterS, MIN_WAKE_S), MAX_WAKE_S);
        this.at.set(hook, Date.now() + wait * 1000);
      }
    }
    this.save();
    this.start();
  }

  /** The runtime goes; what stands stays in the file for the next one. */
  dispose(): void {
    this.stop();
  }

  private stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.fired = false;
  }

  private start(): void {
    this.stop();
    if (this.at.size === 0) return;
    const wait = Math.max(Math.min(...this.at.values()) - Date.now(), 0);
    this.timer = setTimeout(() => {
      this.fired = true;
      this.onDue();
    }, wait);
  }

  /** Best effort, like every Session write: without the file only a restart forgets the wish. */
  private save(): void {
    try {
      if (this.at.size === 0) {
        if (this.saved) fs.rmSync(this.file, { force: true });
        this.saved = false;
        return;
      }
      fs.mkdirSync(this.dir, { recursive: true });
      const hooks = Object.fromEntries(
        [...this.at].map(([hook, at]) => [hook, new Date(at).toISOString()]),
      );
      const tmp = `${this.file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ hooks, in_a_row: this.inARow }));
      fs.renameSync(tmp, this.file);
      this.saved = true;
    } catch {
      // See above.
    }
  }
}
