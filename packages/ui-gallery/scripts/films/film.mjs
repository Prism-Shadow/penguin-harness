/**
 * Films of the real app for the public site: the gallery's build of the Web App plays a scene
 * from scenes/ against its demo API, and every frame is photographed (stage.mjs).
 *
 *   node scripts/films/film.mjs <scene> --out <dir> [--base http://127.0.0.1:7372]
 *     [--mode light,dark] [--layout desktop,phone]
 *     [--still 0,end]   photographs of these moments (ms) instead of the film
 *     [--size 1440x900] [--scale 2]   another window than the layout's
 *     [--no-hand]   leaves the pointer out of the picture
 *     [--css file]  a stylesheet on top of the app's, for a film that is laid over the page
 *
 * Needs the gallery's dev server and, for a film, ffmpeg with x264, SVT-AV1 and libwebp. Writes
 * `<scene>-<layout>-en-<mode>` as `.av1.mp4` and `.h264.mp4`, its first frame as `.webp` and
 * its last as `-end.webp`.
 */
import { spawn } from "node:child_process";
import { mkdir, readdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "@playwright/test";
import { FPS, Stage } from "./stage.mjs";

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: "string" },
    base: { type: "string", default: "http://127.0.0.1:7372" },
    mode: { type: "string", default: "light,dark" },
    layout: { type: "string", default: "desktop" },
    still: { type: "string" },
    scale: { type: "string", default: "2" },
    size: { type: "string" },
    "no-hand": { type: "boolean", default: false },
    css: { type: "string" },
  },
});
const [name] = positionals;
if (!name || !values.out) throw new Error("Usage: film.mjs <scene> --out <dir>");
const { default: scene } = await import(`./scenes/${name}.mjs`);

/** The app at the size the page shows it, and on a phone without its top bar. */
const LAYOUTS = {
  desktop: { width: 1200, height: 750 },
  phone: { width: 390, height: 897, clip: { x: 0, y: 53, width: 390, height: 844 } },
};

if (values.size) {
  const [width, height] = values.size.split("x").map(Number);
  for (const layout of Object.values(LAYOUTS))
    Object.assign(layout, { width, height, clip: undefined });
}

const run = (command, args) =>
  new Promise((done, fail) => {
    const child = spawn(command, args, { stdio: ["ignore", "ignore", "inherit"] });
    child.on("exit", (code) => (code === 0 ? done() : fail(new Error(`${command}: ${code}`))));
  });

async function encode(frames, target, keys = []) {
  // The page can jump to a moment at once when a key frame stands there.
  const cuts = keys.length ? ["-force_key_frames", keys.map((ms) => ms / 1000).join(",")] : [];
  const input = ["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", `${frames}/%04d.png`];
  // Screens are flat colour and sharp text: BT.709, 4:2:0 at double density, long key intervals.
  const colour = [
    "-vf",
    "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p",
    "-colorspace",
    "bt709",
    "-color_primaries",
    "bt709",
    "-color_trc",
    "bt709",
  ];
  await run("ffmpeg", [
    ...input,
    ...colour,
    ...cuts,
    ..."-c:v libsvtav1 -preset 4 -crf 38 -g 300 -svtav1-params scm=1 -movflags +faststart".split(
      " ",
    ),
    `${target}.av1.mp4`,
  ]);
  await run("ffmpeg", [
    ...input,
    ...colour,
    ...cuts,
    ..."-c:v libx264 -preset veryslow -crf 26 -tune animation -g 300 -threads 8 -movflags +faststart".split(
      " ",
    ),
    `${target}.h264.mp4`,
  ]);
  // The first frame is the poster, the last what stands when nothing may move.
  const last = String((await readdir(frames)).length - 1).padStart(4, "0");
  for (const [frame, name] of [
    ["0000", ""],
    [last, "-end"],
  ]) {
    await run("ffmpeg", [
      ..."-y -loglevel error -i".split(" "),
      `${frames}/${frame}.png`,
      ..."-c:v libwebp -preset text -quality 82 -compression_level 6".split(" "),
      `${target}${name}.webp`,
    ]);
  }
}

const browser = await chromium.launch();
await mkdir(values.out, { recursive: true });
for (const layout of values.layout.split(",")) {
  const { clip: part, ...viewport } = LAYOUTS[layout];
  const phone = layout === "phone";
  for (const mode of values.mode.split(",")) {
    const target = path.join(values.out, `${name}-${layout}-en-${mode}`);
    const frames = `${target}-frames`;
    const context = await browser.newContext({
      viewport,
      deviceScaleFactor: Number(values.scale),
      locale: "en-US",
      colorScheme: mode,
      isMobile: phone,
      hasTouch: phone,
    });
    const start = new Date();
    const plan = { clip: part, ...scene({ layout, phone, now: start.getTime() }) };
    const stills = values.still
      ?.split(",")
      .map((at) => (at === "end" ? plan.length : Number(at)))
      .sort((a, b) => a - b);
    if (!stills) await mkdir(frames, { recursive: true });
    const stage = await Stage.open(context, {
      base: values.base,
      scene: plan.scene,
      route: plan.route,
      mode,
      touch: phone,
      start,
      onFrame: async (page, index, now) => {
        if (stills) {
          if (stills[0] === undefined || now + 0.01 < stills[0]) return;
          await page.screenshot({ clip: plan.clip, path: `${target}-${stills.shift()}.png` });
        } else {
          await page.screenshot({
            clip: plan.clip,
            path: `${frames}/${String(index).padStart(4, "0")}.png`,
          });
        }
      },
    });
    if (values["no-hand"]) {
      await stage.page.addStyleTag({ content: "#film-pointer { display: none !important }" });
    }
    if (values.css) await stage.page.addStyleTag({ path: values.css });
    await plan.before?.(stage).catch(async (error) => {
      await stage.page.screenshot({ path: `${target}-failed.png` });
      throw error;
    });
    plan.play(stage);
    await stage.settle();
    await stage.play(stills ? stills.at(-1) : plan.length);
    await context.close();
    if (stills) continue;
    await encode(frames, target, plan.keys);
    await rm(frames, { recursive: true });
    for (const kind of [".av1.mp4", ".h264.mp4", ".webp", "-end.webp"]) {
      const { size } = await stat(`${target}${kind}`);
      console.log(`${path.basename(target)}${kind} ${Math.round(size / 1000)} kB`);
    }
  }
}
await browser.close();
