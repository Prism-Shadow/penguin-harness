/**
 * The question the shell asks before a quit that would cut work off — pure, no Electron runtime
 * (unit-tested); main.ts shows it.
 *
 * Quitting stops the server the shell started, and with it every answer in progress, every message
 * waiting behind one and every command left running. So a quit first asks the server what is in
 * progress (GET /api/desktop/work): nothing, and it goes on without a word; something, and the box
 * says exactly what stops and lets the person stay. The same question comes before an update's
 * restart, which stops the server too. A server somebody else started outlives a quit, so a quit
 * does not ask about it.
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
}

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
  const work = { chats: count("chats"), messages: count("messages"), commands: count("commands") };
  return work.chats + work.messages + work.commands > 0 ? work : null;
}

/** What the shell is about to do: quit, or restart into an update. */
export type Leaving = "quit" | "update";

interface QuitWords {
  question: Record<Leaving, string>;
  leave: Record<Leaving, string>;
  stay: string;
  chats: (n: number) => string;
  messages: (n: number) => string;
  commands: (n: number) => string;
}

const WORDS: Record<TrayLocale, QuitWords> = {
  en: {
    question: {
      quit: "Quit while something is still running?",
      update: "Restart while something is still running?",
    },
    leave: { quit: "Quit", update: "Restart and update" },
    stay: "Cancel",
    chats: (n) =>
      n === 1
        ? "1 chat is still working. It stops where it is."
        : `${n} chats are still working. They stop where they are.`,
    messages: (n) =>
      n === 1
        ? "1 message is waiting to be sent. It will not be sent."
        : `${n} messages are waiting to be sent. They will not be sent.`,
    commands: (n) =>
      n === 1
        ? "1 command is running in the background. It will be stopped."
        : `${n} commands are running in the background. They will be stopped.`,
  },
  zh: {
    question: {
      quit: "还有内容在运行，仍要退出吗？",
      update: "还有内容在运行，仍要重启并更新吗？",
    },
    leave: { quit: "退出", update: "重启并更新" },
    stay: "取消",
    chats: (n) => `${n} 个对话仍在运行，会停在当前位置。`,
    messages: (n) => `${n} 条消息还在等待，不会发出。`,
    commands: (n) => `${n} 个后台命令仍在运行，会被终止。`,
  },
};

/** The box's buttons, by index: staying is the default. */
export const QUIT_LEAVE = 0;
export const QUIT_STAY = 1;

/** The box, in the Web App's language. Return, Escape and closing the box all answer "stay". */
export function quitQuestion(
  locale: TrayLocale,
  appName: string,
  work: WorkInProgress,
  leaving: Leaving,
): MessageBoxOptions {
  const words = WORDS[locale];
  return {
    type: "question",
    title: appName,
    message: words.question[leaving],
    detail: (["chats", "messages", "commands"] as const)
      .filter((kind) => work[kind] > 0)
      .map((kind) => words[kind](work[kind]))
      .join("\n"),
    buttons: [words.leave[leaving], words.stay],
    defaultId: QUIT_STAY,
    cancelId: QUIT_STAY,
    noLink: true,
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
