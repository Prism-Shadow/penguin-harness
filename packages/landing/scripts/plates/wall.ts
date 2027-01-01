/**
 * After train.ts: takes its two versions over into src/cases/plates, with six of its test pictures
 * and `report.ts`. Every figure and every reading in that is what the two versions measured. Needs
 * an ffmpeg with libwebp.
 *
 *   tsx wall.ts <folder of the run>
 */
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { HEIGHT, sceneOf, shoot, WIDTH } from "../../src/cases/plates/picture";
import type { Kind } from "../../src/cases/plates/picture";
import { greyOf, Reader } from "../../src/cases/plates/read";

const dir = process.argv[2]!;
const to = fileURLToPath(new URL("../../src/cases/plates", import.meta.url));
mkdirSync(`${to}/assets`, { recursive: true });
for (const name of ["v1.bin", "v2.bin"]) copyFileSync(`${dir}/${name}`, `${to}/assets/${name}`);
const report = JSON.parse(readFileSync(`${dir}/report.json`, "utf8"));
const kinds = report.test.kinds as Kind[];
const readers = [1, 2].map((v) => Reader.from(new Uint8Array(readFileSync(`${dir}/v${v}.bin`))));
const round = (v: number) => +v.toFixed(4);

interface Shown {
  kind: Kind;
  seed: number;
  text: string;
  reads: { text: string; sure: number[]; corners: number[] }[];
}
const found = kinds.map((kind, k) => {
  const fit: Shown[] = [];
  for (let i = 0; i < report.test.each; i++) {
    const seed = report.test.seeds + k * 10_000 + i;
    const scene = sceneOf(kind, seed);
    const shot = shoot(scene);
    shot.draw(HEIGHT);
    const grey = greyOf(shot.rgb);
    const reads = readers.map((reader) => {
      const { text, sure, corners } = reader.read(grey);
      return { text, sure: sure.map(round), corners: corners.map(round) };
    });
    fit.push({ kind, seed, text: scene.text, reads });
  }
  return fit;
});
const wrong = (shown: Shown, v: number) =>
  [...shown.text].filter((letter, i) => letter !== shown.reads[v]!.text[i]).length;
// By day one that both read; from the hard kinds first those that only v2 reads, and one it misses.
const chosen: Shown[] = [];
const take = (k: number, count: number, fits: (shown: Shown) => boolean) =>
  found[k]!.filter((shown) => !chosen.includes(shown) && fits(shown))
    .slice(0, count)
    .forEach((shown) => chosen.push(shown));
const mended = (shown: Shown) =>
  wrong(shown, 1) === 0 && wrong(shown, 0) > 0 && wrong(shown, 0) < 4;
take(1, 1, mended);
take(2, 1, mended);
take(0, 1, (shown) => wrong(shown, 1) === 0);
take(3, 1, mended);
take(1, 1, mended);
take(3, 1, (shown) => wrong(shown, 1) === 1);
chosen.forEach((shown, n) => {
  const shot = shoot(sceneOf(shown.kind, shown.seed));
  shot.draw(HEIGHT);
  const bytes = Buffer.from(shot.rgb.map((v) => 255 * Math.min(1, v) ** (1 / 1.6)));
  const { status } = spawnSync(
    "ffmpeg",
    [
      ...["-y", "-loglevel", "error", "-f", "ppm_pipe", "-i", "-"],
      ...["-c:v", "libwebp", "-quality", "80", "-compression_level", "6"],
      `${to}/assets/${n + 1}.webp`,
    ],
    {
      input: Buffer.concat([Buffer.from(`P6 ${WIDTH} ${HEIGHT} 255\n`), bytes]),
      stdio: ["pipe", "inherit", "inherit"],
    },
  );
  if (status !== 0) throw new Error("ffmpeg");
  console.log(n + 1, shown.kind, shown.text, shown.reads.map(({ text }) => text).join(" "));
});

const data = {
  tested: report.test.each * kinds.length,
  batch: report.batch,
  threads: report.threads,
  minutes: report.minutes,
  curve: report.curve.map((point: Record<string, number>) => [point.step, point.plates]),
  versions: report.versions.map((v: Record<string, any>) => ({
    version: v.version,
    pictures: v.pictures,
    steps: v.steps,
    bytes: [v.float.bytes, v.int8.bytes],
    all: [v.float.all, v.int8.all],
    kinds: v.int8.kinds,
  })),
  wall: chosen,
};
writeFileSync(
  `${to}/report.ts`,
  `/** What the training run measured (scripts/plates/train.ts and wall.ts of the site): not to be edited. */
export const REPORT: {
  /** Pictures in the test, none of them seen in training. */
  tested: number;
  batch: number;
  threads: number;
  minutes: number;
  /** After how many steps, and the share of check plates read without a mistake. */
  curve: [number, number][];
  versions: {
    version: number;
    pictures: number;
    steps: number;
    /** With whole numbers in 32 and in 8 bits. */
    bytes: [number, number];
    all: [number, number];
    /** By day, by night, in rain, dirty. */
    kinds: number[];
  }[];
  wall: {
    kind: "day" | "night" | "rain" | "dirt";
    seed: number;
    text: string;
    reads: { text: string; sure: number[]; corners: number[] }[];
  }[];
} = ${JSON.stringify(data)};
`,
);
