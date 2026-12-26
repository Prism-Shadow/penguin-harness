#!/usr/bin/env node
/**
 * Renders public/videos/sample.mp4 and its poster, sample-poster.jpg, the clip the Video demos play:
 * the flaky-e2e session (demo-data's sessions.fixFlaky) from its failing test to the push it waits
 * on. The page is scripts/sample-video/ (its bottom quarter stays empty for the player's controls), built from kit components and demo-data; this records it in
 * Chromium and encodes it with ffmpeg. The clip opens on the failing test, and its last frame, the
 * approval, is the poster.
 *
 *   node packages/kit-site/scripts/render-sample-video.mjs [--base http://localhost:7458] [--ffmpeg /opt/homebrew/bin/ffmpeg]
 *
 * The site's dev server must be running (pnpm --filter @prismshadow/penguin-kit-site dev).
 */
import { execFileSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { chromium } from "@playwright/test"

const here = path.dirname(fileURLToPath(import.meta.url))
const out = path.join(here, "../public/videos")
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`)
  return i > 0 ? process.argv[i + 1] : fallback
}
const base = arg("base", "http://localhost:7390")
const ffmpeg = arg("ffmpeg", "ffmpeg")
/** Seconds of the clip: the five steps (1.6 s apart) and a hold on the approval. */
const SECONDS = 10
const size = { width: 640, height: 360 }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sample-video-"))
const browser = await chromium.launch()
const context = await browser.newContext({ viewport: size, deviceScaleFactor: 1, recordVideo: { dir: tmp, size } })
const started = Date.now()
const page = await context.newPage()
await page.goto(`${base}/scripts/sample-video/index.html`)
await page.waitForFunction(() => window.__ready)
// Let fonts and the first frame paint, then cut the recording there: the clip opens on the failing test.
await page.evaluate(() => document.fonts.ready)
await page.waitForTimeout(150)
const offset = (Date.now() - started) / 1000
await page.waitForTimeout(SECONDS * 1000)
const raw = await page.video().path()
await context.close()
await browser.close()

const mp4 = path.join(out, "sample.mp4")
execFileSync(ffmpeg, [
  "-v", "error", "-y", "-ss", offset.toFixed(2), "-i", raw, "-t", String(SECONDS),
  "-an", "-r", "15", "-c:v", "libx264", "-preset", "veryslow", "-crf", "30", "-tune", "stillimage",
  "-pix_fmt", "yuv420p", "-movflags", "+faststart", mp4,
])
execFileSync(ffmpeg, ["-v", "error", "-y", "-sseof", "-0.2", "-i", mp4, "-frames:v", "1", "-q:v", "4", path.join(out, "sample-poster.jpg")])
fs.rmSync(tmp, { recursive: true, force: true })
for (const f of ["sample.mp4", "sample-poster.jpg"]) console.log(`${f}: ${(fs.statSync(path.join(out, f)).size / 1024).toFixed(1)} KB`)
