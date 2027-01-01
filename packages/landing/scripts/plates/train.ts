/**
 * Trains the plate reader of the use case (src/cases/plates) on the processor and writes what the
 * page shows: the weights of its versions and `report.json`, whose every figure is measured here.
 *
 *   tsx train.ts <out folder> [threads] [steps of v1] [steps of v2]
 *
 * v1 sees pictures by day only. v2 goes on from it with night, rain and dirt as well. Both are
 * tested on the same pictures, which neither has seen: their seeds are never used for training.
 */
import { availableParallelism, cpus } from "node:os";
import { mkdirSync, writeFileSync } from "node:fs";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { lesson, Steps } from "../../src/cases/plates/learn";
import { HEIGHT, KINDS, numbers, sceneOf, shoot } from "../../src/cases/plates/picture";
import type { Kind } from "../../src/cases/plates/picture";
import { greyOf, Reader } from "../../src/cases/plates/read";

const TEST_EACH = 250;
/** Seeds from here on are for tests only. */
const TEST_SEEDS = 2_000_000_000;
const CHECK_SEEDS = 1_900_000_000;
const BATCH = 96;

type Job =
  | { kind: "learn"; scenes: [Kind, number][] }
  | { kind: "test"; scenes: [Kind, number][]; packed?: Uint8Array };
type Answer = { grads?: Float32Array[]; sums: number[]; right: boolean[]; letters: number };

const plain = (reader: Reader) => reader.nets.map((net) => net.params.length);

if (!isMainThread) {
  const reader = new Reader();
  const shared = workerData as Float32Array[];
  const random = numbers(7);
  parentPort!.on("message", (job: Job) => {
    const answer: Answer = { sums: [0, 0, 0], right: [], letters: 0 };
    let by = reader;
    if (job.kind === "test" && job.packed) by = Reader.from(job.packed);
    else reader.nets.forEach((net, i) => net.params.set(shared[i]!));
    if (job.kind === "learn") {
      for (const net of reader.nets) net.grads.fill(0);
      for (const [kind, seed] of job.scenes) {
        lesson(reader, sceneOf(kind, seed), random).forEach((v, i) => (answer.sums[i]! += v));
      }
      answer.grads = reader.nets.map((net) => net.grads);
    } else
      for (const [kind, seed] of job.scenes) {
        const scene = sceneOf(kind, seed);
        const shot = shoot(scene);
        shot.draw(HEIGHT);
        const { text } = by.read(greyOf(shot.rgb));
        answer.right.push(text === scene.text);
        for (let i = 0; i < text.length; i++) if (text[i] === scene.text[i]) answer.letters++;
      }
    parentPort!.postMessage(answer);
  });
} else {
  const [
    out = "out",
    threads = String(Math.min(16, availableParallelism())),
    s1 = "500",
    s2 = "1000",
  ] = process.argv.slice(2);
  mkdirSync(out, { recursive: true });
  const reader = new Reader();
  const first = numbers(42);
  for (const net of reader.nets) net.init(first);
  const shared = plain(reader).map((n) => new Float32Array(new SharedArrayBuffer(n * 4)));
  const share = () => reader.nets.forEach((net, i) => shared[i]!.set(net.params));
  const workers = Array.from(
    { length: Number(threads) },
    () => new Worker(new URL(import.meta.url), { workerData: shared }),
  );
  const ask = (job: Job): Promise<Answer[]> =>
    Promise.all(
      workers.map(
        (worker, n) =>
          new Promise<Answer>((done, failed) => {
            worker.once("error", failed);
            worker.once("message", (answer: Answer) => {
              worker.off("error", failed);
              done(answer);
            });
            worker.postMessage({
              ...job,
              scenes: job.scenes.filter((_, i) => i % workers.length === n),
            });
          }),
      ),
    );
  /** Share of plates read without a mistake, in the order of `KINDS`, and of single letters. */
  const test = async (each: number, seeds: number, packed?: Uint8Array) => {
    share();
    const scenes = KINDS.flatMap((kind, k) =>
      Array.from({ length: each }, (_, i): [Kind, number] => [kind, seeds + k * 10_000 + i]),
    );
    const answers = await ask({ kind: "test", scenes, ...(packed ? { packed } : {}) });
    const right = scenes.map(
      (_, i) => answers[i % workers.length]!.right[(i / workers.length) | 0]!,
    );
    return {
      kinds: KINDS.map(
        (_, k) => right.slice(k * each, (k + 1) * each).filter(Boolean).length / each,
      ),
      all: right.filter(Boolean).length / right.length,
      letters: answers.reduce((sum, a) => sum + a.letters, 0) / (right.length * 7),
      right,
    };
  };

  const began = Date.now();
  const curve: { step: number; version: 1 | 2; wrong: number; plates: number }[] = [];
  const pick = numbers(99);
  let seed = 1;
  let step = 0;
  const learn = async (version: 1 | 2, kinds: Kind[], steps: number, pace: number) => {
    const moves = reader.nets.map((net) => new Steps(net));
    let sums = [0, 0, 0];
    for (let n = 1; n <= steps; n++) {
      share();
      const scenes = Array.from({ length: BATCH }, (): [Kind, number] => [
        kinds[(pick() * kinds.length) | 0]!,
        seed++,
      ]);
      const answers = await ask({ kind: "learn", scenes });
      const now =
        pace * Math.min(1, n / 20) * (0.03 + 0.97 * 0.5 * (1 + Math.cos((Math.PI * n) / steps)));
      moves.forEach((move, i) => {
        const sum = answers[0]!.grads![i]!;
        for (const answer of answers.slice(1))
          for (let k = 0; k < sum.length; k++) sum[k]! += answer.grads![i]![k]!;
        move.take(sum, BATCH, now);
      });
      for (const answer of answers) answer.sums.forEach((v, i) => (sums[i]! += v / BATCH));
      step++;
      if (n % 25 === 0 || n === steps) {
        const { all } = await test(50, CHECK_SEEDS);
        const since = n % 25 || 25;
        const [off, near, wrong] = sums.map((v) => v / since) as [number, number, number];
        curve.push({ step, version, wrong: +wrong.toFixed(4), plates: all });
        console.log(
          `v${version} step ${step} corner off ${off.toFixed(2)}px, closer ${near.toFixed(2)} cells, letters ${wrong.toFixed(3)}, plates ${(all * 100).toFixed(1)}%  ${((Date.now() - began) / 1000).toFixed(0)}s`,
        );
        sums = [0, 0, 0];
      }
    }
  };
  const minutes = () => +((Date.now() - began) / 60_000).toFixed(1);
  const weights = plain(reader).reduce((a, b) => a + b);
  const versions = [];
  for (const [version, kinds, steps, pace] of [
    [1, ["day"], Number(s1), 0.004],
    [2, KINDS, Number(s2), 0.003],
  ] as [1 | 2, Kind[], number, number][]) {
    await learn(version, kinds, steps, pace);
    const packed = reader.pack();
    const whole = await test(TEST_EACH, TEST_SEEDS);
    const small = await test(TEST_EACH, TEST_SEEDS, packed);
    writeFileSync(`${out}/v${version}.bin`, packed);
    versions.push({
      version,
      kinds,
      steps,
      pictures: steps * BATCH,
      minutes: minutes(),
      float: { all: whole.all, letters: whole.letters, kinds: whole.kinds, bytes: weights * 4 },
      int8: { all: small.all, letters: small.letters, kinds: small.kinds, bytes: packed.length },
      missed: small.right.flatMap((right, i) => (right ? [] : [i])),
    });
    console.log(
      `v${version}`,
      JSON.stringify({
        float: whole.all,
        int8: small.all,
        kinds: small.kinds,
        letters: small.letters,
        bytes: packed.length,
      }),
    );
  }
  const report = {
    test: { each: TEST_EACH, seeds: TEST_SEEDS, kinds: KINDS },
    weights,
    batch: BATCH,
    threads: workers.length,
    processor: cpus()[0]!.model,
    minutes: minutes(),
    curve,
    versions,
  };
  writeFileSync(`${out}/report.json`, JSON.stringify(report));
  for (const worker of workers) await worker.terminate();
}
