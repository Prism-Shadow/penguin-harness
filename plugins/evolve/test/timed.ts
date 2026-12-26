/**
 * A conversation in which every subagent takes its time, on the clock of the play: whoever is through
 * first comes home first. The speeds are drawn from a seed or taken from a run that was recorded, and
 * so is what goes wrong: a start the harness refuses, a subagent that hangs, a model that cannot be
 * reached, a server that is shut down. After every step the crew is held against what must hold at any time.
 */
import fs from "node:fs";
import path from "node:path";
import { expect } from "vitest";
import { Chat, type Script } from "./stage";

/** Seconds each kind of step took in recorded runs. */
const USUAL: Record<string, number> = {
  base: 450,
  more: 550,
  trials: 100,
  key: 7,
  case: 50,
  solve: 30,
  review: 95,
  inputs: 75,
  decide: 110,
  round: 300,
  confirm: 120,
  lesson: 100,
  without: 200,
  with: 200,
};
const NO_ROOM =
  "[run_subagent error: too many background subagents; poll or finish existing ones first]";

export interface Order {
  seed: number;
  /** Seconds by step, for those that are known. */
  times?: Record<string, number>;
  /** How often a start is refused, a subagent hangs and a request does not reach the model, 0 to 1. */
  refused?: number;
  hangs?: number;
  /** A step at which everybody hangs. */
  hangsAt?: string;
  unreached?: number;
  /** How often the server is shut down when somebody would have come home. */
  shutDowns?: number;
}

interface Job {
  id: string;
  step: string;
  state: string;
  refusals?: unknown;
  offline?: string;
}

const drawnFrom = (seed: number) => () => {
  seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
  return seed / 0x7fffffff;
};

export class Timed extends Chat {
  private order: Order = { seed: 1 };
  private draw = () => 0.5;
  private readonly began = Date.now();
  /** When each subagent at work comes home, in seconds of the play; never, when it hangs. */
  private readonly due = new Map<string, number>();
  private clock = 0;
  room = 8;

  in(order: Order) {
    this.order = order;
    this.draw = drawnFrom(order.seed);
    for (let i = 0; i < 5; i += 1) this.draw();
    return this;
  }
  private happens = (chance = 0) => this.draw() < chance;

  private stepIn(dir: string): string {
    const id = path.basename(dir).replace(/^task-/, "");
    return this.current().jobs.find((j: { id: string }) => j.id === id).step;
  }
  private secondsFor(step: string) {
    const known = this.order.times?.[step];
    if (known !== undefined) return known;
    const [name] = step.replace(/^case-\d+-(?=.)|again-|guard-/g, "").split("-");
    // From three times as fast to three times as slow.
    return (USUAL[name!] ?? 50) * 3 ** (2 * this.draw() - 1);
  }

  protected override startSubagent(prompt: string) {
    if (this.happens(this.order.refused)) this.refusal = NO_ROOM;
    const before = new Set(this.working.keys());
    super.startSubagent(prompt);
    this.refusal = "";
    const id = [...this.working.keys()].find((x) => !before.has(x));
    if (!id) return;
    const { dir, workspace } = this.working.get(id)!;
    // Nobody can come across a result of the run where he works.
    expect(workspace).not.toBe(this.stage.workspace);
    expect(fs.readdirSync(workspace)).toEqual(fs.existsSync(this.users) ? ["users.txt"] : []);
    const step = this.stepIn(dir);
    const hangs = this.happens(this.order.hangs) || step === this.order.hangsAt;
    this.due.set(id, hangs ? Infinity : this.clock + this.secondsFor(step));
  }
  /** Something of the user's own in his Workspace. */
  readonly users = path.join(this.stage.workspace, "users.txt");

  /** Whether the last turn went with the server; what is due then waits for the next look. */
  private wentDown = false;
  override serverIn = () => {
    this.wentDown = this.happens(this.order.shutDowns);
    return this.wentDown ? { crash: this.happens(0.5), said: "" } : null;
  };

  protected override ask(answer: Parameters<Chat["ask"]>[0]) {
    this.offline = this.happens(this.order.unreached);
    return super.ask(answer);
  }

  /** Time goes by; whoever is at work shows it in his Trace. */
  private until_(clock: number) {
    this.clock = Math.max(clock, this.clock);
    this.stage.ahead += Math.max(this.began + 1000 * this.clock - this.stage.now(), 0);
    const now = new Date(this.stage.now());
    for (const [id, { session }] of this.working)
      if (this.due.get(id) !== Infinity) fs.utimesSync(this.childFile(session), now, now);
  }

  override play(script: Script) {
    for (let events = 0; events < 600; events += 1) {
      const [id, at] = [...this.working.keys()]
        .map((x) => [x, this.due.get(x)!] as const)
        .reduce((a, b) => (b[1] < a[1] ? b : a), ["", Infinity] as const);
      const wake = this.wakeAt === null ? Infinity : (this.wakeAt - this.began) / 1000;
      if (Math.min(at, wake) === Infinity) return;
      this.until_(Math.min(at, wake));
      this.wentDown = false;
      if (wake <= at) {
        if (!this.wake()) return;
      } else {
        if (this.happens(this.order.shutDowns)) this.shutDown();
        else if (this.happens(this.order.unreached)) this.cutOff(id);
        else this.act(id, script);
        this.hear();
      }
      this.holds_();
    }
    throw new Error("the run never ends");
  }

  /** What must hold whenever the main Agent's turn is over. */
  private holds_() {
    const run = this.current();
    if (run.status !== "running") return;
    expect(this.working.size).toBeLessThanOrEqual(8);
    const there = run.crew.filter((w: { over?: boolean }) => !w.over);
    const jobs = there.map((w: { job: string }) => w.job);
    // One subagent for each job, and none without.
    expect(new Set(jobs).size).toBe(jobs.length);
    expect(jobs.every(Boolean)).toBe(true);
    // Nothing that could begin lies there while there is a place, unless its start was refused or
    // whoever had it before did not reach the model.
    const cut = run.jobs.flatMap((j: Job) => (j.offline ? [j.step] : []));
    const left = run.jobs.filter(
      (j: Job) =>
        j.state === "issued" && !j.refusals && !cut.includes(j.step) && !jobs.includes(j.id),
    );
    if (there.length < 6 && !run.unreached && !this.wentDown) expect(left).toEqual([]);
  }
}
