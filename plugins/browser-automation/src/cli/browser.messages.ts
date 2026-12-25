/**
 * The messages of the browser command, its CLI module's own group: the module hands both
 * languages to the CLI (browser.ts's `browserCliModule`), which adds the invocation's to the
 * bundle the command receives. The host's table does not carry them.
 */
import type { CliHostMessages } from "@prismshadow/penguin-library-cli/messages";
import type {
  BuiltinBrowserCookieSkip,
  BuiltinBrowserImportNote,
} from "@prismshadow/penguin-server/api";

/** The bundle the browser's commands read: the CLI host's, with the browser's own group. */
export type BrowserMessages = CliHostMessages & BrowserText;

export interface BrowserText {
  /** `penguin browser`: the desktop app's built-in browser (commands/browser.ts, browser-output.ts). */
  browser: {
    desc: string;
    statusDesc: string;
    tabsDesc: string;
    openDesc: string;
    switchDesc: string;
    closeDesc: string;
    scanDesc: string;
    execDesc: string;
    clickDesc: string;
    typeDesc: string;
    waitDesc: string;
    screenshotDesc: string;
    cdpDesc: string;
    resizeDesc: string;
    importDesc: string;
    historyDesc: string;
    /** resize's `<w>x<h>`, `--scale` and `--fit`. */
    sizeArg: string;
    scale: string;
    fit: string;
    /** --tab: which tab the command acts on. */
    tab: string;
    urlArg: string;
    newTab: string;
    tabIdArg: string;
    closeTabArg: string;
    textOnly: string;
    /** scan's `--full` and `--within`. */
    full: string;
    within: string;
    maxChars: string;
    scriptArg: string;
    file: string;
    save: string;
    noMonitor: string;
    timeout: string;
    selectorArg: string;
    index: string;
    at: string;
    /** type's second argument: the text, when the first is an element ref (`type @12 <text>`). */
    typeRefArg: string;
    textArg: string;
    selector: string;
    submit: string;
    /** wait's positional element, `--text`, `--gone` and `--timeout`. */
    waitTargetArg: string;
    waitText: string;
    waitGone: string;
    waitTimeout: string;
    /** exec / click / type --accept-dialogs: accept every dialog, not only alerts. */
    acceptDialogs: string;
    output: string;
    fullPage: string;
    methodArg: string;
    params: string;
    list: string;
    from: string;
    cookies: string;
    history: string;
    domain: string;
    queryArg: string;
    count: string;
    /** The labels of the output lines; `line` joins one with its value. */
    label: {
      status: string;
      tab: string;
      tabs: string;
      page: string;
      return: string;
      error: string;
      diff: string;
      transients: string;
      newTabs: string;
      note: string;
      clicked: string;
      /** type: what the field holds when the page changed the text. */
      field: string;
      /** wait: what appeared, or that the condition held. */
      waited: string;
      source: string;
      cookies: string;
      /** Why the skipped cookies stayed behind. */
      skipped: string;
      history: string;
      warning: string;
      screenshot: string;
      dialog: string;
      memory: string;
      backend: string;
      size: string;
      /** status: who operates the Session's pages during its turn. */
      control: string;
    };
    /** `label: value`, in the language's punctuation. */
    line(label: string, value: string): string;
    /** The header naming a tab: `tab 12 · title · url`. */
    tabHead(id: number, title: string, url: string, loading: boolean): string;
    /** The value of `tabs:` when none is open. */
    noTabs(): string;
    /**
     * After a tab's id: the user opened it from a link in the conversation. Commands without a
     * tab id never act on it; leave it alone unless the user asks.
     */
    userPage(): string;
    available(): string;
    unavailable(reason: string): string;
    /**
     * The value of `backend:` on the status line: `builtin` or `chrome` as the API names them, then
     * the user's Chrome when one is paired (its name and the extension's version).
     */
    backendValue(backend: string, extension?: { name: string; version: string }): string;
    /**
     * Why the browser cannot be driven, and what to do: the built-in browser lives in the desktop
     * app, which must be open; the user's own Chrome needs the extension paired, connected and
     * allowed on the server; `module_not_running`: the server runs no browser at all (its plugin's
     * server module is stopped); `server_too_old`: the server predates the browser. Undefined: no
     * server could be reached at all.
     */
    unavailableHint(reason: string | undefined): string;
    /** `not_supported`: what only the built-in browser has (import, history), asked of the user's Chrome. */
    notSupported(): string;
    /**
     * The value of `control:` on the status line while the Session's turn holds the browser: the
     * agent drives it, or the user took control (with what to do then).
     */
    controlValue(control: "agent" | "user"): string;
    /** `user_in_control`: the user took control of the browser; say what is needed and wait. */
    userInControl(): string;
    /**
     * The value of `memory:`: what the browser's pages hold together and how many tabs, then this
     * computer's free and total memory when the server reports them.
     */
    memoryLine(total: string, tabs: number, system?: { free: string; total: string }): string;
    /** The `warning:` a load warning adds (the server's codes): what is wrong, and how an agent eases it. */
    loadWarning(warnings: readonly string[]): string;
    closed(tab: string): string;
    closedActive(): string;
    /** The value of `page:` when the page navigated or reloaded during the call. */
    reloaded(): string;
    /**
     * The line under a viewport scan: how many interactive elements lie above and below the
     * viewport, and how to reach them. Only called when one of the counts is not 0.
     */
    offscreen(above: number, below: number): string;
    elementsChanged(count: number): string;
    clickedAt(tag: string | undefined, text: string | undefined, x: number, y: number): string;
    /** The value of `field:` when the page reformatted or cut what was typed; no value for a password field. */
    fieldChanged(value: string | undefined): string;
    /** The value of `waited:`: the element that appeared (or none, for a text or a disappearance) and after how long. */
    waitedFor(matched: { tag: string; text: string } | undefined, seconds: number): string;
    /** The value of `dialog:`: the dialog and how the call answered it (a dismissal says how to accept). */
    dialogAnswered(type: string, message: string, accepted: boolean): string;
    /** Appended to a `return:` value cut at the display limit. */
    truncatedSave(): string;
    /** Appended to a `cdp` result cut at the display limit. */
    truncatedJson(): string;
    /** Appended to the start of a value `--save` wrote to a file. */
    savedTo(path: string): string;
    screenshotSaved(path: string, size: string, kilobytes: number): string;
    /**
     * The value of `size:`: the page's size as it reports it, its pixel ratio, and whether it is
     * fixed (`emulated`: in the user's Chrome, emulated over a window Chrome would not size so) or
     * fits the Browser panel.
     */
    sizeValue(
      width: number,
      height: number,
      scale: number,
      mode: "fixed" | "emulated" | "fit",
    ): string;
    /** The `note:` when the page did not report the size asked for in time. */
    sizeNotTaken(width: number, height: number): string;
    sizeInvalid(value: string): string;
    scaleInvalid(value: string): string;
    /** resize given --fit with a size, or --scale without one. */
    sizeAndFit(): string;
    scaleWithoutSize(): string;
    importData(cookies: boolean, history: boolean): string;
    importCookies(c: { found: number; imported: number; skipped: number; failed: number }): string;
    importHistory(h: { found: number; imported: number }): string;
    /** The value of `skipped:`: every reason with its count; `browser` is the source's. */
    importSkips(skips: readonly BuiltinBrowserCookieSkip[], browser: string): string;
    /** One of the import's notes, as a `warning:` line's value. */
    importNote(note: BuiltinBrowserImportNote, browser: string): string;
    noSources(): string;
    noHistory(): string;
    /** A history line's visit count, the order the lines come in. */
    visits(count: number): string;
    colId(): string;
    colTitle(): string;
    colUrl(): string;
    colBrowser(): string;
    colProfile(): string;
    colData(): string;
    /** The one error line: `error: <code>: <message>`. */
    errorLine(code: string, message: string): string;
    tabInvalid(value: string): string;
    positiveInt(flag: string, value: string): string;
    indexInvalid(value: string): string;
    atInvalid(value: string): string;
    clickTarget(): string;
    waitTarget(): string;
    /** type with two arguments whose first is not an element ref, or with --selector as well. */
    typeTarget(): string;
    /** scan with both --full and --within. */
    scanScope(): string;
    newTabWithTab(): string;
    paramsInvalid(): string;
    methodInvalid(value: string): string;
    scriptSources(): string;
    scriptMissing(): string;
    scriptEmpty(): string;
    fileUnreadable(path: string, detail: string): string;
    fileUnwritable(path: string, detail: string): string;
    importMode(): string;
    sourceNotFound(from: string, known: string[]): string;
    sourceAmbiguous(from: string, ids: string[]): string;
  };
}

/** The English half of this contribution's messages. */
export const browserEn: BrowserText = {
  browser: {
    desc: "The agent browser: read pages, run JavaScript, click and type, import sign-ins",
    statusDesc: "Whether the agent browser is available, which backend it is, and its tabs",
    tabsDesc: "List the open tabs (* marks the active one)",
    openDesc:
      "Open a URL in the active tab (in a new one when none is open), or in a new tab with --new-tab",
    switchDesc: "Make a tab the active one",
    closeDesc: "Close a tab (default: the active one)",
    scanDesc:
      "Read what is in the viewport as simplified HTML (or plain text with --text), after the tab list, each interactive element marked with a ref ([@12]) that click, type and wait take; --full reads the whole page, --within one element",
    execDesc:
      "Run JavaScript in the page; prints its return value, the elements that changed, transient messages and new tabs",
    clickDesc:
      "Click an element by its ref from the scan (@12) or a CSS selector, or a point with --at: the pointer moves there and clicks with trusted mouse events, once the element is visible, enabled and not covered",
    typeDesc:
      "Type text into an element (type @12 <text>, or --selector), or into the focused one, optionally pressing Enter afterwards; reports when the field does not hold what was typed",
    waitDesc:
      "Wait until an element (a ref like @12, or a CSS selector) is visible, a text is on the page (--text), or an element is gone (--gone)",
    screenshotDesc: "Save a PNG screenshot of the tab",
    cdpDesc: "Send a raw Chrome DevTools Protocol command to the tab",
    resizeDesc:
      "Give the tab a fixed page size (the page really is that size; the Browser panel scales it to fit), fit it to the panel again with --fit, or print its size with neither",
    importDesc:
      "Import cookies (sign-ins) and history from a browser installed on this machine (neither flag: both)",
    historyDesc: "Search the built-in browser's history (most visited first, then most recent)",
    sizeArg: "Page size as <width>x<height> in CSS pixels, 200 to 4096 each, e.g. 1200x660",
    scale:
      "Device pixel ratio from 1 to 4: a screenshot is width × ratio pixels wide (default: the screen's)",
    fit: "Fit the page to the Browser panel again",
    tab: 'Tab id, or "active" (default)',
    urlArg: "URL to open; https:// is added to a bare host",
    newTab: "Open it in a new tab",
    tabIdArg: "Tab id",
    closeTabArg: 'Tab id, or "active" (default)',
    textOnly: "Plain text instead of simplified HTML (fewer tokens)",
    full: "Read the whole page, not only the viewport (long lists are folded)",
    within: "Read only this element and what it contains: its ref (@12) or a CSS selector",
    maxChars:
      "Longest body to return, in characters (default 12000 for the viewport, 35000 with --full or --within; a third of it with --text)",
    scriptArg:
      'JavaScript, run as the body of an async function: end with `return <value>`. "-" reads it from stdin',
    file: "Read the script from this file",
    save: "Write the whole return value to this file and print only its start",
    noMonitor: "Skip change tracking: faster, for scripts that only read",
    timeout: "Script time limit: 30s, 2m or bare seconds (default 15s)",
    selectorArg: "The element to click: its ref from the scan (@12) or a CSS selector",
    index: "Which match of the selector to click, from 0 (default 0)",
    at: "Click this viewport point instead, as x,y in CSS pixels",
    typeRefArg: "The text to type, when the first argument is the element's ref",
    textArg:
      "Text to type; or the element to type into, as its ref from the scan (@12), with the text after it",
    selector: "Type into this element (a CSS selector, or a ref like @12)",
    submit: "Press Enter afterwards",
    waitTargetArg: "The element to wait for: its ref from the scan (@12) or a CSS selector",
    waitText: "Wait for this text to show on the page instead",
    waitGone: "Wait for this element (a ref like @12, or a CSS selector) to be gone (or hidden)",
    waitTimeout: "How long to wait: 30s, 2m or bare seconds (default 10s, at most 120s)",
    acceptDialogs:
      "Accept the page's confirm, prompt and leave-page dialogs too (alerts always are; without this the others are dismissed)",
    output: "PNG file to write (default: screenshot-<time>.png in the working directory)",
    fullPage: "Capture the whole page, not only the viewport",
    methodArg: "CDP method, e.g. DOM.getDocument",
    params: "The method's parameters as a JSON object",
    list: "List the browser profiles on this machine",
    from: "Profile to import from: a source id from --list, or a browser (chrome, edge, firefox…) for its Default profile",
    cookies: "Import cookies and sign-ins",
    history: "Import history",
    domain: "Only the cookies of this site and its subdomains (repeatable, or comma-separated)",
    queryArg: "Words to find in titles and URLs",
    count: "How many entries (default 20)",
    label: {
      status: "status",
      tab: "tab",
      tabs: "tabs",
      page: "page",
      return: "return",
      error: "error",
      diff: "diff",
      transients: "transients",
      newTabs: "new tabs",
      note: "note",
      clicked: "clicked",
      field: "field",
      waited: "waited",
      source: "source",
      cookies: "cookies",
      skipped: "skipped",
      history: "history",
      warning: "warning",
      screenshot: "screenshot",
      dialog: "dialog",
      memory: "memory",
      backend: "backend",
      size: "size",
      control: "control",
    },
    line: (label, value) => `${label}: ${value}`,
    tabHead: (id, title, url, loading) =>
      `tab ${id} · ${title || "(untitled)"} · ${url}${loading ? " · loading" : ""}`,
    noTabs: () => "none",
    userPage: () => "[user]",
    available: () => "available",
    unavailable: (reason) => `unavailable (${reason})`,
    backendValue: (backend, extension) =>
      extension === undefined
        ? backend
        : `${backend} (${extension.name}, extension ${extension.version})`,
    unavailableHint: (reason) => {
      const base =
        "The built-in browser needs the PenguinHarness desktop app, and the app must be open";
      if (reason === "shell_unsupported")
        return `${base}: this desktop app is too old for it, so update the app.`;
      if (reason === "no_window") return `${base}: it has no open window, so open it.`;
      if (reason === "not_desktop") return `${base}: this server is not running inside it.`;
      if (reason === "extension_not_paired")
        return "No Chrome is paired for this user. Ask the user to install the PenguinHarness Browser extension and pair it: Browser panel → Connect your Chrome.";
      if (reason === "extension_disconnected")
        return "The user's Chrome is not connected. Ask the user to open Chrome with the PenguinHarness Browser extension enabled, or to pair it again in the Browser panel.";
      if (reason === "module_not_running")
        return "The agent browser is off on this server: its browser-automation plugin's server module is not running. Ask the user to have an administrator turn it on under Plugins › Module requests.";
      if (reason === "server_too_old")
        return "This server has no agent browser: it predates it. Ask the user to update PenguinHarness on the server.";
      if (reason === "extension_disabled")
        return "An admin has turned off Chrome extension connections on this server, so the user's Chrome cannot be driven.";
      if (reason === "hub_disconnected")
        return "This session runs on a machine: its browser is the one in PenguinHarness on the computer this machine was added from, and that app is not connected to this machine now. Ask the user to keep PenguinHarness open there and this machine connected on its Machines page; do not ask them to pair a Chrome with this machine.";
      return "The browser is driven through a running PenguinHarness server, and none was reached: open the desktop app, or point --server or PENGUIN_API_URL at the server.";
    },
    notSupported: () =>
      "This belongs to the built-in browser; this user's agents drive their own Chrome, which keeps its own sign-ins and history. Ask the user to sign in in the Penguin tab in Chrome instead.",
    controlValue: (control) =>
      control === "agent"
        ? "agent (you)"
        : "user: the user took control of the browser. Say what you need them to do there and wait; do not retry browser commands until they hand control back",
    userInControl: () =>
      "The user took control of the browser. Say in the conversation what you need them to do there, then wait: do not retry; check penguin browser status now and then, or end your reply asking them to hand control back to you.",
    memoryLine: (total, tabs, system) =>
      `${total} across ${tabs} ${tabs === 1 ? "tab" : "tabs"}` +
      (system !== undefined ? ` · this computer: ${system.free} free of ${system.total}` : ""),
    loadWarning: (warnings) => {
      const said = [
        warnings.includes("memory") ? "the browser holds a lot of memory" : "",
        warnings.includes("low_system_memory") ? "this computer is low on memory" : "",
        warnings.includes("many_tabs") ? "many tabs are open" : "",
      ].filter(Boolean);
      const text = said.join(", and ") || "the browser is heavy";
      return `${text.charAt(0).toUpperCase()}${text.slice(1)}. Close the tabs you no longer need (penguin browser close <tab-id>).`;
    },
    closed: (tab) => `Closed tab ${tab}.`,
    closedActive: () => "Closed the active tab.",
    reloaded: () => "reloaded",
    offscreen: (above, below) => {
      const count = (n: number) =>
        n === 1 ? "1 more interactive element" : `${n} more interactive elements`;
      const where = [
        ...(below > 0 ? [`${count(below)} below the viewport`] : []),
        ...(above > 0 ? [`${below > 0 ? `${above}` : count(above)} above`] : []),
      ].join(", ");
      return `… ${where}: scroll to them, or scan --full`;
    },
    elementsChanged: (count) => (count === 1 ? "1 element changed" : `${count} elements changed`),
    clickedAt: (tag, text, x, y) => `${tag ?? "element"}${text ? ` "${text}"` : ""} at ${x},${y}`,
    fieldChanged: (value) =>
      value === undefined
        ? "holds something other than what was typed (the page changed it)"
        : `holds "${value}", not exactly what was typed (the page changed it)`,
    waitedFor: (matched, seconds) =>
      `${matched !== undefined ? `${matched.tag}${matched.text ? ` "${matched.text}"` : ""} after` : "done after"} ${seconds}s`,
    dialogAnswered: (type, message, accepted) =>
      `${type} "${message}" → ${accepted ? "accepted" : "dismissed (rerun with --accept-dialogs to accept)"}`,
    truncatedSave: () => "[truncated — use --save]",
    truncatedJson: () => "[truncated — use --json]",
    savedTo: (path) => `[saved to ${path}]`,
    screenshotSaved: (path, size, kilobytes) => `${path} (${size}, ${kilobytes} KB)`,
    sizeValue: (width, height, scale, mode) =>
      `${width}x${height} · ${scale}x pixels · ` +
      (mode === "fit"
        ? "fits the Browser panel"
        : mode === "emulated"
          ? "fixed, emulated (Chrome would not size its window to it: actions and screenshots see it, the window does not)"
          : "fixed"),
    sizeNotTaken: (width, height) =>
      `The page did not report ${width}x${height} in time; the size stays set for the tab. Run penguin browser resize to read it again.`,
    sizeInvalid: (value) =>
      `The page size is <width>x<height> in CSS pixels, 200 to 4096 each (e.g. 1200x660), not '${value}'.`,
    scaleInvalid: (value) => `--scale is a device pixel ratio from 1 to 4, not '${value}'.`,
    sizeAndFit: () => "Give a page size or --fit, not both.",
    scaleWithoutSize: () => "--scale goes with a page size, e.g. resize 1200x660 --scale 2.",
    importData: (cookies, history) =>
      [cookies ? "cookies" : "", history ? "history" : ""].filter(Boolean).join(", ") || "-",
    importCookies: (c) =>
      `${c.imported} imported, ${c.skipped} skipped, ${c.failed} failed (${c.found} found)`,
    importHistory: (h) => `${h.imported} imported (${h.found} found)`,
    importSkips: (skips, browser) =>
      skips
        .map(({ reason, count: n }) => {
          switch (reason) {
            case "app_bound":
              return `${n} protected by ${browser}'s app-bound encryption (only ${browser} itself can read them: import them through the connected Chrome extension, or sign in inside the Browser panel)`;
            case "dpapi":
              return `${n} whose key Windows would not unlock`;
            case "keychain":
              return `${n} whose key the macOS Keychain did not release (allow the access when macOS asks, then import again)`;
            case "keyring":
              return `${n} whose key the desktop keyring could not provide`;
            case "undecryptable":
              return `${n} that could not be decrypted`;
            case "partitioned":
              return `${n} kept for one site or container only`;
            case "expired":
              return `${n} expired`;
          }
        })
        .join("; "),
    importNote: (note, browser) => {
      switch (note.code) {
        case "no_cookie_store":
          return "This profile has no cookie store.";
        case "no_history":
          return "This source has no history to import.";
        case "store_busy":
          return `${browser} is holding its ${note.store === "cookies" ? "cookie store" : "history"} open; close ${browser} and import again.`;
        case "store_unreadable":
          return `The ${note.store === "cookies" ? "cookie store" : "history"} of ${browser} could not be read.`;
        case "cookies_not_set":
          return `${note.count} cookies could not be set in the browser${note.errors.length > 0 ? `: ${note.errors.join("; ")}` : "."}`;
      }
    },
    noSources: () => "No browser profiles to import from were found on this machine.",
    noHistory: () => "No history matches.",
    visits: (count) => (count === 1 ? "1 visit" : `${count} visits`),
    colId: () => "ID",
    colTitle: () => "TITLE",
    colUrl: () => "URL",
    colBrowser: () => "BROWSER",
    colProfile: () => "PROFILE",
    colData: () => "DATA",
    errorLine: (code, message) => `error: ${code}: ${message}`,
    tabInvalid: (value) => `A tab is a tab id or "active", not "${value}".`,
    positiveInt: (flag, value) => `${flag} takes a positive whole number, not "${value}".`,
    indexInvalid: (value) => `--index takes a whole number from 0, not "${value}".`,
    atInvalid: (value) => `--at takes x,y in CSS pixels (e.g. --at 120,340), not "${value}".`,
    clickTarget: () => "Give either a ref or a selector (with --index), or --at x,y.",
    waitTarget: () =>
      "Give one of: a ref or a selector (with --index), --text <text>, or --gone <ref|selector>.",
    typeTarget: () =>
      "With two arguments the first is an element ref from the scan (type @12 <text>); name a CSS selector with --selector instead, not both.",
    scanScope: () => "--within reads one element and --full the whole page: give one of them.",
    newTabWithTab: () => "--new-tab opens a new tab, so it takes no --tab.",
    paramsInvalid: () => "--params must be a JSON object.",
    methodInvalid: (value) =>
      `"${value}" is not a CDP method: write Domain.method, e.g. DOM.getDocument.`,
    scriptSources: () => "Give the script one way only: as an argument, with --file, or on stdin.",
    scriptMissing: () =>
      "No script: pass it as an argument, with --file, or on stdin (penguin browser exec <<'EOF' … EOF).",
    scriptEmpty: () => "The script is empty.",
    fileUnreadable: (path, detail) => `Cannot read ${path}: ${detail}`,
    fileUnwritable: (path, detail) => `Cannot write ${path}: ${detail}`,
    importMode: () =>
      "Use --list to see the browser profiles, or --from <source-id|browser> to import from one.",
    sourceNotFound: (from, known) =>
      `No browser profile matches "${from}"${known.length > 0 ? ` (this machine has: ${known.join(", ")})` : ""}; see penguin browser import --list.`,
    sourceAmbiguous: (from, ids) =>
      `${from} has several profiles and none is Default: ${ids.join(", ")}. Pass one with --from.`,
  },
};

/** The Chinese half of this contribution's messages. */
export const browserZh: BrowserText = {
  browser: {
    desc: "Agent 浏览器：读取页面、运行 JavaScript、点击与输入、导入登录状态",
    statusDesc: "Agent 浏览器是否可用、使用哪种后端，以及它的标签页",
    tabsDesc: "列出打开的标签页（* 标出当前标签页）",
    openDesc: "在当前标签页打开 URL（没有标签页时新开一个）；--new-tab 则在新标签页打开",
    switchDesc: "把一个标签页设为当前标签页",
    closeDesc: "关闭标签页（缺省为当前标签页）",
    scanDesc:
      "读取视口内的内容：先列标签页，再输出简化后的 HTML（--text 时为纯文本），每个可交互元素标有引用（[@12]），供 click、type、wait 使用；--full 读取整页，--within 只读取一个元素",
    execDesc: "在页面中运行 JavaScript；输出返回值、发生变化的元素、瞬时提示与新开的标签页",
    clickDesc:
      "点击一个元素（scan 给出的引用如 @12，或 CSS 选择器），或用 --at 点击一个坐标：待元素可见、可用且未被遮挡后，指针移动过去，用可信的鼠标事件点击",
    typeDesc:
      "向一个元素（type @12 <文字>，或 --selector）或当前聚焦的元素输入文字，可随后按下回车；输入框里的内容与所输入的不一致时会报告",
    waitDesc:
      "等待某个元素（引用如 @12，或 CSS 选择器）出现并可见、页面上出现一段文字（--text），或某个元素消失（--gone）",
    screenshotDesc: "把标签页截图保存为 PNG",
    cdpDesc: "向标签页发送一条原始的 Chrome DevTools Protocol 命令",
    resizeDesc:
      "给标签页固定页面尺寸（页面真的就是这个尺寸，浏览器面板按比例缩小显示）；--fit 恢复为适应面板；两者都不给时显示当前尺寸",
    importDesc: "从本机安装的浏览器导入 Cookie（登录状态）与历史记录（两个开关都不给时两者都导入）",
    historyDesc: "搜索内置浏览器的历史记录（访问次数多的在前，次数相同时较近的在前）",
    sizeArg: "页面尺寸，写作 <宽>x<高>，单位为 CSS 像素，各为 200 到 4096，例如 1200x660",
    scale: "设备像素比，1 到 4：截图宽度为页面宽度乘以它（缺省为屏幕的像素比）",
    fit: "恢复为适应浏览器面板",
    tab: "标签页 id，或 active（缺省）",
    urlArg: "要打开的 URL；只写主机名时自动补上 https://",
    newTab: "在新标签页中打开",
    tabIdArg: "标签页 id",
    closeTabArg: "标签页 id，或 active（缺省）",
    textOnly: "输出纯文本而非简化 HTML（更省 Token）",
    full: "读取整个页面，而不只是视口（长列表会被折叠）",
    within: "只读取这个元素及其内容：它的引用（@12）或 CSS 选择器",
    maxChars:
      "正文最多返回多少个字符（视口缺省 12000，--full 或 --within 时缺省 35000；加 --text 时取其三分之一）",
    scriptArg:
      "JavaScript，作为一个 async 函数的函数体运行：以 `return <值>` 结尾；写 - 则从 stdin 读取",
    file: "从这个文件读取脚本",
    save: "把完整返回值写入这个文件，终端只显示开头部分",
    noMonitor: "不追踪页面变化：更快，适用于只读取不改动的脚本",
    timeout: "脚本时限：30s、2m 或纯数字秒数（缺省 15s）",
    selectorArg: "要点击的元素：scan 给出的引用（@12）或 CSS 选择器",
    index: "点击选择器的第几个匹配，从 0 开始（缺省 0）",
    at: "改为点击视口中的这个坐标，格式为 x,y（CSS 像素）",
    typeRefArg: "第一个参数为元素引用时，这里是要输入的文字",
    textArg: "要输入的文字；或要输入文字的元素（scan 给出的引用，如 @12），文字跟在其后",
    selector: "向这个元素输入（CSS 选择器，或引用如 @12）",
    submit: "输入后按下回车",
    waitTargetArg: "要等待的元素：scan 给出的引用（@12）或 CSS 选择器",
    waitText: "改为等待页面上出现这段文字",
    waitGone: "等待这个元素（引用如 @12，或 CSS 选择器）消失（或隐藏）",
    waitTimeout: "最多等多久：30s、2m 或纯数字秒数（缺省 10s，最长 120s）",
    acceptDialogs:
      "同时接受页面的确认、输入和离开页面对话框（提示框总会接受；不加此选项时其余一律拒绝）",
    output: "要写入的 PNG 文件（缺省为工作目录下的 screenshot-<时间>.png）",
    fullPage: "截取整个页面，而不只是视口",
    methodArg: "CDP 方法，例如 DOM.getDocument",
    params: "方法参数，一个 JSON 对象",
    list: "列出本机的浏览器个人资料",
    from: "从哪个个人资料导入：--list 列出的来源 id，或浏览器名（chrome、edge、firefox……）以使用它的 Default 个人资料",
    cookies: "导入 Cookie 与登录状态",
    history: "导入历史记录",
    domain: "只导入这个网站及其子域名的 Cookie（可重复给出，也可用逗号分隔）",
    queryArg: "要在标题和 URL 中查找的词",
    count: "显示多少条（缺省 20）",
    label: {
      status: "状态",
      tab: "标签页",
      tabs: "标签页列表",
      page: "页面",
      return: "返回值",
      error: "错误",
      diff: "变化",
      transients: "瞬时提示",
      newTabs: "新标签页",
      note: "提示",
      clicked: "已点击",
      field: "输入框",
      waited: "已等到",
      source: "来源",
      cookies: "Cookie",
      skipped: "跳过",
      history: "历史记录",
      warning: "警告",
      screenshot: "截图",
      dialog: "对话框",
      memory: "内存",
      backend: "后端",
      size: "尺寸",
      control: "操作权",
    },
    line: (label, value) => `${label}：${value}`,
    tabHead: (id, title, url, loading) =>
      `标签页 ${id} · ${title || "（无标题）"} · ${url}${loading ? " · 加载中" : ""}`,
    noTabs: () => "无",
    userPage: () => "[用户]",
    available: () => "可用",
    unavailable: (reason) => `不可用（${reason}）`,
    backendValue: (backend, extension) =>
      extension === undefined
        ? backend
        : `${backend}（${extension.name}，扩展 ${extension.version}）`,
    unavailableHint: (reason) => {
      const base = "内置浏览器需要 PenguinHarness 桌面应用，且应用必须处于打开状态";
      if (reason === "shell_unsupported") return `${base}：当前桌面应用版本过旧，请更新应用。`;
      if (reason === "no_window") return `${base}：应用当前没有打开的窗口，请打开它。`;
      if (reason === "not_desktop") return `${base}：当前服务器不是在桌面应用中运行的。`;
      if (reason === "extension_not_paired")
        return "该用户还没有配对 Chrome。请用户安装 PenguinHarness Browser 扩展并完成配对：浏览器面板 →「连接你的 Chrome…」。";
      if (reason === "extension_disconnected")
        return "该用户的 Chrome 未连接。请用户打开装有 PenguinHarness Browser 扩展的 Chrome 并确认扩展已启用，或在浏览器面板中重新配对。";
      if (reason === "module_not_running")
        return "本服务器上的 Agent 浏览器已关闭：browser-automation 插件的服务端模块没有运行。请用户让管理员在「插件市场 › 模块请求」中启用它。";
      if (reason === "server_too_old")
        return "该服务器没有 Agent 浏览器：它的版本早于这项功能。请用户更新服务器上的 PenguinHarness。";
      if (reason === "extension_disabled")
        return "管理员已在本服务器上关闭 Chrome 扩展连接，无法驱动该用户的 Chrome。";
      if (reason === "hub_disconnected")
        return "此会话运行在一台机器上：它的浏览器在添加这台机器的那台电脑的 PenguinHarness 里，而那里的应用现在没有连到这台机器。请用户在那里打开 PenguinHarness，并在「机器管理」中保持这台机器连接；不要请用户把 Chrome 配对到这台机器。";
      return "浏览器要经由正在运行的 PenguinHarness 服务器驱动，但没有连上任何服务器：请打开桌面应用，或用 --server 或 PENGUIN_API_URL 指向该服务器。";
    },
    notSupported: () =>
      "这项功能只属于内置浏览器；该用户的 Agent 驱动的是用户自己的 Chrome，它自己保存登录状态和历史记录。需要登录时，请用户在 Chrome 的 Penguin 标签页中自行登录。",
    controlValue: (control) =>
      control === "agent"
        ? "Agent（你）"
        : "用户：用户接管了浏览器。请说明需要用户在那里做什么，然后等待；在用户交还操作权之前，不要重试浏览器命令",
    userInControl: () =>
      "用户接管了浏览器。请在对话中说明需要用户在那里做什么，然后等待：不要重试；可隔一段时间查看 penguin browser status，或以请用户交还操作权的话结束本条回复。",
    memoryLine: (total, tabs, system) =>
      `${total}（${tabs} 个标签页）` +
      (system !== undefined ? ` · 本机可用 ${system.free}，共 ${system.total}` : ""),
    loadWarning: (warnings) => {
      const said = [
        warnings.includes("memory") ? "浏览器占用的内存较多" : "",
        warnings.includes("low_system_memory") ? "本机可用内存不足" : "",
        warnings.includes("many_tabs") ? "打开的标签页过多" : "",
      ].filter(Boolean);
      return `${said.join("，") || "浏览器负载较高"}。请关闭不再需要的标签页（penguin browser close <tab-id>）。`;
    },
    closed: (tab) => `已关闭标签页 ${tab}。`,
    closedActive: () => "已关闭当前标签页。",
    reloaded: () => "已重新加载",
    offscreen: (above, below) => {
      const where = [
        ...(below > 0 ? [`视口下方还有 ${below} 个可交互元素`] : []),
        ...(above > 0 ? [`${below > 0 ? "上方" : "视口上方"}还有 ${above} 个`] : []),
      ].join("，");
      return `… ${where}：滚动过去，或用 scan --full 读取整页`;
    },
    elementsChanged: (count) => `${count} 个元素有变化`,
    clickedAt: (tag, text, x, y) => `${tag ?? "元素"}${text ? `「${text}」` : ""}，位于 ${x},${y}`,
    fieldChanged: (value) =>
      value === undefined
        ? "内容与所输入的不同（页面改动了它）"
        : `内容为「${value}」，与所输入的不完全一致（页面改动了它）`,
    waitedFor: (matched, seconds) =>
      `${matched !== undefined ? `${matched.tag}${matched.text ? `「${matched.text}」` : ""}，` : ""}用时 ${seconds} 秒`,
    dialogAnswered: (type, message, accepted) =>
      `${type}「${message}」→ ${accepted ? "已接受" : "已拒绝（加 --accept-dialogs 重新运行即可接受）"}`,
    truncatedSave: () => "[已截断——完整内容请用 --save]",
    truncatedJson: () => "[已截断——完整结果请用 --json]",
    savedTo: (path) => `[已保存到 ${path}]`,
    screenshotSaved: (path, size, kilobytes) => `${path}（${size}，${kilobytes} KB）`,
    sizeValue: (width, height, scale, mode) =>
      `${width}x${height} · 像素比 ${scale} · ` +
      (mode === "fit"
        ? "适应浏览器面板"
        : mode === "emulated"
          ? "固定，模拟（Chrome 无法把窗口调到这个尺寸：操作与截图按此尺寸，窗口本身不变）"
          : "固定"),
    sizeNotTaken: (width, height) =>
      `页面没有及时报告 ${width}x${height}；该尺寸仍记在这个标签页上。可运行 penguin browser resize 再读一次。`,
    sizeInvalid: (value) =>
      `页面尺寸写作 <宽>x<高>，单位为 CSS 像素，各为 200 到 4096（例如 1200x660），而不是「${value}」。`,
    scaleInvalid: (value) => `--scale 是 1 到 4 的设备像素比，而不是「${value}」。`,
    sizeAndFit: () => "页面尺寸与 --fit 只能给一个。",
    scaleWithoutSize: () => "--scale 要与页面尺寸一起给，例如 resize 1200x660 --scale 2。",
    importData: (cookies, history) =>
      [cookies ? "Cookie" : "", history ? "历史记录" : ""].filter(Boolean).join("、") || "-",
    importCookies: (c) =>
      `导入 ${c.imported}，跳过 ${c.skipped}，失败 ${c.failed}（共找到 ${c.found}）`,
    importHistory: (h) => `导入 ${h.imported}（共找到 ${h.found}）`,
    importSkips: (skips, browser) =>
      skips
        .map(({ reason, count: n }) => {
          switch (reason) {
            case "app_bound":
              return `${n} 个受 ${browser} 的应用绑定加密保护（只有 ${browser} 自己能读取：可经已连接的 Chrome 扩展导入，或在浏览器面板中直接登录）`;
            case "dpapi":
              return `${n} 个的密钥 Windows 未能解开`;
            case "keychain":
              return `${n} 个的密钥钥匙串未放行（macOS 询问时选择允许，再导入一次）`;
            case "keyring":
              return `${n} 个的密钥未能从桌面密钥环取得`;
            case "undecryptable":
              return `${n} 个无法解密`;
            case "partitioned":
              return `${n} 个只属于某个站点或容器`;
            case "expired":
              return `${n} 个已过期`;
          }
        })
        .join("；"),
    importNote: (note, browser) => {
      switch (note.code) {
        case "no_cookie_store":
          return "这个个人资料没有 Cookie 库。";
        case "no_history":
          return "这个来源没有可导入的历史记录。";
        case "store_busy":
          return `${browser} 正占用它的${note.store === "cookies" ? " Cookie 库" : "历史记录"}，关闭 ${browser} 后再导入。`;
        case "store_unreadable":
          return `无法读取 ${browser} 的${note.store === "cookies" ? " Cookie 库" : "历史记录"}。`;
        case "cookies_not_set":
          return `${note.count} 个 Cookie 未能写入浏览器${note.errors.length > 0 ? `：${note.errors.join("；")}` : "。"}`;
      }
    },
    noSources: () => "本机没有找到可导入的浏览器个人资料。",
    noHistory: () => "没有匹配的历史记录。",
    visits: (count) => `${count} 次访问`,
    colId: () => "ID",
    colTitle: () => "标题",
    colUrl: () => "URL",
    colBrowser: () => "浏览器",
    colProfile: () => "个人资料",
    colData: () => "数据",
    errorLine: (code, message) => `错误：${code}：${message}`,
    tabInvalid: (value) => `标签页应为标签页 id 或 active，而不是「${value}」。`,
    positiveInt: (flag, value) => `${flag} 的值应为正整数，而不是「${value}」。`,
    indexInvalid: (value) => `--index 的值应为从 0 起的整数，而不是「${value}」。`,
    atInvalid: (value) => `--at 的格式为 x,y（CSS 像素，例如 --at 120,340），而不是「${value}」。`,
    clickTarget: () => "请给出引用或选择器（可加 --index），或 --at x,y，二者选一。",
    waitTarget: () =>
      "请在以下三者中给出一个：引用或选择器（可加 --index）、--text <文字>、--gone <引用|选择器>。",
    typeTarget: () =>
      "给出两个参数时，第一个须是 scan 给出的元素引用（type @12 <文字>）；要用 CSS 选择器请改用 --selector，二者不可同用。",
    scanScope: () => "--within 只读取一个元素，--full 读取整页：二者选一。",
    newTabWithTab: () => "--new-tab 会新开一个标签页，因此不接受 --tab。",
    paramsInvalid: () => "--params 必须是一个 JSON 对象。",
    methodInvalid: (value) =>
      `「${value}」不是 CDP 方法：应写作 Domain.method，例如 DOM.getDocument。`,
    scriptSources: () => "脚本只能用一种方式给出：参数、--file 或 stdin。",
    scriptMissing: () =>
      "没有脚本：请作为参数给出、用 --file 指定，或从 stdin 传入（penguin browser exec <<'EOF' … EOF）。",
    scriptEmpty: () => "脚本是空的。",
    fileUnreadable: (path, detail) => `无法读取 ${path}：${detail}`,
    fileUnwritable: (path, detail) => `无法写入 ${path}：${detail}`,
    importMode: () => "用 --list 查看浏览器个人资料，或用 --from <来源 id|浏览器> 从其中之一导入。",
    sourceNotFound: (from, known) =>
      `没有与「${from}」匹配的浏览器个人资料${known.length > 0 ? `（本机有：${known.join("、")}）` : ""}；请查看 penguin browser import --list。`,
    sourceAmbiguous: (from, ids) =>
      `${from} 有多个个人资料，且没有 Default：${ids.join("、")}。请用 --from 指定其中一个。`,
  },
};
