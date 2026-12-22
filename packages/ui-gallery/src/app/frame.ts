/**
 * The framed app's contract with the gallery — pure, so it is unit-tested.
 *
 * A framed app is its own document (`app.html`): its own root for the theme attributes, its own
 * storage, its own router. The gallery drives it through the URL alone:
 *
 *   app.html?route=/chat/s-1&theme=modern&mode=dark&accent=neutral&size=m&latin=theme&cjk=theme&lang=zh
 *
 * Inside the document, an inline script that runs before anything else replaces
 * `localStorage` (and `sessionStorage`) with an in-memory store seeded from those params under
 * the app's own storage keys — the same keys the app's pre-paint boot script and its theme,
 * locale and sidebar state read. So the app boots exactly as it does for a user who chose those
 * preferences, three frames of one page can each show a different theme without fighting over
 * the shared origin storage, and what the app writes (a preference changed in its Settings, a
 * collapsed sidebar) stays in that frame.
 *
 * Two more params serve the screenshot script and the browser checks, and the gallery's own pages
 * set neither: `wallpaper` (with `wallpaperSettings`) seeds a custom background the same way, and
 * `notices=1` raises the notices a conversation can carry, and `as=member` signs the demo account
 * in as a Project member who is no admin. `window=<platform>` frames the app as
 * the desktop shell's main window (the desktop-window surface sets it). `remote=1` seeds a
 * conversation on the demo's connected machine and hands the frame `window.galleryMachine(link)`,
 * which moves that machine's link through the states a conversation on it shows
 * (mock/remote-machine.ts).
 *
 * A page outside the gallery frames the same document with `embeddedFrameSrc`: it names only the
 * theme, the mode and the language, and adds `embed=1`, which makes the app the guest of that
 * page (guest-frame.ts).
 */
import { BACKGROUND_STORAGE_KEYS, THEME_STORAGE_KEYS } from "../../../ui/src/boot";
import { LANG_KEY } from "../../../web/src/state/locale-pref";

/** The public frame tells its host that a visitor has taken control. */
export const DEMO_TAKEN_OVER = "penguin:homepage-demo-taken-over";

/** The frame's document, relative to the gallery's base. */
export const APP_FRAME_PATH = "/app.html";

/**
 * The window the app is framed at: a common laptop viewport, and the narrowest one where the
 * app shows its full sidebar beside a roomy chat column. The page scales it to the column.
 */
export const APP_FRAME = { width: 1280, height: 800 } as const;
/** The phone frame: an iPhone-class viewport, a plain frame with no device art. */
export const PHONE_FRAME = { width: 390, height: 844 } as const;

/**
 * The app's language preference key, read from the app's own `state/locale-pref.ts` (a module
 * with no imports, so the frame script still pulls in nothing else of the app). The theme keys
 * are the package's.
 */
export const APP_LANG_KEY = LANG_KEY;

/** Frame URL param → the app storage key the seeding script writes it to. */
export const SEEDED_KEYS: Readonly<Record<string, string>> = {
  theme: THEME_STORAGE_KEYS.themeId,
  mode: THEME_STORAGE_KEYS.mode,
  accent: THEME_STORAGE_KEYS.accent,
  size: THEME_STORAGE_KEYS.textSize,
  latin: THEME_STORAGE_KEYS.fontLatin,
  cjk: THEME_STORAGE_KEYS.fontCjk,
  lang: APP_LANG_KEY,
};

/**
 * Frame URL param → the custom background's storage key (`boot.ts`), seeded only when the URL
 * names it: `wallpaper=<data URL>`, and optionally `wallpaperSettings=<the settings JSON>`. A
 * frame given an image boots with it exactly as a user's browser that saved one does; the
 * gallery's own pages name neither, so their frames keep the plain page. The image travels in
 * the request line, which a server refuses past 16 KB, so a caller passes a small one.
 */
export const BACKGROUND_SEEDED_KEYS: Readonly<Record<string, string>> = {
  wallpaper: BACKGROUND_STORAGE_KEYS.image,
  wallpaperSettings: BACKGROUND_STORAGE_KEYS.settings,
};

/** The desktop shell's platforms, as its window bridge names them. */
export const WINDOW_PLATFORMS = ["darwin", "win32", "linux"] as const;
export type WindowPlatform = (typeof WINDOW_PLATFORMS)[number];

/** The desktop shell's title band height in CSS px (packages/desktop/src/title-bar.ts). */
const WINDOW_BAND_HEIGHT = 36;

/** What the gallery tells a frame, besides the app route. */
export interface FramePrefs {
  theme: string;
  mode: string;
  accent: string;
  size: string;
  latin: string;
  cjk: string;
  lang: "en" | "zh";
}

export interface FrameTarget {
  /** The app route to open on. */
  route: string;
  /** Start signed out (the login surface). */
  signedOut?: boolean;
  /** What to open once the app is up: Settings (`settings`, `settings.<page>`). */
  open?: string;
  /**
   * Framed by a page other than the gallery (the public landing page), which goes on scrolling
   * around it. Until the reader clicks into the frame, the app takes no focus, scrolls nothing,
   * and hands the wheel to the page (app/main.tsx).
   */
  embedded?: boolean;
  /** Play the self-evolution example in an embedded new conversation. */
  autoplay?: "evolution";
  freshProject?: boolean;
  /**
   * Raise the notices a conversation can carry, which the demo account otherwise keeps down: the
   * initial-password banner across the main column and the context-window notice over the
   * composer (mock/notices.ts).
   */
  notices?: boolean;
  /**
   * Sign the demo account in as a Project member who is no admin, so the surfaces show what a
   * member is offered where an admin acts (asking an admin to install a plugin).
   */
  member?: boolean;
  /**
   * Frame the app as the desktop shell's main window on this platform: the frame is handed a
   * stand-in for the shell's window bridge before the app boots, so the app draws its title band
   * (and, off macOS, its window buttons) as it does in the desktop app. The buttons do nothing.
   */
  window?: WindowPlatform;
  /** Seed a conversation on the connected machine, its link movable from the frame (mock/remote-machine.ts). */
  remote?: boolean;
  /** Company mode on, in the company work mode, with the demo organization (mock/company-demo.ts). */
  company?: boolean;
  /** For a still picture: a demo that plays on a loop plays once and rests on its end. */
  still?: boolean;
}

/** The frame's URL: the document, then the target and the preferences as query params. */
export function appFrameSrc(base: string, prefs: FramePrefs, target: FrameTarget): string {
  const params = new URLSearchParams();
  params.set("route", target.route);
  for (const key of Object.keys(SEEDED_KEYS)) params.set(key, prefs[key as keyof FramePrefs]);
  if (target.signedOut) params.set("auth", "out");
  if (target.open) params.set("open", target.open);
  if (target.embedded) params.set("embed", "1");
  if (target.autoplay) params.set("autoplay", target.autoplay);
  if (target.notices) params.set("notices", "1");
  if (target.member) params.set("as", "member");
  if (target.window) params.set("window", target.window);
  if (target.remote) params.set("remote", "1");
  if (target.company) params.set("company", "1");
  if (target.still) params.set("still", "1");
  return `${base}${APP_FRAME_PATH}?${params.toString()}`;
}

/** The preferences a page outside the gallery sets: the rest stay the app's own defaults. */
export type EmbeddedPrefs = Pick<FramePrefs, "theme" | "mode" | "lang">;

/**
 * The frame's URL for a page outside the gallery (the public landing page), embedded: only the
 * theme, the mode and the language are named, and the seeding script writes only what is named,
 * so the app boots on its own defaults for everything else, as for a first-time user.
 */
export function embeddedFrameSrc(
  base: string,
  prefs: EmbeddedPrefs,
  route: string,
  autoplay?: FrameTarget["autoplay"],
  freshProject = false,
): string {
  const params = new URLSearchParams();
  params.set("route", route);
  params.set("theme", prefs.theme);
  params.set("mode", prefs.mode);
  params.set("lang", prefs.lang);
  params.set("embed", "1");
  if (freshProject) params.set("fresh", "1");
  if (autoplay) params.set("autoplay", autoplay);
  return `${base}${APP_FRAME_PATH}?${params.toString()}`;
}

export interface FrameParams extends FrameTarget {
  lang: "en" | "zh";
}

/** What a frame document reads back from its own URL. An absent route opens the chat. */
export function parseFrameParams(search: string): FrameParams {
  const params = new URLSearchParams(search);
  const route = params.get("route");
  const open = params.get("open");
  const platform = WINDOW_PLATFORMS.find((p) => p === params.get("window"));
  return {
    route: route && route.startsWith("/") ? route : "/chat",
    lang: params.get("lang") === "zh" ? "zh" : "en",
    ...(params.get("auth") === "out" ? { signedOut: true } : {}),
    ...(open ? { open } : {}),
    ...(params.get("embed") === "1" ? { embedded: true } : {}),
    ...(params.get("embed") === "1" &&
    route === "/chat/new" &&
    params.get("autoplay") === "evolution"
      ? { autoplay: "evolution" as const }
      : {}),
    ...(params.get("fresh") === "1" && params.get("embed") === "1" && route === "/chat/new"
      ? { freshProject: true }
      : {}),
    ...(params.get("notices") === "1" ? { notices: true } : {}),
    ...(params.get("as") === "member" ? { member: true } : {}),
    ...(platform !== undefined ? { window: platform } : {}),
    ...(params.get("remote") === "1" ? { remote: true } : {}),
    ...(params.get("company") === "1" ? { company: true } : {}),
    ...(params.get("still") === "1" ? { still: true } : {}),
  };
}

/**
 * The inline script that gives the frame document its own storage, seeded from the URL. A
 * classic, dependency-free IIFE, generated from `SEEDED_KEYS` and `BACKGROUND_SEEDED_KEYS` so the
 * keys can never drift from the app's. It must run before the app's boot script, which reads the
 * same storage. When the URL names a desktop platform it also hands the document the stand-in
 * window bridge (`window.penguinWindow`, the shape `lib/window-bridge.ts` reads), before any of
 * the app's modules look for it.
 */
export function storageSeedScript(): string {
  return (
    "(function(){" +
    "function store(seed){var m=seed;return{" +
    "getItem:function(k){return Object.prototype.hasOwnProperty.call(m,k)?m[k]:null}," +
    "setItem:function(k,v){m[k]=String(v)}," +
    "removeItem:function(k){delete m[k]}," +
    "clear:function(){m={}}," +
    "key:function(i){var ks=Object.keys(m);return i<ks.length?ks[i]:null}," +
    "get length(){return Object.keys(m).length}}}" +
    `var S=${JSON.stringify({ ...SEEDED_KEYS, ...BACKGROUND_SEEDED_KEYS })},` +
    "q=new URLSearchParams(location.search),seed={};" +
    "for(var p in S){var v=q.get(p);if(v)seed[S[p]]=v}" +
    // A company frame opens inside the mode, as a returning user does: the once-per-browser
    // beta toast (company-beta.tsx) has been shown before.
    'if(q.get("company")==="1")seed["penguin.companyBetaNoticeShown"]="1";' +
    `var w=q.get("window");if(${JSON.stringify(WINDOW_PLATFORMS)}.indexOf(w)>=0)` +
    `window.penguinWindow={platform:w,bandHeight:${WINDOW_BAND_HEIGHT},` +
    "isMaximized:function(){return false},onMaximizedChange:function(){return function(){}}," +
    "minimize:function(){},toggleMaximize:function(){},close:function(){}};" +
    'Object.defineProperty(window,"localStorage",{value:store(seed),configurable:true});' +
    'Object.defineProperty(window,"sessionStorage",{value:store({}),configurable:true});' +
    "})()"
  );
}
