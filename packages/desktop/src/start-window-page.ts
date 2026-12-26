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
import { START_STEPS, type StartStep } from "@prismshadow/penguin-server/start-progress";
import type { StartFailureDetail, StartFailureKind } from "./start-failure.js";
import type { TrayLocale } from "./tray-menu.js";
import {
  STAGE_LOOKS,
  START_WINDOW_BODY,
  START_WINDOW_STYLE,
  WINDOW_FAILED_BODY,
  WINDOW_FAILED_STYLE,
} from "./start-window-page.generated.js";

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
  /** From a minute on; `{m}`: whole minutes, `{n}`: the seconds over them. */
  elapsedLong: string;
  slow: string;
  failed: (appName: string) => string;
  stalled: (seconds: number) => string;
  stopped: string;
  exited: string;
  unanswered: string;
  /** What to do when the server gave no reason, after the sentence that says what happened. */
  advice: string;
  /** The same where there is no log to open. */
  adviceNoLog: string;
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
    loading: "Getting ready",
    steps: {
      "check-lock": "Checking your data",
      "migrate-data-root": "Updating your data",
      "sync-harness-image": "Copying program files",
      "load-plugins": "Loading plugins",
      "build-platform": "Preparing Projects and Agents",
      "seed-admin": "Setting up the first Project",
      "build-app": "Almost ready",
    },
    elapsed: "{n} s so far",
    elapsedLong: "{m} min {n} s so far",
    slow: "The first start after an update can take a few minutes.",
    failed: (appName) => `${appName} couldn’t start`,
    stalled: (seconds) => `Nothing has happened for ${seconds} s.`,
    stopped: "It stopped while starting, for this reason:",
    exited: "It stopped before it was ready.",
    unanswered: "It started, but doesn’t answer.",
    advice: " Try again. If it happens again, open the log.",
    adviceNoLog: " Try again.",
    lastStep: "Stopped at",
    output: "Last lines of the log",
    log: "Log file",
    retry: "Retry",
    openLog: "Open log",
    quit: "Quit",
    windowFailed: "This window couldn’t load",
    noAnswer: "PenguinHarness isn’t answering.",
  },
  zh: {
    starting: (appName) => `正在启动 ${appName}…`,
    loading: "正在准备",
    steps: {
      "check-lock": "检查数据",
      "migrate-data-root": "更新数据",
      "sync-harness-image": "复制程序文件",
      "load-plugins": "加载插件",
      "build-platform": "准备 Project 与 Agent",
      "seed-admin": "创建第一个 Project",
      "build-app": "即将就绪",
    },
    elapsed: "已用时 {n} 秒",
    elapsedLong: "已用时 {m} 分 {n} 秒",
    slow: "更新后的首次启动可能需要几分钟。",
    failed: (appName) => `${appName} 未能启动`,
    stalled: (seconds) => `已有 ${seconds} 秒没有任何进展。`,
    stopped: "启动过程中停止了，原因是：",
    exited: "还没准备好就停止了。",
    unanswered: "已经启动，但没有回应。",
    advice: "请重试；如果再次发生，请打开日志。",
    adviceNoLog: "请重试。",
    lastStep: "停在",
    output: "日志的最后几行",
    log: "日志文件",
    retry: "重试",
    openLog: "打开日志",
    quit: "退出",
    windowFailed: "此窗口未能加载",
    noAnswer: "PenguinHarness 没有回应。",
  },
};

/** The starting view's data, as the page renders it. */
export interface StartingView {
  view: "starting";
  heading: string;
  step: string;
  /** Epoch ms the start began; the page counts from it. */
  startedAt: number;
  /** The step's place among the server's, which the bar shows. */
  stage: number;
  /** `{n}`: whole seconds; shown from 10 s. */
  elapsed: string;
  /** From a minute on; `{m}`: whole minutes, `{n}`: the seconds over them. */
  elapsedLong: string;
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
    stage: opts.step === null ? 0 : START_STEPS.indexOf(opts.step),
    startedAt: opts.startedAt,
    elapsed: words.elapsed,
    elapsedLong: words.elapsedLong,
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
  const reason = kind === "exited" ? detail.reason : null;
  const happened =
    kind === "stalled"
      ? words.stalled(Math.round((detail.silentMs ?? 0) / 1000))
      : kind === "unanswered"
        ? words.unanswered
        : reason !== null
          ? words.stopped
          : words.exited;
  return {
    view: "failed",
    heading: words.failed(opts.appName),
    summary:
      reason !== null
        ? happened
        : happened + (opts.logFile === null ? words.adviceNoLog : words.advice),
    reason,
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

/* The page's own script: render(view) fills the words in, as text, and moves the bar; a timer keeps
 * the starting view's elapsed time and its slow-start line current. failedHeight(width) is the height
 * a failure needs in a window of that width. A stage of the bar is dressed as
 * the kit draws it finished, under way or still to come (STAGE_LOOKS), so nothing of its look is
 * written here. */
const SCRIPT = `
(() => {
  const $ = (id) => document.getElementById(id);
  const say = (id, text) => { $(id).textContent = text ?? ""; };
  const looks = $("looks").content.querySelectorAll("[data-slot=staged-progress-stage]");
  const dress = (el, as) => {
    for (const { name, value } of as.attributes) el.setAttribute(name, value);
    if (el.firstElementChild) dress(el.firstElementChild, as.firstElementChild);
  };
  let current = null;
  const tick = () => {
    if (current === null || current.view !== "starting") return;
    const seconds = Math.floor((Date.now() - current.startedAt) / 1000);
    say("elapsed", seconds < 10 ? "" : seconds < 60
      ? current.elapsed.replace("{n}", String(seconds))
      : current.elapsedLong.replace("{m}", String(Math.floor(seconds / 60)))
          .replace("{n}", String(seconds % 60)));
    $("slow-row").hidden = seconds < 30;
  };
  setInterval(tick, 1000);
  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-command]");
    if (button) location.href = "${COMMAND_SCHEME}" + button.dataset.command;
  });
  const toLastLine = () => { $("f-output").scrollTop = $("f-output").scrollHeight; };
  window.render = (view) => {
    current = view;
    $("starting").hidden = view.view !== "starting";
    $("failed").hidden = view.view !== "failed";
    if (view.view === "starting") {
      say("heading", view.heading);
      say("step", view.step);
      say("slow", view.slow);
      say("slow-log", view.openLog);
      say("slow-quit", view.quit);
      [...$("bar").children].forEach((stage, i) =>
        dress(stage, looks[i < view.stage ? 0 : i === view.stage ? 1 : 2]));
      tick();
      return;
    }
    say("f-heading", view.heading);
    say("f-summary", view.summary);
    say("f-reason", view.reason);
    $("f-reason").hidden = view.reason === null;
    say("f-step-label", view.lastStepLabel);
    say("f-step", view.lastStep);
    $("f-step-row").hidden = view.lastStep === null;
    say("f-log-label", view.logLabel);
    say("f-log", view.logFile);
    $("f-log-row").hidden = $("f-open-log").hidden = view.logFile === null;
    say("f-output-label", view.outputLabel);
    $("f-output").firstElementChild.textContent = view.output.join("\\n");
    $("f-output-block").hidden = view.output.length === 0;
    say("f-retry", view.retry);
    say("f-open-log", view.openLog);
    say("f-quit", view.quit);
    toLastLine();
  };
  window.failedHeight = (width) => {
    const box = $("failed").firstElementChild;
    box.style.width = width + "px";
    box.style.height = "auto";
    const height = box.offsetHeight;
    box.style.width = box.style.height = "";
    // Laid out in full, the log lost its place.
    toLastLine();
    return height;
  };
})();
`;

/** The document around a page's body: Frost, light or dark as the shell or the system says. */
function documentOf(opts: {
  locale: TrayLocale;
  csp: string;
  style: string;
  body: string;
}): string {
  return `<!doctype html>
<html class="h-full" lang="${opts.locale === "zh" ? "zh-CN" : "en"}" data-theme="modern" data-theme-base="modern">
<head>
<meta charset="utf-8">
<meta name="color-scheme" content="light dark">
<meta http-equiv="Content-Security-Policy" content="${opts.csp}">
<style>${opts.style}</style>
</head>
<body class="style-penguin h-full cursor-default select-none">${opts.body}</body>
</html>`;
}

/** The page, as a whole document. `iconDataUrl` is the app icon as a data: URL, when there is one. */
export function startWindowHtml(opts: { locale: TrayLocale; iconDataUrl: string | null }): string {
  const icon =
    opts.iconDataUrl !== null && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(opts.iconDataUrl)
      ? opts.iconDataUrl
      : null;
  const body = START_WINDOW_BODY.replace(/<img id="icon"[^>]*>/, (img) =>
    icon === null ? "" : img.replace("<img", `<img src="${icon}"`),
  );
  return documentOf({
    locale: opts.locale,
    csp: "default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'",
    style: START_WINDOW_STYLE,
    body: `${body}<template id="looks">${STAGE_LOOKS}</template><script>${SCRIPT}</script>`,
  });
}

/** A page of the shell's own as an address a window loads. */
export function htmlUrl(html: string): string {
  return `data:text/html;base64,${Buffer.from(html).toString("base64")}`;
}

/** The page of an app window whose own did not load; `retryUrl` is the app's address. */
export function windowFailedHtml(opts: { locale: TrayLocale; retryUrl: string }): string {
  const words = WORDS[opts.locale];
  const escaped = (text: string) =>
    text.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
  const say: Record<string, string> = {
    title: words.windowFailed,
    text: words.noAnswer,
    retry: words.retry,
    href: opts.retryUrl,
  };
  return documentOf({
    locale: opts.locale,
    csp: "default-src 'none'; style-src 'unsafe-inline'",
    // A window of the app has no title bar of the system's: this page moves it.
    style: `${WINDOW_FAILED_STYLE}
body{-webkit-app-region:drag}a{-webkit-app-region:no-drag}`,
    body: WINDOW_FAILED_BODY.replace(/\{\{(\w+)\}\}/g, (_, name: string) => escaped(say[name]!)),
  });
}
