import { describe, expect, it } from "vitest";
import {
  APP_WINDOW_OPTIONS,
  appOriginFor,
  childGoneLine,
  classifyWindowOpen,
  closeIsQuit,
  hidesOnClose,
  isAppUrl,
  isExternalScheme,
  isLocalSurfaceUrl,
  parsePortFile,
  putAway,
  showAgain,
  rendererGoneLine,
  rendererReloadDelayMs,
  restartDelayMs,
  urlForLog,
} from "../src/util.js";

describe("parsePortFile", () => {
  it("accepts a port with surrounding whitespace", () => {
    expect(parsePortFile("17365\n")).toBe(17365);
    expect(parsePortFile("  80  ")).toBe(80);
  });
  it("rejects garbage, empty, zero, and out-of-range values", () => {
    expect(parsePortFile("")).toBeNull();
    expect(parsePortFile("abc")).toBeNull();
    expect(parsePortFile("0")).toBeNull();
    expect(parsePortFile("65536")).toBeNull();
    expect(parsePortFile("12 34")).toBeNull();
  });
});

describe("app origin", () => {
  it("builds the localhost origin", () => {
    expect(appOriginFor(7364)).toBe("http://localhost:7364");
  });
});

describe("isAppUrl", () => {
  const origin = "http://localhost:7364";
  it("accepts only the app origin", () => {
    expect(isAppUrl("http://localhost:7364/chat", origin)).toBe(true);
    expect(isAppUrl("http://localhost:7365/", origin)).toBe(false);
    expect(isAppUrl("http://127.0.0.1:7364/preview/x", origin)).toBe(false);
    expect(isAppUrl("https://example.com", origin)).toBe(false);
    expect(isAppUrl("not a url", origin)).toBe(false);
    expect(isAppUrl("http://localhost:7364/", null)).toBe(false);
  });
});

describe("isLocalSurfaceUrl", () => {
  const origin = "http://localhost:7364";
  it("accepts the app origin and its loopback counterpart on the same port", () => {
    // The counterpart is where Workspace previews are served: a preview window must be
    // able to reach it, which the stricter app-origin rule would deny.
    expect(isLocalSurfaceUrl("http://localhost:7364/chat", origin)).toBe(true);
    expect(isLocalSurfaceUrl("http://127.0.0.1:7364/preview/tok/x.html", origin)).toBe(true);
  });
  it("rejects other ports, other hosts, other schemes, and junk", () => {
    expect(isLocalSurfaceUrl("http://127.0.0.1:7365/preview/x", origin)).toBe(false);
    expect(isLocalSurfaceUrl("http://example.com:7364/", origin)).toBe(false);
    expect(isLocalSurfaceUrl("https://localhost:7364/", origin)).toBe(false);
    expect(isLocalSurfaceUrl("not a url", origin)).toBe(false);
    expect(isLocalSurfaceUrl("http://localhost:7364/", null)).toBe(false);
  });
});

describe("putAway", () => {
  function window(fullScreen: boolean) {
    const calls: string[] = [];
    let left: (() => void) | undefined;
    return {
      calls,
      leave: () => left?.(),
      target: {
        isDestroyed: () => false,
        isFullScreen: () => fullScreen,
        setFullScreen: (on: boolean) => calls.push(`full screen ${on}`),
        once: (_event: "leave-full-screen", listener: () => void) => (left = listener),
        hide: () => calls.push("hide"),
      },
    };
  }

  it("takes a window out of full screen on macOS before it hides it", () => {
    const { calls, leave, target } = window(true);
    putAway(target, "darwin");
    // Hidden now, it would leave its Space standing, black.
    expect(calls).toEqual(["full screen false"]);
    leave();
    expect(calls).toEqual(["full screen false", "hide"]);
  });

  it("hides any other window at once", () => {
    for (const [fullScreen, platform] of [
      [false, "darwin"],
      [true, "win32"],
    ] as const) {
      const { calls, target } = window(fullScreen);
      putAway(target, platform);
      expect(calls).toEqual(["hide"]);
    }
  });
});

describe("showAgain", () => {
  function shown(visible: boolean, platform: NodeJS.Platform) {
    const calls: string[] = [];
    const window = {
      isVisible: () => visible,
      show: () => calls.push("show"),
      webContents: { focus: () => calls.push("focus the page") },
    };
    showAgain(window, platform);
    return calls;
  }

  it("gives the page of a hidden window the focus before macOS picks its first link", () => {
    expect(shown(false, "darwin")).toEqual(["focus the page", "show"]);
  });

  it("leaves the focus alone in a window that is on screen, and elsewhere", () => {
    expect(shown(true, "darwin")).toEqual(["show"]);
    expect(shown(false, "win32")).toEqual(["show"]);
  });
});

describe("classifyWindowOpen", () => {
  const origin = "http://localhost:7364";
  /** What a window whose page is the App gets for asking. */
  const asked = (url: string, from: string | null = origin) =>
    classifyWindowOpen(url, from, `${origin}/chat/session-1`);

  it("gives the Workspace preview hand-off a window of the app", () => {
    // It mints the preview token with the session cookie, so the system browser would get a 401.
    expect(
      asked(
        "http://localhost:7364/api/sessions/s-1/files/preview-redirect?path=out%2Fpelican-bike.html",
      ),
    ).toBe("window");
  });

  it("gives a page on the preview host a window of the app", () => {
    expect(asked("http://127.0.0.1:7364/preview/tok.sig/out/pelican-bike.html")).toBe("window");
  });

  it("gives a detached terminal a window of the app", () => {
    // The opener keeps the returned window to put the tab back when it closes.
    expect(asked("http://localhost:7364/terminal?id=t-1")).toBe("window");
  });

  it("has the shell open a conversation's own address, and only that", () => {
    const chat = "/chat/session-2026-12-22-21-04-05-0a1b2c3d";
    expect(asked(`http://localhost:7364${chat}`)).toBe("app");
    for (const url of [
      // A footnote's link inside a reply, and links a reply writes relative to its own address.
      `http://localhost:7364${chat}#user-content-fn-1`,
      `http://localhost:7364${chat}/notes`,
      `http://localhost:7364${chat}.html`,
      "http://localhost:7364/chat/session-notes",
      "http://localhost:7364/chat",
      // The preview host serves Agent-written pages, and sends other paths back to the App.
      `http://127.0.0.1:7364${chat}`,
    ])
      expect(asked(url), url).toBe("deny");
    // The same path anywhere else is somebody else's page.
    for (const url of [
      `https://example.com${chat}`,
      `http://localhost:7365${chat}`,
      `http://localhost.example.com:7364${chat}`,
    ])
      expect(asked(url), url).toBe("external");
    expect(asked(`http://localhost:7364${chat}`, null)).toBe("deny");
  });

  it("has the shell open a new chat and the sidebar's pages, by their exact path", () => {
    for (const path of ["/chat/new", "/agents", "/apps", "/machines", "/plugins"]) {
      expect(asked(`${origin}${path}`), path).toBe("app");
      for (const near of [`${path}/x`, `${path}?tab=tools`, `${path}#x`, `${path}.html`])
        expect(asked(`${origin}${near}`), near).toBe("deny");
      expect(asked(`http://127.0.0.1:7364${path}`), path).toBe("deny");
      expect(asked(`https://example.com${path}`), path).toBe("external");
    }
    // A running app shows a page an Agent wrote; the rest of the App stays in the window it is in.
    for (const path of ["/app/p-1/default_agent/w-1", "/settings/general", "/models"])
      expect(asked(`${origin}${path}`), path).toBe("deny");
  });

  it("opens no page of the App for a preview window, whose page an Agent wrote", () => {
    const preview = "http://127.0.0.1:7364/preview/tok/x.html";
    for (const path of ["/chat/session-2026-12-22-21-04-05-0a1b2c3d", "/agents"])
      expect(classifyWindowOpen(`${origin}${path}`, origin, preview), path).toBe("deny");
  });

  it("refuses a relative chat link resolved onto an SPA route", () => {
    // The reported reply's [pelican-bike.html](pelican-bike.html), as the chat page resolves it:
    // a window here was a second copy of the App, one more per click.
    expect(asked("http://localhost:7364/chat/pelican-bike.html")).toBe("deny");
    expect(asked("http://localhost:7364/")).toBe("deny");
    expect(asked("http://localhost:7364/chat/s-1#user-content-fn-1")).toBe("deny");
  });

  it("refuses near misses of the allowed shapes", () => {
    for (const url of [
      // Other API routes, and the hand-off's path with a segment added or taken away.
      "http://localhost:7364/api/sessions/s-1/files/content?path=a.html",
      "http://localhost:7364/api/sessions/s-1/files/preview-redirect/extra",
      "http://localhost:7364/api/sessions/files/preview-redirect",
      // Dot segments resolve before the path is matched.
      "http://localhost:7364/api/sessions/s-1/files/preview-redirect/../../../../chat",
      "http://localhost:7364/terminal/other",
      // A preview path on the app host, and a non-preview path on the preview host: the
      // preview host 302s that back to the App.
      "http://localhost:7364/preview/tok/x.html",
      "http://127.0.0.1:7364/chat/pelican-bike.html",
      "http://127.0.0.1:7364/terminal?id=t-1",
      // The IPv6 loopback on the same port is this instance too, but serves no preview.
      "http://[::1]:7364/preview/tok/x.html",
    ]) {
      expect(asked(url), url).toBe("deny");
    }
  });

  it("sends other sites and other local ports to the system browser", () => {
    expect(asked("https://example.com/docs")).toBe("external");
    expect(asked("mailto:someone@example.com")).toBe("external");
    // A dev server a conversation started lives on its own port.
    expect(asked("http://localhost:3000/")).toBe("external");
    expect(asked("http://127.0.0.1:3000/preview/x")).toBe("external");
    // Another scheme on the same port is not this instance either.
    expect(asked("https://localhost:7364/chat")).toBe("external");
  });

  it("never hands a non-web scheme or junk to the system", () => {
    for (const url of [
      "file:///C:/Windows/System32/calc.exe",
      "javascript:alert(1)",
      "vscode://file/home/user/a.ts",
      "not a url",
    ]) {
      expect(asked(url), url).toBe("deny");
    }
  });

  it("with no origin yet, a non-web scheme is still refused", () => {
    expect(asked("file:///etc/passwd", null)).toBe("deny");
  });

  it("refuses a blank window from every window, the main window included", () => {
    // `window.open()` with no URL, from HTML previewed in the main window's Files panel: its
    // iframe allows popups, and the handler cannot tell that frame from the App. A blank window
    // inherits the opener's origin, so an allowed one would be a hidden window the preview could
    // script for as long as it liked. This classification is the whole rule for the main window
    // too (main-window-open.test.ts pins that it has no exception of its own); the Penguin Go
    // authorization URL comes here as a regular external request instead.
    for (const url of ["about:blank", "about:blank#other", "about:srcdoc"]) {
      expect(asked(url), url).toBe("deny");
    }
    expect(asked("https://platform.example/authorize?flow=f-1")).toBe("external");
  });
});

describe("APP_WINDOW_OPTIONS", () => {
  it("pins every feature a page could use to hide the window it is allowed to open", () => {
    // Electron spreads the page's `window.open` feature string under the override, so a key
    // absent here is one the page decides: `show=no,skipTaskbar=yes` on a /preview/ URL was a
    // hidden, same-origin window — the blank-window gap by another route.
    expect(APP_WINDOW_OPTIONS).toMatchObject({
      show: true,
      skipTaskbar: false,
      opacity: 1,
      transparent: false,
      focusable: true,
      hiddenInMissionControl: false,
      enableLargerThanScreen: false,
    });
  });

  it("restates the size limits, so a page cannot shrink the window to a point", () => {
    // `maxWidth=1,maxHeight=1` would otherwise clamp the 1100×800 the override asks for.
    expect(APP_WINDOW_OPTIONS.minWidth).toBeGreaterThan(0);
    expect(APP_WINDOW_OPTIONS.minHeight).toBeGreaterThan(0);
    expect(APP_WINDOW_OPTIONS.width).toBeGreaterThanOrEqual(APP_WINDOW_OPTIONS.minWidth);
    expect(APP_WINDOW_OPTIONS.height).toBeGreaterThanOrEqual(APP_WINDOW_OPTIONS.minHeight);
    // 0 is Electron's "no maximum" — the default a page's feature would have replaced.
    expect(APP_WINDOW_OPTIONS.maxWidth).toBe(0);
    expect(APP_WINDOW_OPTIONS.maxHeight).toBe(0);
  });
});

describe("isExternalScheme", () => {
  it("accepts web pages and mail links only", () => {
    expect(isExternalScheme("https://example.com")).toBe(true);
    expect(isExternalScheme("http://localhost:3000/")).toBe(true);
    expect(isExternalScheme("mailto:someone@example.com")).toBe(true);
    expect(isExternalScheme("file:///etc/passwd")).toBe(false);
    expect(isExternalScheme("ms-settings:privacy")).toBe(false);
    expect(isExternalScheme("data:text/html,<p>x</p>")).toBe(false);
    expect(isExternalScheme("/relative")).toBe(false);
  });
});

describe("urlForLog", () => {
  it("keeps origin and path, and drops what can carry a token", () => {
    expect(urlForLog("http://localhost:7364/api/auth/claim?token=secret#frag")).toBe(
      "http://localhost:7364/api/auth/claim",
    );
    expect(urlForLog("file:///home/user/secret.txt")).toBe("a file: URL");
    expect(urlForLog("not a url")).toBe("an unparsable URL");
  });
});

describe("restartDelayMs", () => {
  it("doubles from 1s and caps at 8s", () => {
    expect([0, 1, 2, 3, 4].map(restartDelayMs)).toEqual([1000, 2000, 4000, 8000, 8000]);
  });
});

describe("rendererReloadDelayMs", () => {
  it("reloads at once the first time, then backs off to a 30s ceiling", () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7].map(rendererReloadDelayMs)).toEqual([
      0, 1000, 2000, 4000, 8000, 16000, 30000, 30000,
    ]);
  });
});

describe("process-gone log lines", () => {
  it("names the page by origin and path, never its query, with the reason and exit code", () => {
    expect(
      rendererGoneLine({
        type: "webview",
        id: 12,
        url: "https://www.amazon.com/your-orders/orders?token=secret",
        reason: "oom",
        exitCode: -536870904,
      }),
    ).toBe(
      "a renderer is gone: webview 12 https://www.amazon.com/your-orders/orders (oom, exit code -536870904)",
    );
    expect(
      rendererGoneLine({ type: "window", id: 1, url: "", reason: "crashed", exitCode: 11 }),
    ).toBe("a renderer is gone: window 1 (crashed, exit code 11)");
  });

  it("names a child process by its type and service", () => {
    expect(childGoneLine({ type: "GPU", reason: "crashed", exitCode: 139 })).toBe(
      "a child process is gone: GPU (crashed, exit code 139)",
    );
    expect(
      childGoneLine({
        type: "Utility",
        reason: "oom",
        exitCode: 9,
        serviceName: "penguin-server",
        name: "penguin-server",
      }),
    ).toBe("a child process is gone: Utility penguin-server (oom, exit code 9)");
  });
});

describe("closeIsQuit", () => {
  const last = { leaving: false, otherWindows: 0 };

  it("is the last window's, where the app ends with its windows", () => {
    expect(closeIsQuit({ ...last, platform: "win32" })).toBe(true);
    expect(closeIsQuit({ ...last, platform: "linux" })).toBe(true);
    expect(closeIsQuit({ ...last, platform: "linux", otherWindows: 1 })).toBe(false);
    // macOS keeps the app in the Dock.
    expect(closeIsQuit({ ...last, platform: "darwin" })).toBe(false);
  });

  it("is not a second quit while the app is leaving", () => {
    expect(closeIsQuit({ ...last, platform: "win32", leaving: true })).toBe(false);
  });
});

describe("hidesOnClose", () => {
  const state = (over: Partial<Parameters<typeof hidesOnClose>[0]> = {}) => ({
    quitting: false,
    trayShown: true,
    closeToTray: true,
    ...over,
  });

  it("hides the window only while a tray icon can bring it back", () => {
    expect(hidesOnClose(state())).toBe(true);
    expect(hidesOnClose(state({ closeToTray: false }))).toBe(false);
  });

  it("lets the close through when there is no tray icon", () => {
    // The Appearance switch turned it off, or the platform could not host one. A hidden
    // window with nothing to restore it is a running app the user cannot reach: the close
    // has to proceed instead, leaving the app in the Dock on macOS and quitting elsewhere.
    expect(hidesOnClose(state({ trayShown: false }))).toBe(false);
    expect(hidesOnClose(state({ trayShown: false, closeToTray: false }))).toBe(false);
  });

  it("never intercepts the close a quit runs", () => {
    expect(hidesOnClose(state({ quitting: true }))).toBe(false);
  });
});
