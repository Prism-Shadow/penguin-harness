/**
 * Blocking the user's input to a page while an agent drives it, without blocking the agent.
 *
 * CDP's `Input.setIgnoreInputEvents` makes the page's WebContents drop every input event: the
 * user's mouse, keys and wheel, and also the agent's own `Input.dispatch*` events, which take the
 * same path in the browser. Only `Input.insertText` and page scripts pass. So while a tab is
 * blocked the switch is on, and an agent's input burst lifts it: the switch goes off just before
 * the first event of the burst, and back on once the burst is over — after `restoreMs` without
 * another agent input event (a pointer path, its press and release, and the keys of a typed text
 * each follow at well under that), or at once when the action ends (`settle`). The window in which
 * a real user event can reach the page is that burst.
 *
 * The gate sits under the driver as a link (`gatedLink`), so every agent input — the actions' own
 * and raw `cdp Input.*` — goes through it, whoever sent it. Its own switch commands go to the link
 * underneath, keeping the order the link keeps. The switch is the gate's alone: raw CDP may not
 * send it (`reservedCdpMethod`), so an agent can neither lock the user out nor unlock itself.
 *
 * Once the user takes control of a tab, the gate refuses every further agent input to it
 * (`user_in_control`), so an action already under way when they took it stops at its next input
 * event instead of clicking or typing under the user's hand. A release (`mouseReleased`, `keyUp`)
 * still goes through: a press the agent began is never left held down.
 */
import type { DesktopBrowserCommand } from "@prismshadow/penguin-server/api";
import { BrowserLinkError } from "./link.js";
import type { BrowserLink } from "./link.js";

/** The CDP switch that makes a page ignore input. */
export const IGNORE_INPUT_METHOD = "Input.setIgnoreInputEvents";

/** Whether raw CDP may not send `method`: the input switch belongs to take-control alone. */
export function reservedCdpMethod(method: string): boolean {
  return method === IGNORE_INPUT_METHOD;
}

/**
 * Whether a CDP method is input the ignore switch would drop: every `Input.*` method but
 * `insertText` (which passes) and the switch itself. Lifting around one that would have passed
 * costs a round trip and nothing else.
 */
export function droppedWhileIgnoring(method: string): boolean {
  return method.startsWith("Input.") && method !== "Input.insertText" && !reservedCdpMethod(method);
}

/** The tab an agent input command acts in, or null for any other command. */
function inputTab(command: DesktopBrowserCommand): number | null {
  if (command.op === "cdp" && droppedWhileIgnoring(command.method)) return command.tabId;
  return null;
}

/**
 * The tab an agent input command would start something in — a move, a press, a key, a scroll,
 * inserted text — or null: any other command, and the release that ends a press already made.
 */
function startedInputTab(command: DesktopBrowserCommand): number | null {
  if (command.op !== "cdp" || !command.method.startsWith("Input.")) return null;
  if (reservedCdpMethod(command.method)) return null;
  const type = command.params?.type;
  if (command.method === "Input.dispatchMouseEvent" && type === "mouseReleased") return null;
  if (command.method === "Input.dispatchKeyEvent" && type === "keyUp") return null;
  return command.tabId;
}

/** After the last agent input event, how long the switch stays off before it goes on again. */
export const DEFAULT_RESTORE_MS = 150;

interface TabGate {
  /** The user's input to this tab is blocked. */
  blocked: boolean;
  /** The switch is off for an agent burst. */
  lifted: boolean;
  /** Agent input commands under way. */
  inflight: number;
  restoreTimer: ReturnType<typeof setTimeout> | null;
}

export interface InputGateDeps {
  /** Sends the switch to the tab's page; resolves once the far side answered. */
  send(tabId: number, ignore: boolean): Promise<void>;
  log(line: string): void;
  restoreMs?: number;
}

export class InputGate {
  private readonly tabs = new Map<number, TabGate>();
  private readonly restoreMs: number;

  constructor(private readonly deps: InputGateDeps) {
    this.restoreMs = deps.restoreMs ?? DEFAULT_RESTORE_MS;
  }

  /** Whether the user's input to the tab is blocked now. */
  blocked(tabId: number): boolean {
    return this.tabs.get(tabId)?.blocked === true;
  }

  /** Blocks the user's input to the tab (the switch goes on unless an agent burst holds it off). */
  block(tabId: number): void {
    const gate = this.gate(tabId);
    if (gate.blocked) return;
    gate.blocked = true;
    if (!gate.lifted) this.sendQuietly(tabId, true);
  }

  /** Lets the user's input through again. */
  unblock(tabId: number): void {
    const gate = this.tabs.get(tabId);
    if (gate === undefined || !gate.blocked) return;
    this.clearTimer(gate);
    gate.blocked = false;
    gate.lifted = false;
    if (gate.inflight === 0) this.tabs.delete(tabId);
    this.sendQuietly(tabId, false);
  }

  /**
   * Sends the switch again for a blocked tab outside a burst: a debugger that detached and
   * attached again (the user's Chrome) lost it with its session.
   */
  async reassert(tabId: number): Promise<void> {
    const gate = this.tabs.get(tabId);
    if (gate === undefined || !gate.blocked || gate.lifted) return;
    await this.deps.send(tabId, true).catch((err: unknown) => this.failed(tabId, true, err));
  }

  /** The action in the tab ended: a burst still lifted ends now rather than after `restoreMs`. */
  settle(tabId: number): void {
    const gate = this.tabs.get(tabId);
    if (gate === undefined || gate.inflight > 0) return;
    this.clearTimer(gate);
    this.restore(tabId, gate);
  }

  /** The tab is gone: nothing more is sent for it. */
  forget(tabId: number): void {
    const gate = this.tabs.get(tabId);
    if (gate !== undefined) {
      this.clearTimer(gate);
      // A burst still under way finds nothing to restore.
      gate.blocked = false;
    }
    this.tabs.delete(tabId);
  }

  /** Runs one agent input command in a blocked tab with the switch off around it. */
  async through<T>(tabId: number, run: () => Promise<T>): Promise<T> {
    const gate = this.gate(tabId);
    gate.inflight += 1;
    this.clearTimer(gate);
    try {
      if (gate.blocked && !gate.lifted) {
        gate.lifted = true;
        // Answered before the input goes: the event must not reach a page still ignoring.
        await this.deps.send(tabId, false);
      }
      return await run();
    } finally {
      gate.inflight -= 1;
      if (gate.inflight === 0 && gate.lifted) {
        gate.restoreTimer = setTimeout(() => {
          gate.restoreTimer = null;
          this.restore(tabId, gate);
        }, this.restoreMs);
        gate.restoreTimer.unref?.();
      }
    }
  }

  dispose(): void {
    for (const gate of this.tabs.values()) this.clearTimer(gate);
    this.tabs.clear();
  }

  private restore(tabId: number, gate: TabGate): void {
    if (!gate.lifted || gate.inflight > 0) return;
    gate.lifted = false;
    if (gate.blocked) this.sendQuietly(tabId, true);
  }

  private gate(tabId: number): TabGate {
    let gate = this.tabs.get(tabId);
    if (gate === undefined) {
      gate = { blocked: false, lifted: false, inflight: 0, restoreTimer: null };
      this.tabs.set(tabId, gate);
    }
    return gate;
  }

  private clearTimer(gate: TabGate): void {
    if (gate.restoreTimer !== null) clearTimeout(gate.restoreTimer);
    gate.restoreTimer = null;
  }

  private sendQuietly(tabId: number, ignore: boolean): void {
    void this.deps.send(tabId, ignore).catch((err: unknown) => this.failed(tabId, ignore, err));
  }

  private failed(tabId: number, ignore: boolean, err: unknown): void {
    this.deps.log(
      `browser: tab ${tabId}'s input could not be ${ignore ? "blocked" : "let through"}: ${
        err instanceof Error ? err.message : String(err)
      }`,
    );
  }
}

/**
 * `link` as the driver sees it: every agent input command for a blocked tab goes through the
 * gate (switch off around it), and one that would start input in a tab the user holds
 * (`userHolds`) is refused with `user_in_control`; everything else, and every other member, is the
 * link's own.
 */
export function gatedLink(
  link: BrowserLink,
  gate: InputGate,
  userHolds: (tabId: number) => boolean = () => false,
): BrowserLink {
  return {
    get backend() {
      return link.backend;
    },
    get capabilities() {
      return link.capabilities;
    },
    get downReason() {
      return link.downReason;
    },
    get connected() {
      return link.connected;
    },
    request(command, timeoutMs) {
      const started = startedInputTab(command);
      if (started !== null && userHolds(started)) {
        return Promise.reject(new BrowserLinkError("refused", "user_in_control"));
      }
      const tabId = inputTab(command);
      if (tabId === null || !gate.blocked(tabId)) return link.request(command, timeoutMs);
      return gate.through(tabId, () => link.request(command, timeoutMs));
    },
    handshake: (force) => link.handshake(force),
    onEvent: (listener) => link.onEvent(listener),
    onConnect: (listener) => link.onConnect(listener),
    onDisconnect: (listener) => link.onDisconnect(listener),
    dispose: () => link.dispose(),
  };
}
