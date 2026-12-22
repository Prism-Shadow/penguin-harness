/**
 * The start window's page and words — pure, no Electron (unit-tested); start-window.ts shows it.
 *
 * The window stands in for the main window while the server this shell started is getting ready,
 * and it is where a start that failed is explained. Two views of one page:
 *
 * - starting — the step the server reports (start-progress lines, the server's start-progress.ts)
 *   and, once the start has run 10 s, how long it has taken; after 30 s a line saying a first
 *   start can take minutes, with the log and Quit at hand.
 * - failed — what happened in a sentence, the server's own reason when it gave one, the step it
 *   was on, the last lines it printed, and the log file's path, with Retry, Open log and Quit.
 *
 * The page is a static document (a data: URL) with no Node and no preload. The shell renders a
 * view into it by calling its `render` with the view as JSON, and every string is set as text,
 * never as markup. The buttons are links to `penguin-start:<command>`, which the shell catches
 * on `will-navigate` and cancels: the one way back from a page that has no bridge.
 *
 * A window of the app whose own page did not load shows a page of the same look
 * (`windowFailedHtml`): what happened, and Retry, a plain link to the app.
 *
 * The words are written here rather than read from the Web App's catalogs for the reason the
 * tray menu's are (tray-menu.ts).
 */
import type { StartStep } from "@prismshadow/penguin-server/start-progress";
import type { StartFailureDetail, StartFailureKind } from "./start-failure.js";
import type { TrayLocale } from "./tray-menu.js";

/** What the start window is filled with, before its page and by it: in dark, the app's chrome. */
export const START_FILL = { light: "#ffffff", dark: "#0d0e10" } as const;

export type StartWindowCommand = "retry" | "open-log" | "quit";

const COMMAND_SCHEME = "penguin-start:";

/** The command a navigation of the start window asks for; null for any other URL. */
export function parseStartWindowCommand(url: string): StartWindowCommand | null {
  if (!url.startsWith(COMMAND_SCHEME)) return null;
  const command = url.slice(COMMAND_SCHEME.length).replace(/^\/+/, "").replace(/\/+$/, "");
  return command === "retry" || command === "open-log" || command === "quit" ? command : null;
}

interface StartWords {
  starting: (appName: string) => string;
  /** Before the server has reported a step: it is still loading. */
  loading: string;
  steps: Record<StartStep, string>;
  /** `{n}`: whole seconds. */
  elapsed: string;
  slow: string;
  failed: (appName: string) => string;
  stalled: (seconds: number) => string;
  stopped: string;
  exited: string;
  unanswered: string;
  lastStep: string;
  output: string;
  log: string;
  retry: string;
  openLog: string;
  quit: string;
  windowFailed: string;
  noAnswer: string;
}

const WORDS: Record<TrayLocale, StartWords> = {
  en: {
    starting: (appName) => `Starting ${appName}…`,
    loading: "Starting the server",
    steps: {
      "check-lock": "Checking the data folder",
      "migrate-data-root": "Updating the data folder's layout",
      "sync-harness-image": "Copying the bundled program into the data folder",
      "load-plugins": "Loading plugins",
      "build-platform": "Preparing Projects and Agents",
      "seed-admin": "Setting up the default Project",
      "build-app": "Almost ready",
    },
    elapsed: "{n} s elapsed",
    slow: "The first start after installing or updating can take a few minutes.",
    failed: (appName) => `${appName} couldn't start`,
    stalled: (seconds) => `The server stopped responding: it printed nothing for ${seconds} s.`,
    stopped: "The server stopped while starting:",
    exited: "The server exited before it was ready.",
    unanswered: "The server started but did not respond.",
    lastStep: "Last step",
    output: "Last lines of the server's output",
    log: "Log file",
    retry: "Retry",
    openLog: "Open Log",
    quit: "Quit",
    windowFailed: "This window couldn't load",
    noAnswer: "The server did not respond.",
  },
  zh: {
    starting: (appName) => `正在启动 ${appName}…`,
    loading: "正在启动服务端",
    steps: {
      "check-lock": "检查数据目录",
      "migrate-data-root": "更新数据目录结构",
      "sync-harness-image": "将随附程序复制到数据目录",
      "load-plugins": "加载插件",
      "build-platform": "准备 Project 与 Agent",
      "seed-admin": "初始化默认 Project",
      "build-app": "即将就绪",
    },
    elapsed: "已用时 {n} 秒",
    slow: "安装或更新后的首次启动可能需要几分钟。",
    failed: (appName) => `${appName} 未能启动`,
    stalled: (seconds) => `服务端无响应：已有 ${seconds} 秒没有任何输出。`,
    stopped: "服务端在启动过程中退出：",
    exited: "服务端在就绪前退出。",
    unanswered: "服务端已启动，但没有响应。",
    lastStep: "最后一步",
    output: "服务端输出的最后几行",
    log: "日志文件",
    retry: "重试",
    openLog: "打开日志",
    quit: "退出",
    windowFailed: "此窗口未能加载",
    noAnswer: "服务端没有响应。",
  },
};

/** The starting view's data, as the page renders it. */
export interface StartingView {
  view: "starting";
  heading: string;
  step: string;
  /** Epoch ms the start began; the page counts from it. */
  startedAt: number;
  /** `{n}`: whole seconds; shown from 10 s. */
  elapsed: string;
  /** Shown, with the two actions, from 30 s. */
  slow: string;
  openLog: string;
  quit: string;
}

/** The failed view's data, as the page renders it. */
export interface FailedView {
  view: "failed";
  heading: string;
  summary: string;
  /** The server's own reason, verbatim; null when it gave none. */
  reason: string | null;
  lastStepLabel: string;
  /** The step's words; null when the server reported none. */
  lastStep: string | null;
  outputLabel: string;
  output: string[];
  logLabel: string;
  /** Null when the app has no log file (it could not be written). */
  logFile: string | null;
  retry: string;
  openLog: string;
  quit: string;
}

export type StartWindowView = StartingView | FailedView;

/** The words for a step; the loading line before the first. */
export function startStepLabel(locale: TrayLocale, step: StartStep | null): string {
  return step === null ? WORDS[locale].loading : WORDS[locale].steps[step];
}

export function startingView(opts: {
  locale: TrayLocale;
  appName: string;
  step: StartStep | null;
  startedAt: number;
}): StartingView {
  const words = WORDS[opts.locale];
  return {
    view: "starting",
    heading: words.starting(opts.appName),
    step: startStepLabel(opts.locale, opts.step),
    startedAt: opts.startedAt,
    elapsed: words.elapsed,
    slow: words.slow,
    openLog: words.openLog,
    quit: words.quit,
  };
}

export function failedView(opts: {
  locale: TrayLocale;
  appName: string;
  kind: StartFailureKind;
  detail: StartFailureDetail;
  logFile: string | null;
}): FailedView {
  const words = WORDS[opts.locale];
  const { kind, detail } = opts;
  const summary =
    kind === "stalled"
      ? words.stalled(Math.round((detail.silentMs ?? 0) / 1000))
      : kind === "unanswered"
        ? words.unanswered
        : detail.reason !== null
          ? words.stopped
          : words.exited;
  return {
    view: "failed",
    heading: words.failed(opts.appName),
    summary,
    reason: kind === "exited" ? detail.reason : null,
    lastStepLabel: words.lastStep,
    lastStep: detail.step === null ? null : words.steps[detail.step],
    outputLabel: words.output,
    output: detail.tail,
    logLabel: words.log,
    logFile: opts.logFile,
    retry: words.retry,
    openLog: words.openLog,
    quit: words.quit,
  };
}

const STYLE = `
:root {
  color-scheme: light dark;
  --bg: ${START_FILL.light}; --fg: #1f2328; --muted: #59636e; --line: #d1d9e0; --panel: #f6f8fa;
  --accent: #0969da; --accent-fg: #ffffff; --danger: #d1242f;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: ${START_FILL.dark}; --fg: #f7f7f8; --muted: #b8b9bb; --line: #36373a; --panel: #1e1f21;
    --accent: #4493f8; --accent-fg: ${START_FILL.dark}; --danger: #f85149;
  }
}
* { box-sizing: border-box; }
html, body { margin: 0; height: 100%; }
body {
  background: var(--bg); color: var(--fg);
  font: 13px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, "PingFang SC",
    "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", "Noto Sans SC", sans-serif;
  -webkit-font-smoothing: antialiased; user-select: none; cursor: default;
}
[hidden] { display: none !important; }
#starting, #unloaded { height: 100%; display: flex; flex-direction: column; align-items: center;
  justify-content: center; padding: 24px 32px; text-align: center; }
#starting img { width: 56px; height: 56px; margin-bottom: 14px; }
h1 { font-size: 15px; font-weight: 600; margin: 0; }
.step { color: var(--muted); margin-top: 6px; min-height: 1.5em; }
.bar { position: relative; width: 180px; height: 2px; margin-top: 16px; overflow: hidden;
  background: var(--line); border-radius: 1px; }
.bar::after { content: ""; position: absolute; top: 0; bottom: 0; width: 40%;
  background: var(--accent); border-radius: 1px; animation: slide 1.4s ease-in-out infinite; }
@keyframes slide { from { left: -40%; } to { left: 100%; } }
@media (prefers-reduced-motion: reduce) { .bar::after { animation: none; left: 30%; } }
.elapsed { color: var(--muted); font-size: 12px; margin-top: 10px; min-height: 1.5em;
  font-variant-numeric: tabular-nums; }
.slow { color: var(--muted); font-size: 12px; margin-top: 2px; }
.links { margin-top: 6px; font-size: 12px; }
.links a { color: var(--accent); text-decoration: none; }
.links a:hover { text-decoration: underline; }
.links .sep { color: var(--muted); margin: 0 6px; }
#failed { height: 100%; display: flex; flex-direction: column; padding: 20px 24px 16px; }
#failed h1 { font-size: 15px; }
.summary { margin-top: 6px; }
.reason { margin-top: 6px; color: var(--danger); white-space: pre-wrap; user-select: text;
  cursor: text; overflow-wrap: anywhere; }
.facts { margin-top: 12px; display: grid; grid-template-columns: max-content 1fr; gap: 4px 12px; }
.facts dt { color: var(--muted); }
.facts dd { margin: 0; user-select: text; cursor: text; overflow-wrap: anywhere; }
.label { color: var(--muted); margin-top: 14px; margin-bottom: 6px; }
pre { flex: 1 1 auto; min-height: 60px; margin: 0; padding: 8px 10px; overflow: auto;
  background: var(--panel); border: 1px solid var(--line); border-radius: 6px;
  font: 11.5px/1.5 ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace;
  white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; cursor: text; }
.spacer { flex: 1 1 auto; }
.actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }
.actions a { display: inline-block; padding: 5px 14px; border-radius: 6px; text-decoration: none;
  color: var(--fg); border: 1px solid var(--line); background: transparent; }
.actions a:hover { background: var(--panel); }
.actions a.primary { background: var(--accent); border-color: var(--accent); color: var(--accent-fg); }
.actions a.primary:hover { filter: brightness(1.08); }
/* A window of the app has no title bar of the system's: this page moves it. */
body:has(#unloaded) { -webkit-app-region: drag; }
#unloaded a { -webkit-app-region: no-drag; }
`;

/* The page's own script: render(view) fills the view in, as text; a timer keeps the starting
 * view's elapsed time and its slow-start line current. */
const SCRIPT = `
(() => {
  const $ = (id) => document.getElementById(id);
  let current = null;
  const tick = () => {
    if (current === null || current.view !== "starting") return;
    const seconds = Math.floor((Date.now() - current.startedAt) / 1000);
    $("elapsed").textContent = seconds >= 10 ? current.elapsed.replace("{n}", String(seconds)) : "";
    $("slow-row").hidden = seconds < 30;
  };
  setInterval(tick, 1000);
  window.render = (view) => {
    current = view;
    $("starting").hidden = view.view !== "starting";
    $("failed").hidden = view.view !== "failed";
    if (view.view === "starting") {
      $("heading").textContent = view.heading;
      $("step").textContent = view.step;
      $("slow").textContent = view.slow;
      $("slow-log").textContent = view.openLog;
      $("slow-quit").textContent = view.quit;
      tick();
      return;
    }
    $("f-heading").textContent = view.heading;
    $("f-summary").textContent = view.summary;
    $("f-reason").textContent = view.reason ?? "";
    $("f-reason").hidden = view.reason === null;
    $("f-step-label").textContent = view.lastStepLabel;
    $("f-step").textContent = view.lastStep ?? "";
    $("f-step-label").hidden = $("f-step").hidden = view.lastStep === null;
    $("f-log-label").textContent = view.logLabel;
    $("f-log").textContent = view.logFile ?? "";
    $("f-log-label").hidden = $("f-log").hidden = view.logFile === null;
    $("f-output-label").textContent = view.outputLabel;
    $("f-output").textContent = view.output.join("\\n");
    $("f-output-label").hidden = $("f-output").hidden = view.output.length === 0;
    $("f-spacer").hidden = view.output.length > 0;
    $("f-retry").textContent = view.retry;
    $("f-open-log").textContent = view.openLog;
    $("f-open-log").hidden = view.logFile === null;
    $("f-quit").textContent = view.quit;
    const pre = $("f-output");
    pre.scrollTop = pre.scrollHeight;
  };
})();
`;

/** The page, as a whole document. `iconDataUrl` is the app icon as a data: URL, when there is one. */
export function startWindowHtml(opts: { locale: TrayLocale; iconDataUrl: string | null }): string {
  const icon =
    opts.iconDataUrl !== null && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(opts.iconDataUrl)
      ? `<img alt="" src="${opts.iconDataUrl}">`
      : "";
  return `<!doctype html>
<html lang="${opts.locale === "zh" ? "zh-CN" : "en"}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<style>${STYLE}</style>
</head>
<body>
<main id="starting">
  ${icon}
  <h1 id="heading"></h1>
  <div class="step" id="step"></div>
  <div class="bar" role="progressbar"></div>
  <div class="elapsed" id="elapsed"></div>
  <div id="slow-row" hidden>
    <div class="slow" id="slow"></div>
    <div class="links"><a id="slow-log" href="${COMMAND_SCHEME}open-log"></a><span class="sep">·</span><a id="slow-quit" href="${COMMAND_SCHEME}quit"></a></div>
  </div>
</main>
<main id="failed" hidden>
  <h1 id="f-heading"></h1>
  <div class="summary" id="f-summary"></div>
  <div class="reason" id="f-reason"></div>
  <dl class="facts">
    <dt id="f-step-label"></dt><dd id="f-step"></dd>
    <dt id="f-log-label"></dt><dd id="f-log"></dd>
  </dl>
  <div class="label" id="f-output-label"></div>
  <pre id="f-output"></pre>
  <div class="spacer" id="f-spacer"></div>
  <div class="actions">
    <a id="f-open-log" href="${COMMAND_SCHEME}open-log"></a>
    <a id="f-quit" href="${COMMAND_SCHEME}quit"></a>
    <a id="f-retry" class="primary" href="${COMMAND_SCHEME}retry"></a>
  </div>
</main>
<script>${SCRIPT}</script>
</body>
</html>`;
}

/** A page of the shell's own as an address a window loads. */
export function htmlUrl(html: string): string {
  return `data:text/html;base64,${Buffer.from(html).toString("base64")}`;
}

/** The page of an app window whose own did not load; `retryUrl` is the app's address. */
export function windowFailedHtml(opts: { locale: TrayLocale; retryUrl: string }): string {
  const words = WORDS[opts.locale];
  const href = opts.retryUrl
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;");
  return `<!doctype html>
<html lang="${opts.locale === "zh" ? "zh-CN" : "en"}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${words.windowFailed}</title>
<style>${STYLE}</style>
</head>
<body>
<main id="unloaded">
  <h1>${words.windowFailed}</h1>
  <div class="step">${words.noAnswer}</div>
  <div class="actions"><a class="primary" href="${href}">${words.retry}</a></div>
</main>
</body>
</html>`;
}
