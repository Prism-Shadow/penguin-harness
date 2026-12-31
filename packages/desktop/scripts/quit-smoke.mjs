/**
 * A quit's last step on a real Electron (src/last-step.ts, macOS only): the process ends itself
 * hard, and what a page stored as it went is there at the next start.
 *
 * Two starts of one small app that has the shell's module and no window on screen. In the first two
 * pages store a word as they are left, the app sets a cookie and a download runs, all right before
 * the quit; the second, a second after that quit was asked for, says what it finds, and that the
 * first one's single-instance lock is free. Of the download no file may be left. A third quit follows a change of the zoom, which Chromium writes
 * late: that one is Electron's own, slow, and the fourth start finds the zoom. `--lossy` leaves the
 * module's answers out: the check then has to fail, which proves that it can.
 *
 * Runs from source, on the Electron of node_modules or the one ELECTRON_BIN names.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const self = fileURLToPath(import.meta.url);
const WORD = "the last words";

// Not awaited: Electron is not ready before its main script has run to its end.
if (process.versions.electron !== undefined) void runApp();
else if (process.platform !== "darwin") console.log("[quit-smoke] macOS only");
else await runCheck();

async function runApp() {
  const { app, BrowserWindow, session, webContents } = await import("electron");
  const { endAtQuit, watchUnwritten } = await import("../src/last-step.ts");
  const { QUIT_SMOKE_URL: url, QUIT_SMOKE_PART: part, QUIT_SMOKE_LOSSY: lossy } = process.env;
  const file = process.env.QUIT_SMOKE_FILE;
  const say = (what) => fs.writeSync(1, `${JSON.stringify(what)}\n`);
  app.setActivationPolicy("accessory");
  const locked = app.requestSingleInstanceLock();
  if (!locked) say({ locked });
  if (!locked) return app.exit(1);
  const allOnDisk = watchUnwritten(app, () => webContents.getAllWebContents());
  app.on("window-all-closed", () => {});
  await app.whenReady();
  const open = async (page) => {
    const window = new BrowserWindow({ show: false });
    await window.loadURL(url + page);
    return window;
  };
  const window = await open("");
  const { cookies } = session.defaultSession;
  if (part === "read") {
    const text = await window.webContents.executeJavaScript(
      "['one', 'two'].map((page) => localStorage.getItem(page)).join()",
    );
    const cookie = (await cookies.get({ name: "last" }))[0]?.value ?? null;
    say({ locked, text, cookie, zoom: window.webContents.getZoomLevel() });
    return process.kill(process.pid, "SIGKILL");
  }
  let stored;
  app.on("will-quit", (event) => {
    if (stored !== undefined) return;
    event.preventDefault();
    stored = (async () => {
      if (lossy || (await allOnDisk())) endAtQuit(app);
      setImmediate(() => app.quit());
    })();
  });
  if (part === "store") {
    for (const [page, shown] of Object.entries({ one: window, two: await open("") })) {
      const stores = `localStorage.setItem("${page}", ${JSON.stringify(WORD)})`;
      await shown.webContents.executeJavaScript(`addEventListener("pagehide", () => ${stores})`);
    }
    const begun = new Promise((resolve) => {
      session.defaultSession.on("will-download", (_event, download) => {
        download.setSavePath(file);
        download.on("updated", () => download.getReceivedBytes() > 0 && resolve());
      });
    });
    window.webContents.downloadURL(`${url}file`);
    await begun;
    const tomorrow = Date.now() / 1000 + 86_400;
    await cookies.set({ url, name: "last", value: WORD, expirationDate: tomorrow });
  } else window.webContents.setZoomLevel(1);
  say({ quits: true });
  app.quit();
}

async function runCheck() {
  const electron =
    process.env.ELECTRON_BIN ?? (await import("electron").then((module) => module.default));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-quit-smoke-"));
  const file = path.join(dir, "download.bin");
  const server = http.createServer((request, response) => {
    if (request.url !== "/file") {
      response.writeHead(200, { "content-type": "text/html" }).end("<p>A page</p>");
      return;
    }
    // A download that is never through.
    response.writeHead(200, { "content-type": "application/octet-stream" });
    const more = setInterval(() => response.write(Buffer.alloc(65_536)), 50);
    response.once("close", () => clearInterval(more));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const env = {
    ...process.env,
    QUIT_SMOKE_URL: `http://127.0.0.1:${server.address().port}/`,
    QUIT_SMOKE_FILE: file,
    QUIT_SMOKE_LOSSY: process.argv.includes("--lossy") ? "1" : "",
  };
  delete env.ELECTRON_RUN_AS_NODE;

  /** Starts the app for one part; `said` is its first line, `gone` how it ended. */
  const children = [];
  const start = (part) => {
    const child = spawn(electron, [self, `--user-data-dir=${dir}`], {
      env: { ...env, QUIT_SMOKE_PART: part },
      stdio: ["ignore", "pipe", "inherit"],
    });
    children.push(child);
    const gone = new Promise((resolve) => {
      child.once("exit", (code, signal) => resolve({ how: signal ?? code, at: Date.now() }));
    });
    let text = "";
    const said = new Promise((resolve) => {
      child.stdout.on("data", (chunk) => {
        text += chunk;
        const line = text.split("\n").find((entry) => entry.startsWith("{"));
        if (line !== undefined && text.includes(`${line}\n`)) resolve(JSON.parse(line));
      });
      void gone.then(() => resolve(null));
    });
    return { said, gone };
  };

  const faults = [];
  const first = start("store");
  if (!(await first.said)?.quits) faults.push("the app did not get as far as its quit");
  const asked = Date.now();
  await sleep(1000);
  const second = start("read");
  const found = await second.said;
  if (found?.locked !== true) faults.push("opened again after a second, it found the lock taken");
  if (found?.text !== `${WORD},${WORD}`) faults.push(`a page's text is lost: ${found?.text}`);
  if (found?.cookie !== WORD) faults.push(`the cookie is lost: ${found?.cookie}`);
  if (fs.existsSync(file)) faults.push(`${fs.statSync(file).size} bytes of the download are left`);
  const end = await Promise.race([first.gone, sleep(60_000, null, { ref: false })]);
  if (end === null) faults.push("the process is still there a minute after its quit");
  else if (end.how !== "SIGKILL") faults.push(`it took Electron's own way out (${end.how})`);
  if (faults.length === 0) {
    await second.gone;
    // Electron's own way out, however long it takes here.
    await start("zoom").gone;
    const { zoom } = (await start("read").said) ?? {};
    if (zoom !== 1) faults.push(`the zoom is lost: ${zoom}`);
  }
  for (const child of children) child.kill("SIGKILL");
  server.close();
  await sleep(500);
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  for (const fault of faults) console.error(`[quit-smoke] ${fault}`);
  if (faults.length > 0) process.exit(1);
  console.log(`[quit-smoke] gone ${end.at - asked} ms after the quit, with nothing lost`);
}
