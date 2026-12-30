#!/usr/bin/env node
// Draws an app's page as the user sees it (the app's own frame and theme; wide, narrow, low, light,
// dark, under the pointer, with Tab) and prints what is wrong as text: where, how much, what to do.
// It drives an installed browser over its own pipe, so nothing is installed and no port is opened.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";
import { design } from "./look-design.mjs";
import { firstView } from "./look-first-view.mjs";
import { inPage } from "./look-in-page.mjs";

const USAGE =
  "Usage: node look.mjs <agent_id> <workbench_id> [--do <fill.js>] [--dialog <open.js>] [--pictures <folder>] [--sync <package_dir>], inside a PenguinHarness Session, or node look.mjs --url <address> for any other page. Takes about half a minute. --do runs a script of yours in the page first: fill it with real records, a very long name among them, or whatever an empty page can't show. Records sent to the handler show after `location.reload()`, as its last line. --dialog runs one at the end that opens what a press opens, which is looked at too: the main form in a dialog, or a record, a step, a view of its own. Both run in the page itself and may use await: `document` is your page, and `fetch('../api/…')` reaches your handler. --pictures saves wide.png, phone.png, dark.png, and dialog.png and dialog-phone.png of what was opened, small enough to open them all at once. --sync installs and checks the package first, as check.mjs --sync does, and looks only if it loads.";
const argv = process.argv.slice(2);
const option = (name, count = 1) => {
  const i = argv.indexOf(name);
  return i < 0 ? undefined : argv.splice(i, count + 1).slice(1);
};
const script = option("--do")?.[0];
const dialogScript = option("--dialog")?.[0];
const pictures = option("--pictures")?.[0];
const packageDir = option("--sync")?.[0];
// For a page the app doesn't frame: a screen of this repository, a page of its own.
const plainUrl = option("--url")?.[0];
// The rules about how a page is designed: tried on people first, so an Agent isn't told of them.
const designToo = option("--design", 0) !== undefined;
const {
  PENGUIN_API_URL: base,
  PENGUIN_API_TOKEN: token,
  PENGUIN_PROJECT_ID: project,
} = process.env;
const [agentId, workbenchId] = argv;
if (!plainUrl && (!base || !token || !project || !agentId || !workbenchId)) {
  console.error(USAGE);
  process.exit(2);
}

// One command for a round of repair: what doesn't load is said by the check and isn't looked at.
if (packageDir) {
  const check = path.join(path.dirname(fileURLToPath(import.meta.url)), "check.mjs");
  const loaded = spawnSync(process.execPath, [check, "--sync", packageDir, agentId], {
    encoding: "utf8",
  });
  if (loaded.status !== 0) {
    console.error(`${loaded.stderr}${loaded.stdout}`.trim());
    console.error("Not looked at: the check above has to pass first.");
    process.exit(1);
  }
  const { workbenches } = JSON.parse(loaded.stdout);
  for (const { id, revision, appCenter, pageHints } of workbenches) {
    console.log(
      `Loaded ${id}, revision ${revision}${appCenter ? `, on the App Center as "${appCenter.title}"` : ""}.`,
    );
    for (const hint of pageHints ?? []) console.log(`- ${hint}`);
  }
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** A limit for something else: it doesn't keep the process up once that has come first. */
const limit = (ms, value) => new Promise((resolve) => setTimeout(resolve, ms, value).unref());

/**
 * An installed browser that understands the pipe: the one PENGUIN_LOOK_BROWSER names, else the
 * user's own. The name may also be the address (ws://…) of one that runs already.
 */
function findBrowser() {
  const home = os.homedir();
  const mac = ["Google Chrome", "Microsoft Edge", "Chromium", "Brave Browser"].flatMap((name) =>
    ["/Applications", path.join(home, "Applications")].map(
      (dir) => `${dir}/${name}.app/Contents/MacOS/${name}`,
    ),
  );
  const linux = (process.env.PATH ?? "")
    .split(path.delimiter)
    .flatMap((dir) =>
      [
        "google-chrome",
        "google-chrome-stable",
        "chromium",
        "chromium-browser",
        "microsoft-edge",
      ].map((name) => path.join(dir, name)),
    );
  const windows = [
    process.env.PROGRAMFILES,
    process.env["PROGRAMFILES(X86)"],
    process.env.LOCALAPPDATA,
  ]
    .filter(Boolean)
    .flatMap((dir) => [
      path.join(dir, "Google/Chrome/Application/chrome.exe"),
      path.join(dir, "Microsoft/Edge/Application/msedge.exe"),
    ]);
  const known = { darwin: mac, win32: windows }[process.platform] ?? linux;
  return [process.env.PENGUIN_LOOK_BROWSER, ...known].find((file) => file && fs.existsSync(file));
}

/**
 * A folder for the browser's profile, and the one above it. A browser refuses a profile whose socket
 * path is over about 100 characters, and a Session's sandbox may allow writes in its Workspace only.
 */
function profileFolder() {
  const short = os.tmpdir().length > 60 && process.platform !== "win32" ? "/tmp" : os.tmpdir();
  for (const dir of [short, os.tmpdir(), process.cwd()])
    try {
      return [dir, fs.mkdtempSync(path.join(dir, "look-"))];
    } catch {
      // Not writable from here: the next one.
    }
  throw new Error("no folder to write a browser profile in");
}

/** Removes the profile, and the folder beside it in which the browser keeps its socket. */
function removeProfile(tmp, profile) {
  let socket = "";
  try {
    socket = path.dirname(fs.readlinkSync(path.join(profile, "SingletonSocket")));
  } catch {
    // It never came as far as a socket.
  }
  const own =
    /^\.?(com\.google\.Chrome|org\.chromium\.Chromium|com\.microsoft\.Edge\w*)\.\w+$/.test(
      path.basename(socket),
    ) && path.resolve(path.dirname(socket)) === path.resolve(tmp);
  for (const dir of own ? [socket, profile] : [profile])
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
}

/** Calls over `write`, and what `take` gets back from the browser. */
function speaker(write) {
  const waiting = new Map();
  const listeners = new Set();
  let id = 0;
  let gone = false;
  const end = (why) => {
    gone = true;
    for (const { reject } of waiting.values()) reject(new Error(why));
    waiting.clear();
  };
  const take = (text) => {
    const message = JSON.parse(text);
    const call = waiting.get(message.id);
    if (!call) {
      for (const listener of listeners) listener(message);
      return;
    }
    waiting.delete(message.id);
    if (message.error) call.reject(new Error(message.error.message));
    else call.resolve(message.result);
  };
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      if (gone) return reject(new Error("The browser is gone"));
      const call = ++id;
      waiting.set(call, { resolve, reject });
      write(JSON.stringify({ id: call, method, params, sessionId }));
      limit(60_000).then(() => {
        if (waiting.delete(call))
          reject(
            new Error("the page didn't answer for 60 seconds: a script of it may run in a loop"),
          );
      });
    });
  return {
    send,
    take,
    end,
    gone: () => gone,
    listen: (listener) => listeners.add(listener),
  };
}

/** A browser that runs already: many looks can share it, each in a storage of its own. */
async function joinBrowser(address) {
  const socket = new WebSocket(address);
  const { send, take, end, listen } = speaker((text) => socket.send(text));
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = () => reject(new Error(`no browser at ${address}`));
  });
  socket.onmessage = ({ data }) => take(data);
  socket.onclose = () => end("The browser ended before the look was done");
  const { browserContextId } = await send("Target.createBrowserContext", {
    disposeOnDetach: true,
  });
  return { send, listen, browserContextId, close: async () => socket.close() };
}

/** The browser, spoken to over file descriptors 3 and 4. */
function openBrowser(file, options = []) {
  const [tmp, profile] = profileFolder();
  const child = spawn(
    file,
    [
      "--headless=new",
      "--remote-debugging-pipe",
      `--user-data-dir=${profile}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-extensions",
      "--disable-background-networking",
      "--disable-component-update",
      "--disable-sync",
      "--disable-default-apps",
      "--disable-client-side-phishing-detection",
      "--disable-domain-reliability",
      "--no-pings",
      // The trial load is ended by a crash, and writing a report of it takes seconds.
      "--disable-breakpad",
      "--disable-crash-reporter",
      // Chrome would ask Google about the fields of the page's forms, and for hints and translations.
      "--disable-features=AutofillServerCommunication,OptimizationHints,OptimizationGuideModelDownloading,Translate,MediaRouter,InterestFeedContentSuggestions,ChromeWhatsNewUI",
      "--hide-scrollbars=false",
      "--mute-audio",
      // It asks the Mac's Keychain before the first page over HTTP, and where there is none it waits
      // for ever. Its own key store will do for a profile that is thrown away.
      "--use-mock-keychain",
      "--password-store=basic",
      ...options,
      "about:blank",
    ],
    {
      stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"],
      // On a Mac the browser keeps its socket in the user's own temp folder, whatever TMPDIR says,
      // and a Session may be barred from that one.
      env: { ...process.env, TMPDIR: tmp, MAC_CHROMIUM_TMPDIR: tmp },
    },
  );
  const { send, take, end, gone, listen } = speaker((text) => child.stdio[3].write(`${text}\0`));
  let rest = "";
  child.on("error", (e) => end(`The browser did not start: ${e.message}`));
  child.on("exit", () => end("The browser ended before the look was done"));
  child.stdio[3].on("error", () => {});
  child.stdio[4].setEncoding("utf8");
  child.stdio[4].on("data", (chunk) => {
    const parts = (rest + chunk).split("\0");
    rest = parts.pop();
    for (const part of parts) take(part);
  });
  const close = async () => {
    await Promise.race([send("Browser.close").catch(() => {}), limit(3000)]);
    if (!gone()) child.kill("SIGKILL");
    await wait(100);
    removeProfile(tmp, profile);
  };
  // Stopped from outside, it leaves neither the browser nor its profile behind.
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"])
    process.once(signal, () => {
      child.kill("SIGKILL");
      child.once("exit", () => {
        removeProfile(tmp, profile);
        process.exit(2);
      });
    });
  return { send, listen, close };
}

/** Reads the browser's own PNG: 8 bits a channel, not interlaced. */
function readPng(buffer) {
  let at = 8;
  let width = 0;
  let height = 0;
  let channels = 4;
  const parts = [];
  while (at < buffer.length) {
    const length = buffer.readUInt32BE(at);
    const type = buffer.toString("latin1", at + 4, at + 8);
    const data = buffer.subarray(at + 8, at + 8 + length);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      channels = data[9] === 2 ? 3 : 4;
    } else if (type === "IDAT") parts.push(data);
    at += length + 12;
  }
  const raw = inflateSync(Buffer.concat(parts));
  const stride = width * channels;
  const pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const left = x >= channels ? pixels[y * stride + x - channels] : 0;
      const up = y > 0 ? pixels[(y - 1) * stride + x] : 0;
      const corner = x >= channels && y > 0 ? pixels[(y - 1) * stride + x - channels] : 0;
      let guess = 0;
      if (filter === 1) guess = left;
      else if (filter === 2) guess = up;
      else if (filter === 3) guess = (left + up) >> 1;
      else if (filter === 4) {
        const p = left + up - corner;
        const [a, b, c] = [Math.abs(p - left), Math.abs(p - up), Math.abs(p - corner)];
        guess = a <= b && a <= c ? left : b <= c ? up : corner;
      }
      pixels[y * stride + x] = raw[y * (stride + 1) + 1 + x] + guess;
    }
  }
  return { width, height, channels, pixels };
}

const luminance = (color) => {
  const [r, g, b] = color.map((v) =>
    v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
/** The ground a text stands on: the commonest colour behind its letters, if most of it is one. */
function ground(png, [left, top, right, bottom]) {
  const counts = new Map();
  const [x0, x1] = [Math.max(0, Math.ceil(left)), Math.min(png.width, Math.floor(right))];
  const [y0, y1] = [Math.max(0, Math.ceil(top)), Math.min(png.height, Math.floor(bottom))];
  const [dx, dy] = [
    Math.max(1, Math.floor((x1 - x0) / 40)),
    Math.max(1, Math.floor((y1 - y0) / 8)),
  ];
  let all = 0;
  let most = 0;
  let best = 0;
  for (let y = y0; y < y1; y += dy)
    for (let x = x0; x < x1; x += dx) {
      const color = png.pixels.readUIntBE((y * png.width + x) * png.channels, 3);
      const count = (counts.get(color) ?? 0) + 1;
      counts.set(color, count);
      all++;
      if (count > most) [most, best] = [count, color];
    }
  return most > all * 0.6 ? [best >> 16, (best >> 8) & 255, best & 255] : undefined;
}

/** What the server says about the app before it is drawn: why it doesn't load, or nothing. */
async function wontLoad() {
  const route = `/api/projects/${encodeURIComponent(project)}/agents/${encodeURIComponent(agentId)}/workbenches`;
  const res = await fetch(new URL(route, base), {
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(300_000),
  });
  if (!res.ok) return `the server answered HTTP ${res.status} for Agent ${agentId}.`;
  const { workbenches = [] } = await res.json();
  const workbench = workbenches.find((item) => item.id === workbenchId);
  if (!workbench)
    return `Agent ${agentId} has no workbench ${workbenchId}. It has: ${workbenches.map((item) => item.id).join(", ") || "none"}.`;
  if (workbench.error) return `the app doesn't load. ${JSON.stringify(workbench.error)}`;
  return workbench.tabs?.length ? undefined : "the app has no tab to show.";
}
if (!plainUrl) {
  const why = await wontLoad().catch((e) => `the server didn't answer: ${e.message}`);
  if (why) {
    console.error(`Not looked at: ${why.replaceAll(token, "[redacted]")}`);
    process.exit(2);
  }
}
const shared = /^wss?:/.test(process.env.PENGUIN_LOOK_BROWSER ?? "");
const file = shared ? process.env.PENGUIN_LOOK_BROWSER : findBrowser();
if (!file) {
  console.error(
    "Not looked at: no Chrome, Edge or Chromium on this machine. Say in your reply that nobody has seen the page drawn yet; don't install a browser for it.",
  );
  process.exit(2);
}
/**
 * Whether this browser can draw: "yes" once a page of it answers, "no" when it ends or its page
 * crashes, "slow" when neither has happened after a while on a busy machine.
 */
async function draws(candidate) {
  const crashed = new Promise((resolve) =>
    candidate.listen(({ method }) => method === "Target.targetCrashed" && resolve("no")),
  );
  const ask = async () => {
    await candidate.send("Target.setDiscoverTargets", { discover: true });
    const { targetId } = await candidate.send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await candidate.send("Target.attachToTarget", {
      targetId,
      flatten: true,
    });
    await candidate.send("Runtime.evaluate", { expression: "1" }, sessionId);
    await candidate.send("Target.setDiscoverTargets", { discover: false });
    await candidate.send("Target.closeTarget", { targetId });
    return "yes";
  };
  return Promise.race([ask().catch(() => "no"), crashed, limit(45_000, "slow")]);
}
let browser;
let answer = "no";
if (shared) {
  browser = await joinBrowser(file);
  answer = "yes";
}
// In a Session's sandbox the browser can't build its own inside it; the Session's holds it then.
for (const options of shared ? [] : [[], ["--no-sandbox"]]) {
  try {
    browser = openBrowser(file, options);
  } catch {
    break;
  }
  answer = await draws(browser);
  if (answer === "yes") break;
  await browser.close();
  if (answer === "slow") break;
}
if (answer !== "yes") {
  console.error(
    `Not looked at: ${
      answer === "slow"
        ? "the browser didn't answer within 45 seconds; the machine is busy. Try once more."
        : "no browser starts in this sandbox, and no other tool or test bench will show the page either. Stop here."
    } Hand the page over and say in your reply that nobody has seen it drawn yet.`,
  );
  process.exit(2);
}
const problems = new Map();
/** What a message is known by, in its last brackets: one name for good, whatever its sentence says. */
const IDS = {
  outside: "outside-the-page",
  cut: "cut-off",
  unseen: "out-of-sight",
  own: "own-table",
  card: "out-of-its-box",
  over: "text-over-text",
  torn: "torn-value",
  bars: "uneven-bars",
  example: "example-cut-off",
  narrow: "field-too-narrow",
  below: "button-below-dialog",
  edge: "title-off-its-edge",
  label: "uneven-label-gap",
  sideways: "page-scrolls-sideways",
  ink: "faint-text",
  ring: "no-focus-ring",
  error: "page-throws",
  empty: "empty-page",
  refused: "script-refused",
  typed: "typed-text-changed",
  emptied: "typing-empties-page",
};
/** What the rules about design had before them, for each time they looked. */
const judged = [];
/** Measures the design of the page as it stands. */
const designed = async (state, inFrame) => {
  const { found, looked, waiting } = await inFrame(`(${design})()`);
  // An Agent is told of the one that people have named again and again.
  if (!designToo) {
    for (const { key, text } of found.filter((one) => one.key.startsWith("same-on-every-card")))
      add(state, key, text);
    return;
  }
  judged.push({ state, looked, waiting, count: found.length });
  for (const { key, text, more } of found) add(state, key, text, more);
};
/** The lines about what is seen before anybody scrolls. */
const views = [];
const viewed = async (state, inFrame) => {
  const { found, says } = await inFrame(`(${firstView})()`);
  views.push(says);
  for (const { key, text } of found) add(state, key, text);
};
/** One line per problem, however many sizes and elements of one kind show it. */
const add = (state, key, text, more = 0) => {
  const kind = key.replace(/ “[^]*$/, "");
  const known = problems.get(kind) ?? { text, states: new Set(), all: new Set(), more: 0 };
  known.states.add(state);
  known.more = Math.max(known.more, more);
  known.all.add(key);
  problems.set(kind, known);
};

/**
 * Put into every document of a trial load. Until it is sealed the page works as ever, since it may
 * need a socket to load; from then on nothing leaves through a socket or a worker, old or new.
 */
const SEALABLE = `(() => {
  let sealed = false;
  Object.defineProperty(window, "__seal", {
    value() {
      sealed = true;
      for (let i = 0; i < length; i++) try { window[i].__seal(); } catch {}
    },
  });
  class Deaf extends EventTarget {
    readyState = 3; bufferedAmount = 0; port = new MessageChannel().port1;
    send() {} postMessage() {} close() {} terminate() {}
  }
  const hush = (target, name) => {
    const real = target?.[name];
    if (real) target[name] = function (...args) { return sealed ? false : real.apply(this, args); };
  };
  for (const [name, says] of [["WebSocket", "send"], ["Worker", "postMessage"], ["SharedWorker"],
    ["WebTransport"], ["WebSocketStream"], ["BroadcastChannel", "postMessage"]]) {
    const Real = window[name];
    if (!Real) continue;
    if (says) hush(Real.prototype, says);
    window[name] = new Proxy(Real, {
      construct(target, args, self) {
        if (sealed) return new Deaf();
        const made = Reflect.construct(target, args, self);
        if (name === "SharedWorker") hush(made.port, "postMessage");
        return made;
      },
    });
  }
  hush(window.ServiceWorker?.prototype, "postMessage");
  hush(Navigator.prototype, "sendBeacon");
})()`;

/**
 * Opens the page and waits until it stands. `trial` is a load to type in, thrown away afterwards:
 * it has a storage of its own, and once it is sealed, before anything is filled in or typed, it
 * can only read, and only from the page's own address. Until then it loads as the first one did.
 */
async function open(trial = false) {
  const { browserContextId } = trial
    ? await browser.send("Target.createBrowserContext", { disposeOnDetach: true })
    : browser;
  const { targetId } = await browser.send("Target.createTarget", {
    url: "about:blank",
    browserContextId,
  });
  const { sessionId } = await browser.send("Target.attachToTarget", { targetId, flatten: true });
  const page = (method, params) => browser.send(method, params, sessionId);
  const errors = trial ? [] : pageErrors;
  let refused;
  let sealed = false;
  let heldBack = 0;
  /** The page has asked for another address, or for its own again, and is still there. */
  let leaving = false;
  let framed = targetId;
  /** What was sent to be saved, and which of it the server refused. */
  const sent = new Map();
  const refusals = [];
  const home = new URL(plainUrl ?? base).origin;
  browser.listen((message) => {
    if (message.sessionId !== sessionId) return;
    if (message.method === "Page.frameRequestedNavigation") {
      leaving ||= message.params.frameId === framed;
    } else if (message.method === "Runtime.exceptionThrown") {
      const thrown = message.params.exceptionDetails;
      errors.push((thrown.exception?.description ?? thrown.text).split("\n")[0]);
    } else if (message.method === "Network.requestWillBeSent") {
      const { requestId, request } = message.params;
      if (!/^(GET|HEAD|OPTIONS)$/.test(request.method)) sent.set(requestId, request);
    } else if (message.method === "Network.responseReceived") {
      const { requestId, type, response } = message.params;
      if (type === "Document" && response.status >= 400) refused = response;
      if (sent.has(requestId) && response.status >= 400)
        refusals.push({ ...sent.get(requestId), status: response.status });
    } else if (message.method === "Fetch.requestPaused") {
      const { requestId, request } = message.params;
      const url = new URL(request.url);
      const writes = !/^(GET|HEAD|OPTIONS)$/.test(request.method);
      const ours = !plainUrl && url.origin === new URL(base).origin;
      if (sealed && (writes || url.origin !== home)) {
        heldBack++;
        page("Fetch.failRequest", { requestId, errorReason: "BlockedByClient" }).catch(() => {});
        return;
      }
      // Looking changes no setting of the user's.
      const kept = writes && ours && /^\/api\/me\b/.test(url.pathname);
      // Only this server gets the token.
      const step = kept
        ? page("Fetch.fulfillRequest", {
            requestId,
            responseCode: 200,
            responseHeaders: [{ name: "content-type", value: "application/json" }],
            body: Buffer.from("{}").toString("base64"),
          })
        : !ours
          ? page("Fetch.continueRequest", { requestId })
          : page("Fetch.continueRequest", {
              requestId,
              headers: [
                ...Object.entries(request.headers).map(([name, value]) => ({ name, value })),
                { name: "authorization", value: `Bearer ${token}` },
              ],
            });
      step.catch(() => {});
    }
  });
  await page("Page.enable");
  await page("Runtime.enable");
  await page("Network.enable");
  // The app's socket signs in with a cookie, which a Session doesn't have. In a browser without
  // sockets the app reads over HTTP instead; the framed page keeps its own.
  if (!plainUrl)
    await page("Page.addScriptToEvaluateOnNewDocument", {
      source: "if (window === top) delete window.WebSocket;",
    });
  // Another page may lie over it, and keys go only where the focus is.
  await page("Emulation.setFocusEmulationEnabled", { enabled: true });
  if (trial) {
    await page("Page.addScriptToEvaluateOnNewDocument", { source: SEALABLE });
    await page("Network.setBypassServiceWorker", { bypass: true });
  }
  await page("Fetch.enable", {
    patterns: [{ urlPattern: "http://*" }, { urlPattern: "https://*" }],
  });
  const size = (width, height) =>
    page("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await page("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (exceptionDetails)
      throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  /** The page's own document: the app's frame, or the page itself. */
  const frame = plainUrl ? "window" : 'document.querySelector("iframe").contentWindow';
  const inFrame = (expression) =>
    evaluate(`${frame}.eval(${JSON.stringify(`(async () => (${expression}))()`)})`);
  await size(1440, 900);
  const { errorText } = await page("Page.navigate", {
    url:
      plainUrl ??
      new URL(`/app/${[project, agentId, workbenchId].map(encodeURIComponent).join("/")}`, base)
        .href,
  });
  if (errorText) throw new Error(`the page did not open: ${errorText}`);
  const readiness = `(() => { try { const w = ${frame}; const d = w.document; return w.location.href === "about:blank" || d.readyState === "loading" ? "no" : (d.body.innerText.trim() ? "shown" : "empty") + (d.readyState === "complete" ? "" : " so far"); } catch { return "no"; } })()`;
  // A page in TSX is compiled when it is first asked for, which can take a while. A picture that
  // never comes is waited for only so long.
  let seen = "no";
  const since = { shown: Infinity, empty: Infinity, any: Date.now() };
  for (;;) {
    seen = await evaluate(readiness).catch(() => "no");
    if (seen !== "no" && refused)
      throw new Error(`HTTP ${refused.status} for ${new URL(refused.url).pathname}`);
    const now = Date.now();
    since.shown = seen === "shown so far" ? Math.min(since.shown, now) : Infinity;
    since.empty = seen === "empty" ? Math.min(since.empty, now) : Infinity;
    if (seen === "shown" || now - since.shown > 20_000) break;
    if (now - since.empty > 15_000) {
      if (trial) return null;
      add(
        "wide",
        "empty",
        `The page shows nothing 15 seconds after it loaded, so no other size was looked at.${errors[0] ? ` ${errors[0]}` : ""}`,
      );
      return null;
    }
    if (now - since.any > 90_000) throw new Error("the page did not open within 90 seconds");
    await wait(100);
  }
  // The app's own button over the page isn't part of the page.
  if (!plainUrl)
    await evaluate(
      `document.head.append(Object.assign(document.createElement("style"), { textContent: "button{visibility:hidden!important}" })), 0`,
    );
  if (!plainUrl)
    framed = (await page("Page.getFrameTree")).frameTree.childFrames?.[0]?.frame.id ?? targetId;
  const begin = async () => {
    leaving = false;
    await wait(800);
    await inFrame(`(${inPage})(), 0`);
  };
  await begin();
  /** The page that was looked at is no longer there. */
  const gone = () =>
    evaluate(
      `(() => { try { return typeof ${frame}.__look === "undefined"; } catch { return true; } })()`,
    ).catch(() => true);
  /**
   * Waits by the page's own clock: what the page put off for a shorter time has happened by then,
   * however slow the machine is. A page that is leaving is waited for until it has left.
   */
  const rest = async (ms) => {
    let over = false;
    const left = async () => {
      do await wait(ms);
      while (!over && !(await gone()));
    };
    await Promise.race([
      inFrame(`new Promise((done) => setTimeout(done, ${ms}))`).catch(() => {}),
      left(),
    ]);
    over = true;
    for (let i = 0; leaving && i < 50 && !(await gone()); i++) await wait(200);
  };
  const run = async (file) => {
    // A script that filled the app through its handler loads the page again to show it.
    let over = false;
    const reloads = async () => {
      while (!over && !(await gone())) await wait(200);
      return "reloads";
    };
    const ran = await Promise.race([
      reloads(),
      evaluate(
        `${frame}.eval(${JSON.stringify(`(async () => {${fs.readFileSync(file, "utf8")}\n})()`)}).then(() => 0)`,
      ),
      limit(30_000, "stuck"),
    ]);
    over = true;
    if (ran === "stuck") throw new Error(`${file} didn't finish within 30 seconds`);
    await rest(800);
    if (!(await gone())) return;
    for (let i = 0; (await evaluate(readiness).catch(() => "no")) !== "shown"; i++) {
      if (i > 60) throw new Error(`the page shows nothing after ${file} loaded it again`);
      await wait(500);
    }
    await begin();
  };
  const seal = async () => {
    sealed = true;
    await page("Page.addScriptToEvaluateOnNewDocument", { source: "__seal()" });
    await evaluate("__seal()");
  };
  return {
    ...{ page, size, evaluate, inFrame, run, rest, errors, refusals, seal },
    heldBack: () => heldBack,
  };
}

async function look() {
  const opened = await open();
  if (opened === null) return;
  const { page, size, evaluate, inFrame, run, errors, refusals } = opened;
  const capture = async (clip) => {
    const { data } = await page("Page.captureScreenshot", { format: "png", clip });
    return Buffer.from(data, "base64");
  };
  /** Saves a state for the Agent to open. A wide page is made smaller; a phone's stays as it is. */
  const save = async (name, width, height) => {
    if (!pictures) return;
    fs.mkdirSync(pictures, { recursive: true });
    const scale = width > 1000 ? 0.75 : 1;
    const file = path.join(pictures, `${name}.png`);
    fs.writeFileSync(file, await capture({ x: 0, y: 0, width, height, scale }));
    saved.push(file);
  };
  const dark = async (on) => {
    await page("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-color-scheme", value: on ? "dark" : "light" }],
    });
    // The app gives its look to the page it frames, as it does when the user switches.
    if (!plainUrl)
      await evaluate(`document.documentElement.classList.toggle("dark", ${on}),
        document.documentElement.classList.toggle("light", ${!on}), 0`);
  };

  // Filled, a page may no longer show what it opened with: an Add on every card, say.
  if (script) {
    await inFrame("__look.still()");
    await designed("as it opens", inFrame);
    const before = refusals.length;
    await run(script);
    // fetch() doesn't throw at a refusal, and an empty page looks sound.
    const [first, ...others] = refusals.slice(before);
    if (first) {
      const type = Object.entries(first.headers).find(([name]) => /^content-type$/i.test(name));
      add(
        "wide",
        "refused",
        `The server refused what ${path.basename(script)} sent, so the page was seen without it: ${first.status} for ${first.method} ${new URL(first.url).pathname}.${
          type && /^text\/plain/.test(type[1])
            ? ' It went as plain text: add headers: { "content-type": "application/json" }.'
            : " Let the script throw the answer's text, which says why."
        }`,
        others.length,
      );
    }
  }

  await inFrame("__look.atOnce()");

  /** Text against the colour really painted under it, the letters taken out of the picture. */
  const paint = async (state, only) => {
    // A press or a pointer may have moved something; a new size has been waited for already.
    if (only) await inFrame("__look.still()");
    const texts = await inFrame(`__look.texts(${only ?? ""})`);
    await inFrame("__look.hideLetters(true)");
    await wait(60);
    const png = readPng(await capture());
    await inFrame("__look.hideLetters(false)");
    for (const text of texts) {
      if (text.off) continue;
      const box = text.seen;
      if (box[2] - box[0] < 3 || box[3] - box[1] < 3) continue;
      const under = ground(png, box);
      if (!under) continue;
      const alpha = text.color[3] * text.opacity;
      const ink = text.color.slice(0, 3).map((v, i) => v * alpha + under[i] * (1 - alpha));
      const ratio = contrast(ink, under);
      const need = text.large ? 3 : 4.5;
      if (ratio < need - (text.kit ? 0.5 : 0.3))
        add(
          state,
          `ink ${text.who}`,
          `${text.who} is hard to read: ${ratio.toFixed(1)}:1 against the colour painted under it, ${need}:1 is needed.${
            ratio < 1.6
              ? " The words are as good as gone: a rule sets this colour or its ground without the other."
              : ""
          } Use a stronger ink, such as the page's own text colour.`,
        );
    }
  };
  const states = [
    ["wide", 1440, 900, false],
    ["narrow", 390, 844, false],
    ["low", 1200, 560, false],
    ["dark", 1440, 900, true],
  ];
  for (const [state, width, height, night] of states) {
    await dark(night);
    await size(width, height);
    await wait(200);
    await inFrame("__look.still()");
    if (state !== "low") await save(state === "narrow" ? "phone" : state, width, height);
    for (const { key, text } of await inFrame(`__look.layout(${JSON.stringify(state)})`))
      add(state, key, text);
    if (state === "wide") {
      await designed(state, inFrame);
      // As most people open it: a laptop's window, not a large one.
      await size(1280, 800);
      await inFrame("__look.still()");
      await viewed("1280 × 800", inFrame);
      await size(width, height);
      await inFrame("__look.still()");
    }
    if (state === "narrow") await viewed(state, inFrame);
    if (state === "narrow") {
      // The app's largest text size, set on the root as the app sets it.
      const root = "document.documentElement.style.fontSize";
      const usual = await inFrame(`[${root}, ${root} = "20px"][0]`);
      await inFrame("__look.still()");
      const large = "narrow, largest text";
      for (const { key, text } of await inFrame(`__look.layout(${JSON.stringify(large)})`))
        add(large, key, text);
      await inFrame(`${root} = ${JSON.stringify(usual)}`);
      await inFrame("__look.still()");
    }
    await paint(state);
    if (state !== "wide" && state !== "dark") continue;
    // Each kind of button once under the pointer.
    for (const spot of await inFrame("__look.buttons()")) {
      await page("Input.dispatchMouseEvent", { type: "mouseMoved", x: spot.x, y: spot.y });
      await wait(260);
      await paint(`${state}, under the pointer`, JSON.stringify(spot.box));
    }
    await page("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1, y: 1 });
  }
  await dark(false);
  await size(1440, 900);
  await wait(400);
  // With Tab: the picture must change when a control gets the focus. All of it is compared, since
  // the ring may stand round what holds the control, such as a card with a radio button in it.
  await inFrame("__look.focusStart()");
  const met = new Set();
  for (let i = 0; i < 16; i++) {
    await page("Input.dispatchKeyEvent", {
      type: "keyDown",
      key: "Tab",
      code: "Tab",
      windowsVirtualKeyCode: 9,
    });
    await page("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: "Tab",
      code: "Tab",
      windowsVirtualKeyCode: 9,
    });
    await wait(220);
    const spot = await inFrame("__look.focused()");
    if (spot === "round") break;
    if (!spot || met.has(spot.kind)) continue;
    met.add(spot.kind);
    let changed = 0;
    // A ring may still be on its way on a busy machine: it is missing only when seen so twice.
    for (const patience of [0, 600]) {
      await wait(patience);
      const on = readPng(await capture());
      await inFrame("__look.blur()");
      await wait(220 + patience);
      const off = readPng(await capture());
      await inFrame("__look.refocus()");
      for (let k = 0; k < on.pixels.length; k += on.channels)
        if (
          Math.abs(on.pixels[k] - off.pixels[k]) +
            Math.abs(on.pixels[k + 1] - off.pixels[k + 1]) +
            Math.abs(on.pixels[k + 2] - off.pixels[k + 2]) >
          40
        )
          changed++;
      if (changed >= 12) break;
      await wait(220);
    }
    if (changed < 12)
      add(
        "with Tab",
        `ring ${spot.who}`,
        `${spot.who} looks the same with and without the keyboard's focus. Give it a visible ring: \`:focus-visible { outline: 2px solid; outline-offset: 2px }\`.${plainUrl ? "" : " (\`--ui-focus-ring\` holds the whole line, not a colour: \`outline: var(--ui-focus-ring)\`.)"}`,
      );
  }
  const fields = await inFrame("__look.fields().length");
  let inForm = 0;
  // What a press opens comes last: nothing has to close it again.
  if (dialogScript) {
    try {
      await run(dialogScript);
      await inFrame("__look.still()");
      if (!(await inFrame("__look.dialogOpen()")))
        note = `What was opened was looked at as a part of the page, for it is no dialog. That is right for a record, a step or a view. If it covers the page, make it the kit's \`Dialog\`, or its \`Sheet\` at the side; else Tab goes on behind it.`;
      await save("dialog", 1440, 900);
      for (const { key, text } of await inFrame('__look.layout("dialog")'))
        add("dialog", key, text);
      await designed("dialog", inFrame);
      await paint("dialog");
      inForm = await inFrame("__look.fields().length");
      if (pictures) {
        await size(390, 844);
        await wait(200);
        await inFrame("__look.still()");
        await save("dialog-phone", 390, 844);
        await size(1440, 900);
      }
    } catch (e) {
      noDialog = `${dialogScript} opened none (${e.message.split("\n")[0]})`;
    }
  }
  if (errors.length) add("wide", "error", `The page throws an error: ${errors[0].slice(0, 200)}`);
  await tryTyping(fields);
  if (dialogScript && !noDialog) await tryTyping(inForm, dialogScript);
}

/** How long the fields that are like one tried before may take. */
const REST_MS = 10_000;

/**
 * What is typed must stay as typed, or the page must say why not; and the page must stand it.
 * `known` fields were seen in the first load; `opener` opens the form to type into first.
 */
async function tryTyping(known, opener) {
  if (known === 0) return;
  typing.fields += known;
  let trial;
  let who = "";
  try {
    trial = await open(true);
    if (trial === null) {
      typing.notes.push("The page showed nothing when it was opened once more to type into it.");
      return;
    }
    await trial.seal();
    // Its own saves are refused here; what it leaves on the screen is enough to type into.
    if (script) await trial.run(script).catch(() => {});
    if (opener) await trial.run(opener);
    const { page, inFrame, rest, errors } = trial;
    const fields = await inFrame("__look.fields()");
    typing.fields += Math.max(0, fields.length - known);
    let held = 0;
    let thrown = 0;
    /** The errors there were before the first of the two fields that are blamed. */
    let since = 0;
    /** The page is gone, and still so after a second; a save that only this trial refused excuses it. */
    const emptied = async () => {
      const gone = () => inFrame(`__look.emptied(${errors.length > thrown})`);
      if (!(await gone())) return false;
      await rest(1000);
      return (await gone()) && trial.heldBack() === held;
    };
    const blame = (which) => {
      const error = errors[thrown] ?? errors[since];
      add(
        "typing",
        `emptied ${which}`,
        `${which} empties the whole page as soon as one character is typed, so nothing on it can be used any more. In React this is mostly an event read inside a state update: take \`event.target.value\` before it.${
          error ? ` The error: ${error}`.slice(0, 220) : ""
        }`,
      );
    };
    let until = Infinity;
    let last = [];
    for (const field of fields) {
      if (!field.first) until = Math.min(until, Date.now() + REST_MS);
      if (Date.now() > until) break;
      held = trial.heldBack();
      since = last.length ? thrown : errors.length;
      thrown = errors.length;
      who = field.who;
      // The app keeps the keys until its frame has the focus.
      if (!plainUrl) await trial.evaluate('document.querySelector("iframe").focus()');
      const typed = await inFrame(`__look.typeInto(${field.n})`);
      if (typed) {
        await page("Input.insertText", { text: typed });
        await rest(200);
        if (await inFrame("__look.landed()")) typing.tried++;
        // On a slow machine the field before may only now have had its effect.
        if (await emptied()) return blame([...last.slice(-1), who].join(" or "));
        const problem = await inFrame(`__look.typed(${JSON.stringify(typed)})`);
        if (problem) add("typing", problem.key, problem.text);
      }
      last = [...last.slice(-1), who];
    }
    // A page may fall a moment after the key.
    if (last.length === 0) return;
    await rest(800);
    if (await emptied()) blame(last.join(" or "));
  } catch (e) {
    const left =
      trial && !(await trial.inFrame("typeof __look").catch(() => null))?.match(/object/);
    if (left && who) typing.tried++;
    typing.notes.push(
      left && who
        ? `The page went to another address after typing into ${who}.`
        : `Typing ended early: ${e instanceof Error ? e.message.split("\n")[0] : e}.`,
    );
  } finally {
    // Ended without a farewell: a page that is closed may send what was typed.
    if (trial) await Promise.race([trial.page("Page.crash").catch(() => {}), wait(300)]);
  }
}

const saved = [];
/** What the page itself threw while it was looked at; its trial for typing keeps its own. */
const pageErrors = [];
let note = "";
const typing = { tried: 0, fields: 0, notes: [] };
let noDialog = dialogScript
  ? ""
  : "no --dialog <open.js> was given, a script that opens the app's main form";
let code = 2;
try {
  const ended = await Promise.race([look(), limit(300_000, "late")]);
  if (ended === "late")
    throw new Error("it took more than 5 minutes; the page or the machine is stuck");
  const found = [...problems.values()];
  const name = plainUrl ?? workbenchId;
  const missed = typing.tried < typing.fields || typing.notes.length > 0;
  console.log(
    `Looked at ${name}: ${problems.has("empty") ? "1440 only" : "1440, 390 and 1200×560, largest text, light and dark, under the pointer, with Tab"}. ${
      found.length === 0
        ? missed
          ? "No problem so far, but not every field was tried."
          : "Nothing found in the states it was seen in."
        : `${found.length} to repair:`
    }`,
  );
  found.forEach(({ text, states, all, more }, i) => {
    const [id] = [...all][0].split(" ");
    const others = Math.max(all.size - 1, more);
    console.log(
      `${i + 1}. [${[...states].join("; ")}] ${text}${others > 0 ? ` The same for ${others} more like it.` : ""} [${IDS[id] ?? id}]`,
    );
  });
  for (const says of views) console.log(says);
  for (const { state, looked, waiting, count } of judged)
    console.log(
      waiting
        ? `Design not judged [${state}]: ${waiting}.`
        : `Design [${state}]: ${count || "nothing"} found in this state: ${looked}.`,
    );
  if (note) console.log(note);
  for (const said of typing.notes) console.log(said);
  if (typing.tried < typing.fields)
    console.log(`Typed into ${typing.tried} of ${typing.fields} fields; try the others yourself.`);
  if (noDialog && dialogScript) console.log(`The dialog was not looked at: ${noDialog}.`);
  if (pictures)
    console.log(
      `Pictures, to be opened together: ${saved.join(", ") || "none"}.${[
        "wide",
        "phone",
        "dark",
        "dialog",
      ]
        .filter((name) => !saved.some((file) => path.basename(file) === `${name}.png`))
        .map((name) => ` No ${name}.png${name === "dialog" && noDialog ? `: ${noDialog}` : ""}.`)
        .join("")}`,
    );
  if (!script && !problems.has("empty"))
    console.log(
      "Seen only as it opens. With --do <fill.js> it is filled first: most faults show with real records.",
    );
  code = found.length === 0 ? 0 : 1;
} catch (e) {
  const said = e instanceof Error ? e.message : String(e);
  const own = pageErrors[0] ? ` The page threw an error: ${pageErrors[0].slice(0, 200)}` : "";
  const all = `Not looked at: ${said}${own}`;
  console.error(token ? all.replaceAll(token, "[redacted]") : all);
} finally {
  await browser.close();
}
process.exitCode = code;
