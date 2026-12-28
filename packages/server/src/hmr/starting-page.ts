/**
 * The page a browser gets while this server is still starting (starting.ts): the Web App cannot
 * be served yet, so the page is whole in itself. It follows the look and the language the person
 * chose in the app, asks once a second for the address it stands at, and goes there as soon as
 * the App answers. After 10 s it says how long it has taken; after 30 s, and when the server stops
 * answering, what to do.
 *
 * The words are written here rather than read from the Web App's dictionaries for the reason the
 * desktop start window's are (packages/desktop/src/start-window-page.ts), and follow them.
 */

/** The Web App's own keys in the browser's storage (theme and language). */
const THEME_KEY = "penguin.theme";
const LANG_KEY = "penguin.lang";

/**
 * On every 503 that comes from this server, starting (starting.ts) or running (app.ts): a proxy
 * that reaches nobody may answer with the same status.
 */
export const OWN_503_HEADER = "x-penguin-server";

const WORDS = {
  en: {
    heading: "Starting PenguinHarness…",
    wait: "The page opens by itself in a moment.",
    elapsed: "{n} s so far",
    slow: "The first start after an update can take a few minutes. If it takes longer, quit PenguinHarness and open it again.",
    gone: "PenguinHarness isn’t answering",
    goneWait: "Start it again, and this page goes on by itself.",
  },
  zh: {
    heading: "正在启动 PenguinHarness…",
    wait: "页面稍后会自动打开。",
    elapsed: "已用时 {n} 秒",
    slow: "更新后的首次启动可能需要几分钟。如果一直没好，请退出 PenguinHarness 再重新打开。",
    gone: "PenguinHarness 没有回应",
    goneWait: "请重新启动它，页面会自动继续。",
  },
};

const STYLE = `
:root { color-scheme: light; --bg: oklch(1 0 0); --fg: oklch(0.145 0 0);
  --muted: oklch(0.54 0 0); --line: oklch(0.922 0 0); }
:root.dark { color-scheme: dark; --bg: oklch(0.239 0 0); --fg: oklch(0.985 0 0);
  --muted: oklch(0.785 0 0); --line: oklch(1 0 0 / 0.1); }
* { box-sizing: border-box; }
html, body { margin: 0; height: 100%; }
body { background: var(--bg); color: var(--fg); -webkit-font-smoothing: antialiased;
  font: 14px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, "PingFang SC",
    "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", "Noto Sans SC", sans-serif; }
/* Hung from above, not centred: what comes to stand under the bar moves nothing over it. */
main { display: flex; flex-direction: column; align-items: center; padding: 36vh 32px 24px;
  text-align: center; text-wrap: balance; }
h1 { font-size: 16px; font-weight: 600; margin: 0; }
p { margin: 6px 0 0; color: var(--muted); max-width: 26rem; }
#bar { width: 180px; height: 2px; margin: 18px 0 10px; overflow: hidden; border-radius: 1px;
  background: var(--line); }
#bar::after { content: ""; display: block; width: 40%; height: 100%; border-radius: 1px;
  background: var(--muted); animation: slide 1.4s ease-in-out infinite; }
#bar.still::after { visibility: hidden; }
@keyframes slide { from { transform: translateX(-100%); } to { transform: translateX(250%); } }
@media (prefers-reduced-motion: reduce) {
  #bar::after { animation: none; transform: translateX(75%); }
}
#time { font-variant-numeric: tabular-nums; }
`;

/**
 * Runs in the browser. Any answer but the starting one means that the App is up, except a proxy's
 * word that it reached nobody: reloaded for that, the page would be the proxy's, and stay so.
 * A redirect is such an answer and is not followed (its status reads 0): it may lead to another
 * origin, which a script can't read.
 */
const SCRIPT = `
(() => {
  const read = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
  const root = document.documentElement;
  const theme = read("${THEME_KEY}");
  const system = matchMedia("(prefers-color-scheme: dark)");
  const paint = () => root.classList.toggle("dark",
    theme === "dark" || (theme !== "light" && system.matches));
  paint();
  system.addEventListener("change", paint);
  const lang = read("${LANG_KEY}");
  const zh = lang === "zh" || (lang !== "en" && /^zh\\b/i.test(navigator.language));
  root.lang = zh ? "zh-CN" : "en";
  const words = ${JSON.stringify(WORDS)}[zh ? "zh" : "en"];
  const started = Date.now();
  let unanswered = 0;
  const say = () => {
    const gone = unanswered >= 3;
    const seconds = Math.floor((Date.now() - started) / 1000);
    const put = (id, text) => {
      const el = document.getElementById(id);
      if (el.textContent !== text) el.textContent = text;
    };
    put("heading", gone ? words.gone : words.heading);
    put("wait", gone ? words.goneWait : words.wait);
    put("time", gone || seconds < 10 ? "" : words.elapsed.replace("{n}", String(seconds)));
    put("slow", gone || seconds < 30 ? "" : words.slow);
    document.getElementById("bar").classList.toggle("still", gone);
  };
  const ask = async () => {
    try {
      const res = await fetch(location.href, { cache: "no-store", redirect: "manual" });
      const own503 = res.status === 503 && res.headers.has("${OWN_503_HEADER}");
      if (!own503 && ([502, 503, 504].includes(res.status) || res.status >= 520)) unanswered += 1;
      else if (own503 && res.headers.has("retry-after")) unanswered = 0;
      else return location.reload();
    } catch {
      unanswered += 1;
    }
    say();
    setTimeout(ask, 1000);
  };
  document.addEventListener("DOMContentLoaded", () => {
    say();
    // On its own clock: while the server is busy starting, an answer may take many seconds.
    setInterval(say, 1000);
    setTimeout(ask, 1000);
  });
})();
`;

/** The page, as a whole document. Without scripts it still reloads itself. */
export const STARTING_PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>PenguinHarness</title>
<style>${STYLE}</style>
<script>${SCRIPT}</script>
<noscript><meta http-equiv="refresh" content="2"></noscript>
</head>
<body>
<main role="status">
<h1 id="heading">${WORDS.en.heading}</h1>
<p id="wait">${WORDS.en.wait}</p>
<div id="bar" aria-hidden="true"></div>
<p id="time" aria-live="off"></p>
<p id="slow"></p>
</main>
</body>
</html>
`;
