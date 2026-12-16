/**
 * Test doubles for the built-in browser's shell side: the shell's port (the host's generic fake,
 * packages/server/test/helpers/fake-shell-port.ts), and a fake shell behind it that speaks the
 * desktop-browser protocol the way the desktop shell's builtin-browser.ts does — one reply per
 * command, tab events pushed as its guests change. Its CDP answers come from a handler each test
 * supplies, except the two the driver makes its isolated world with (`worldAnswer`), which every
 * page gives alike. The host's App-booting browser suites hand its port to a test app through
 * `browserPlugin(port)` (packages/server/test/builtin-browser/plugin.ts).
 */
import type {
  BuiltinBrowserTab,
  DesktopBrowserCommand,
  DesktopBrowserCommandMessage,
  DesktopBrowserCookie,
  DesktopBrowserEvent,
} from "@prismshadow/penguin-server/api";
import type { BrowserShellPort } from "../../src/server/shell-link.js";
import { FakePort } from "./host.js";

export { FakePort };

export type CdpHandler = (
  tabId: number,
  method: string,
  params: Record<string, unknown> | undefined,
) => unknown;

export function tab(id: number, patch: Partial<BuiltinBrowserTab> = {}): BuiltinBrowserTab {
  return {
    id,
    url: `https://example.test/${id}`,
    title: `Page ${id}`,
    loading: false,
    canGoBack: false,
    canGoForward: false,
    ...patch,
  };
}

/** A shell hosting guests: answers commands (hello, tabs, cdp, cookies, clear-data, throttle) and pushes events. */
export class FakeShell {
  readonly port = new FakePort();
  readonly guests = new Map<number, BuiltinBrowserTab>();
  readonly cookies: DesktopBrowserCookie[] = [];
  readonly commands: DesktopBrowserCommand[] = [];
  /** The tab lists the `throttle` commands named, in order. */
  readonly throttled: number[][] = [];
  /** False plays a shell older than the browser: it never answers anything. */
  speaksBrowser = true;
  /** False plays a shell older than throttling: it refuses `throttle` as an unknown op. */
  throttles = true;
  /** Answers `cdp`; throw to make the shell refuse the command with that message. */
  cdp: CdpHandler = () => ({});
  /** False hands the isolated world's commands (`worldAnswer`) to `cdp` too. */
  answersWorlds = true;

  constructor() {
    this.port.onPost = (message) => void this.handle(message);
  }

  /** A guest attaches (or changes): the shell pushes its state. */
  show(t: BuiltinBrowserTab): void {
    this.guests.set(t.id, t);
    this.event({ kind: "tab", tab: t });
  }

  /** A guest is destroyed. */
  close(tabId: number): void {
    this.guests.delete(tabId);
    this.event({ kind: "tab-closed", tabId });
  }

  /** A guest's renderer dies: the shell says why, then reports the tab crashed, as builtin-browser.ts does. */
  crash(tabId: number, reason = "crashed"): void {
    const crashed = { ...this.guests.get(tabId)!, loading: false, crashed: reason };
    this.guests.set(tabId, crashed);
    this.event({ kind: "tab-crashed", tabId, reason, exitCode: 9 });
    this.event({ kind: "tab", tab: crashed });
  }

  /** The shell's load measurement. */
  measure(
    tabs: { tabId: number; memoryKB: number; cpuPercent?: number }[],
    totalKB?: number,
  ): void {
    this.event({
      kind: "metrics",
      tabs: tabs.map((t) => ({
        tabId: t.tabId,
        memoryKB: t.memoryKB,
        cpuPercent: t.cpuPercent ?? 0,
      })),
      totalKB: totalKB ?? tabs.reduce((sum, t) => sum + t.memoryKB, 0),
    });
  }

  event(event: DesktopBrowserEvent): void {
    this.port.emit({ type: "desktop-browser-event", event });
  }

  private reply(id: string, outcome: { ok: true; result: unknown } | { ok: false; error: string }) {
    // Asynchronous, like a real port: never inside the sender's own call.
    setImmediate(() => this.port.emit({ type: "desktop-browser-reply", id, ...outcome }));
  }

  private async handle(message: unknown): Promise<void> {
    const msg = message as DesktopBrowserCommandMessage;
    if (msg?.type !== "desktop-browser-command" || !this.speaksBrowser) return;
    const command = msg.command;
    this.commands.push(command);
    switch (command.op) {
      case "hello":
        this.reply(msg.id, {
          ok: true,
          result: { version: 1, partition: "persist:penguin-browser" },
        });
        return;
      case "tabs":
        this.reply(msg.id, { ok: true, result: { tabs: [...this.guests.values()] } });
        return;
      case "cdp": {
        if (!this.guests.has(command.tabId)) {
          this.reply(msg.id, { ok: false, error: "no_such_tab" });
          return;
        }
        if (this.guests.get(command.tabId)?.crashed !== undefined) {
          this.reply(msg.id, { ok: false, error: "tab_crashed" });
          return;
        }
        try {
          const world = this.answersWorlds ? worldAnswer(command.method) : undefined;
          const result = world ?? (await this.cdp(command.tabId, command.method, command.params));
          this.reply(msg.id, { ok: true, result });
        } catch (err) {
          this.reply(msg.id, {
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          });
        }
        return;
      }
      case "set-cookies":
        this.cookies.push(...command.cookies);
        this.reply(msg.id, {
          ok: true,
          result: { set: command.cookies.length, failed: 0, errors: [] },
        });
        return;
      case "clear-data":
        this.reply(msg.id, { ok: true, result: {} });
        return;
      case "throttle":
        if (!this.throttles) {
          this.reply(msg.id, { ok: false, error: "unknown_op" });
          return;
        }
        this.throttled.push([...command.tabIds]);
        this.reply(msg.id, { ok: true, result: {} });
        return;
    }
  }
}

let lastContextId = 100;

/**
 * A page's answer to the two commands the driver makes its isolated world with: its main frame,
 * and a new world in it. Undefined for any other command.
 */
export function worldAnswer(method: string): unknown {
  if (method === "Page.getFrameTree") {
    return { frameTree: { frame: { id: "main-frame", loaderId: "loader", url: "" } } };
  }
  if (method === "Page.createIsolatedWorld") return { executionContextId: ++lastContextId };
  return undefined;
}

/** A Runtime.evaluate answer carrying `value`, as CDP returns one by value. */
export function evaluated(value: unknown): unknown {
  return value === undefined
    ? { result: { type: "undefined" } }
    : { result: { type: typeof value, value } };
}

/** The expression a Runtime.evaluate command carries. */
export function expressionOf(params: Record<string, unknown> | undefined): string {
  return typeof params?.expression === "string" ? params.expression : "";
}

/**
 * A page for the fake shell: answers readyState, the monitor's begin and end, the wait for the
 * page to go quiet, and hands the exec script (and anything else) to `rest`.
 */
export function page(
  rest: CdpHandler,
  monitor: { transients?: string[]; changed?: number; topChange?: string; lost?: boolean } = {},
): CdpHandler {
  return (tabId, method, params) => {
    const expression = expressionOf(params);
    if (method === "Runtime.evaluate") {
      if (expression.includes("return document.readyState;")) return evaluated("complete");
      if (expression.includes("return { quiet: true")) return evaluated({ quiet: true });
      if (expression.includes("startStrMonitor(450);")) return evaluated(true);
      if (expression.includes("findChangedElements(snap,")) {
        return evaluated(
          monitor.lost
            ? { lost: true }
            : {
                transients: monitor.transients ?? [],
                changed: monitor.changed ?? 0,
                ...(monitor.topChange ? { topChange: monitor.topChange } : {}),
              },
        );
      }
    }
    return rest(tabId, method, params);
  };
}

/** The page scripts a click runs before pressing (page-scripts/actionability.ts). */
export const isLocate = (expression: string) => expression.includes("__penguinScrollPlan(m.el");
export const isHitCheck = (expression: string) => expression.includes("return { moved: true }");
/** The page scripts typing runs: focusing the field, and reading it back. */
export const isFocus = (expression: string) =>
  expression.includes("const before = __penguinFieldValue");
export const isFieldRead = (expression: string) =>
  expression.includes("return { value: __penguinFieldValue(field)");

/**
 * The page's answers to a click's checks: the element is actionable around (x, y) and still under
 * the pointer before the press. Undefined for any other command.
 */
export function clickable(
  params: Record<string, unknown> | undefined,
  at: { x: number; y: number; tag: string; text: string },
): unknown {
  const expression = expressionOf(params);
  if (isLocate(expression)) {
    return evaluated({
      ok: true,
      point: { x: at.x, y: at.y },
      box: { x: at.x - 40, y: at.y - 12, width: 80, height: 24 },
      viewport: { width: 1280, height: 800 },
      tag: at.tag,
      text: at.text,
    });
  }
  if (isHitCheck(expression)) return evaluated({ ok: true, tag: at.tag, text: at.text });
  return undefined;
}
