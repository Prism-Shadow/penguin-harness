/**
 * The question the shell asks before a quit that would cut work off — pure, no Electron runtime
 * (unit-tested); main.ts shows it.
 *
 * Quitting stops the server the shell started, and with it every answer in progress, every message
 * waiting behind one, every command left running and every terminal. So a quit first asks the server
 * what is in progress (GET /api/desktop/work): nothing, and it goes on without a word; something, and
 * the box says exactly what stops and lets the person stay. A server that gives no answer in time may
 * be the busiest of all, so the box comes then too, and says that much. The same question comes
 * before an update's restart, which stops the server too. A server somebody else started outlives a
 * quit, so a quit does not ask about it.
 *
 * A log-out, a restart or a shutdown of the system is not held up: a question nobody answers would
 * hold it for ever, so none is put, and one that is open goes away.
 *
 * It is native, and its words are written here, for the reasons unload-prompt.ts gives: the page
 * may be hidden in the tray, and the shell cannot import from `packages/web`.
 */
import type { MessageBoxOptions } from "electron";
import type { TrayLocale } from "./tray-menu.js";

/** What stopping the server cuts off, as the server counts it (its DesktopWorkResponse). */
export interface WorkInProgress {
  chats: number;
  messages: number;
  commands: number;
  terminals: number;
  /** The programs running in those terminals, by name. */
  programs: string[];
}

/** What is in progress: null for nothing, "unknown" when the server did not say. */
export type Work = WorkInProgress | "unknown" | null;

/** The server's answer, or null when nothing is in progress (or it is not such an answer). */
export function workInProgress(value: unknown): WorkInProgress | null {
  const fields = (typeof value === "object" && value !== null ? value : {}) as Record<
    string,
    unknown
  >;
  const count = (key: string): number => {
    const n = fields[key];
    return typeof n === "number" && Number.isInteger(n) && n > 0 ? n : 0;
  };
  const work = {
    chats: count("chats"),
    messages: count("messages"),
    commands: count("commands"),
    // An older server does not count them.
    terminals: count("terminals"),
  };
  if (Object.values(work).every((n) => n === 0)) return null;
  const { programs } = fields;
  return { ...work, programs: Array.isArray(programs) ? programs.map(String) : [] };
}

/** What the shell is about to do: quit, or restart into an update. */
export type Leaving = "quit" | "update";

interface QuitWords {
  question: Record<Leaving, string>;
  /** The same, when the server did not say what is running. */
  unsure: Record<Leaving, string>;
  noAnswer: (appName: string) => string;
  leave: Record<Leaving, string>;
  stay: string;
  chats: (n: number) => string;
  messages: (n: number) => string;
  commands: (n: number) => string;
  terminals: (n: number, programs: readonly string[]) => string;
}

/** How many programs the box names, and how much of a name it shows. */
const NAMED = 2;
const NAME_LENGTH = 40;

/** The names to show, each once, and how many programs that leaves out. */
function named(programs: readonly string[]): { names: string[]; more: number } {
  const names = [...new Set(programs)].slice(0, NAMED);
  return {
    names: names.map((name) => {
      const plain = name.replace(/\p{C}/gu, "");
      return plain.length > NAME_LENGTH ? `${plain.slice(0, NAME_LENGTH)}…` : plain;
    }),
    more: programs.length - names.length,
  };
}

const WORDS: Record<TrayLocale, QuitWords> = {
  en: {
    question: {
      quit: "Quit while something is still running?",
      update: "Restart while something is still running?",
    },
    unsure: {
      quit: "Quit while something may still be running?",
      update: "Restart while something may still be running?",
    },
    noAnswer: (appName) => `${appName} doesn't answer right now. A chat may still be working.`,
    leave: { quit: "Quit", update: "Restart and update" },
    stay: "Cancel",
    chats: (n) =>
      n === 1
        ? "1 chat is still working. It stops where it is."
        : `${n} chats are still working. They stop where they are.`,
    messages: (n) =>
      n === 1
        ? "1 message is waiting to be sent. It will be back in its message box."
        : `${n} messages are waiting to be sent. They will be back in their message boxes.`,
    commands: (n) =>
      n === 1
        ? "1 command is running in the background. It will be stopped."
        : `${n} commands are running in the background. They will be stopped.`,
    terminals: (n, programs) => {
      const { names, more } = named(programs);
      const list = more > 0 ? `${names.join(", ")} and ${more} more` : names.join(" and ");
      const what = programs.length > 1 ? "Programs are running" : "A program is running";
      return n === 1
        ? `${what} in a terminal: ${list}. The terminal will be closed.`
        : `${what} in ${n} terminals: ${list}. The terminals will be closed.`;
    },
  },
  zh: {
    question: {
      quit: "还有内容在运行，仍要退出吗？",
      update: "还有内容在运行，仍要重启并更新吗？",
    },
    unsure: {
      quit: "可能还有内容在运行，仍要退出吗？",
      update: "可能还有内容在运行，仍要重启并更新吗？",
    },
    noAnswer: (appName) => `${appName} 暂时没有响应，可能还有对话在运行。`,
    leave: { quit: "退出", update: "重启并更新" },
    stay: "取消",
    chats: (n) => `${n} 个对话仍在运行，会停在当前位置。`,
    messages: (n) => `${n} 条消息还在等待发送。不会自动发出，下次打开对话时会回到输入框。`,
    commands: (n) => `${n} 个后台命令仍在运行，会被终止。`,
    terminals: (n, programs) => {
      const { names, more } = named(programs);
      const list = `${names.join("、")}${more > 0 ? ` 等 ${programs.length} 个` : ""}`;
      return `${n} 个终端里还有程序在运行（${list}），终端会被关闭。`;
    },
  },
};

/** The box's buttons, by index: staying is the default. */
export const QUIT_LEAVE = 0;
export const QUIT_STAY = 1;

/** The box, in the Web App's language. Return, Escape and closing the box all answer "stay". */
export function quitQuestion(
  locale: TrayLocale,
  appName: string,
  work: WorkInProgress | "unknown",
  leaving: Leaving,
): MessageBoxOptions {
  const words = WORDS[locale];
  const unsure = work === "unknown";
  return {
    type: "question",
    title: appName,
    message: words[unsure ? "unsure" : "question"][leaving],
    detail: unsure
      ? words.noAnswer(appName)
      : (["chats", "messages", "commands", "terminals"] as const)
          .filter((kind) => work[kind] > 0)
          .map((kind) => words[kind](work[kind], work.programs))
          .join("\n"),
    buttons: [words.leave[leaving], words.stay],
    defaultId: QUIT_STAY,
    cancelId: QUIT_STAY,
    noLink: true,
  };
}

/** How long the system's own leaving counts: macOS gives a log-out up after about a minute. */
export const SYSTEM_LEAVES_MS = 120_000;

export interface LeaveSteps {
  /** What stopping the server would cut off. */
  work(): Promise<Work>;
  /** Puts the question; `gone` takes the box away. Resolves to whether the person leaves. */
  ask(work: WorkInProgress | "unknown", gone: AbortSignal): Promise<boolean>;
}

export interface LeaveQuestion {
  /** Whether the app may leave: at once when nothing would be cut off, else as the person says. */
  agrees(steps: LeaveSteps): Promise<boolean>;
  /** The system is logging out, restarting or shutting down. */
  systemLeaves(): void;
  /** Whether it said so a moment ago. */
  systemIsLeaving(): boolean;
}

/** Decides one leaving after another, with the system's own in mind (see the header). */
export function leaveQuestion(now: () => number = Date.now): LeaveQuestion {
  let systemLeft: number | null = null;
  let open: AbortController | null = null;
  // Not for good: another app may call the log-out off, and the next quit is a person's again.
  const system = () => systemLeft !== null && now() - systemLeft < SYSTEM_LEAVES_MS;
  return {
    async agrees({ work, ask }) {
      if (system()) return true;
      const found = await work();
      if (found === null || system()) return true;
      const box = new AbortController();
      open = box;
      const leaves = await ask(found, box.signal);
      return leaves || box.signal.aborted;
    },
    systemIsLeaving: system,
    systemLeaves() {
      systemLeft = now();
      open?.abort();
      open = null;
    },
  };
}

export interface QuitGateDeps {
  /** Resolves to whether the person leaves; at once, when nothing would be cut off. */
  agrees(): Promise<boolean>;
  /** Asks for the quit again, once the person agreed to it. */
  quit(): void;
  log(line: string): void;
}

/**
 * Decides an attempt to quit, which has to be answered on the spot while the question takes time:
 * the attempt is held, and made again once it is agreed. A second attempt while the question is
 * open asks nothing further, and one after "stay" asks afresh.
 */
export function quitGate(deps: QuitGateDeps): () => boolean {
  let state: "resting" | "asking" | "agreed" = "resting";
  return () => {
    if (state === "agreed") {
      state = "resting";
      return true;
    }
    if (state === "resting") {
      state = "asking";
      deps.agrees().then(
        (agreed) => {
          state = agreed ? "agreed" : "resting";
          if (agreed) deps.quit();
        },
        (err: unknown) => {
          state = "resting";
          deps.log(`[shell] could not ask about the quit: ${String(err)}`);
        },
      );
    }
    return false;
  };
}
