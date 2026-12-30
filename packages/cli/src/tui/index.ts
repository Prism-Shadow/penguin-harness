/**
 * `penguin chat --tui`: the conversation, an open approval, the message box and one status line.
 * The conversation is chat-session.ts, as for plain `penguin chat`; what is drawn of it comes out
 * of the reducer the Web App uses. The library (pi-tui) scrolls, searches, selects and copies.
 */
import {
  CombinedAutocompleteProvider,
  Container,
  Editor,
  isKeyRelease,
  matchesKey,
  ProcessTerminal,
  ScrollView,
  TuiAltScreen,
  truncateToWidth,
  visibleWidth,
  VStack,
  type Component,
  type Terminal,
} from "@earendil-works/pi-tui";
import {
  createStreamModel,
  finalizeHistory,
  notifyTaskIdle,
  pushMessage,
  pushMessages,
  type ChatItem,
} from "@prismshadow/penguin-library-session/transcript/stream-model";
import type { Messages } from "@prismshadow/penguin-server/cli";
import { ChatSession, type ChatScreen, type ChatSessionOptions } from "../chat-session.js";
import { Entry, type Notice } from "./entry.js";
import { Question } from "./question.js";
import { clean } from "./text.js";
import { cyan, dim, editorTheme, reverse, yellow } from "./theme.js";

/** The entries of the conversation, each kept with the lines it was last drawn with. */
class Transcript extends Container {
  model = createStreamModel();
  allOpen = false;
  /** The chat's own lines, each with the number of entries it came after. */
  private notices: Array<{ after: number; notice: Notice }> = [];
  private readonly entries = new WeakMap<ChatItem | Notice, Entry>();

  constructor(private readonly t: Messages) {
    super();
  }

  reset(): void {
    this.model = createStreamModel();
    this.notices = [];
  }

  say(text: string): void {
    this.notices.push({ after: this.model.items.length, notice: { kind: "notice", text } });
  }

  override render(width: number): readonly string[] {
    const { items } = this.model;
    const all: Array<ChatItem | Notice> = [];
    let next = 0;
    for (let i = 0; i <= items.length; i += 1) {
      while (next < this.notices.length && this.notices[next]!.after <= i) {
        all.push(this.notices[next++]!.notice);
      }
      if (i < items.length) all.push(items[i]!);
    }
    this.children = all.map((item) => {
      let entry = this.entries.get(item);
      if (entry === undefined) {
        entry = new Entry(item, this.t, () => this.allOpen);
        this.entries.set(item, entry);
      }
      return entry;
    });
    return super.render(width);
  }
}

class MessageBox extends Editor {
  question: Question | null = null;

  /** Else the library takes PgUp and PgDn for the conversation, before any listener. */
  override get capturesViewportInput(): boolean {
    return super.capturesViewportInput || this.question?.scrolls === true;
  }
}

/** Runs until the person leaves; false when there is no Session to resume. */
export async function runTui(
  options: Omit<ChatSessionOptions, "screen">,
  verbose: boolean,
  terminal: Terminal = new ProcessTerminal(),
): Promise<boolean> {
  const { t } = options;
  const words = t.tui;
  const tui = new TuiAltScreen(terminal, false, undefined, {
    scrollToEndIndicator: () => reverse(` ↓ ${words.newest} `),
  });
  const transcript = new Transcript(t);
  transcript.allOpen = verbose;
  const draw = (): void => tui.requestRender();
  const say = (text: string, style = (s: string): string => s): void => {
    transcript.say(style(clean(text).trim()));
    draw();
  };
  const editor = new MessageBox(tui, editorTheme);
  const question = new Question(t, editor, draw);
  editor.question = question;
  let contextWindow = 0;
  let leaving = false;
  /** A line sent, or a run started elsewhere, has the chat (ChatScreen). */
  let turn = false;
  /** A line was handed over; its turn begins a moment later, if it is one. */
  let submitting = false;
  let chat: ChatSession | null = null;

  const renderer: ReturnType<ChatScreen["renderer"]> = {
    handle: (record) => {
      pushMessage(transcript.model, record);
      draw();
    },
    endTask: () => {
      notifyTaskIdle(transcript.model);
      draw();
    },
    setContextWindow: (size) => (contextWindow = Number(size) || 0),
    printAboveInput: (text) => say(text, dim),
    printSubmissionResult: (text) => say(text, dim),
    // What is drawn comes from the records alone.
    followSession: () => {},
    beginUserPrompt: () => {},
    endUserPrompt: () => {},
    noteApprovalDecision: () => {},
    expectInput: () => {},
    endCompact: () => {},
  };
  /** A run that no line of this chat started is followed too, so that it can be stopped. */
  const followOn = (): void => {
    if (!turn && chat?.busy) void chat.follow();
    draw();
  };
  const opened = await ChatSession.open({
    ...options,
    tui: true,
    screen: {
      out: { write: (text) => say(text) },
      renderer: () => renderer,
      approvalPrompt: question.ask,
      onBusy: followOn,
      whileIdle: true,
      turnBegan: () => {
        turn = true;
        draw();
      },
      turnEnded: () => {
        turn = false;
        // A message the server didn't take comes back, unless another is being written.
        if (opened?.kept != null && editor.getText() === "") {
          editor.setText(opened.kept);
          opened.kept = null;
        }
        followOn();
      },
      cleared: () => transcript.reset(),
    },
  });
  if (opened === null) return false;
  chat = opened;
  const session = opened;
  /** A line is on its way and no run has begun: a second one could overtake it. */
  const sending = (): boolean => (turn || submitting) && !session.busy;

  const status: Component = {
    invalidate: () => {},
    render: (width) => {
      const [style, state] = leaving
        ? [yellow, words.leave]
        : question.open
          ? [yellow, words.waiting]
          : session.away
            ? [yellow, words.away]
            : sending()
              ? [cyan, words.sending]
              : session.busy
                ? [cyan, words.running]
                : [dim, words.ready];
      const used = transcript.model.stats.contextNow;
      const right =
        contextWindow > 0 && used > 0 ? `${Math.round((100 * used) / contextWindow)}%` : "";
      const left = `${style(state)}${dim(clean(` · ${session.modelId} · ${session.workspace}`))}`;
      const room = Math.max(1, width - visibleWidth(right) - 1);
      return [`${truncateToWidth(left, room, "…", true)} ${dim(right)}`];
    },
  };
  const conversation = new ScrollView(transcript, { follow: "end", primary: true });
  tui.setLayoutRoot(
    new VStack([
      { component: conversation, basis: 0, grow: 1, minSize: 3 },
      { component: question.panel, basis: "auto", shrink: 1, minSize: 0 },
      { component: editor, basis: "auto", shrink: 0 },
      { component: status, basis: 1, shrink: 0 },
    ]),
  );
  tui.setFocus(editor);

  let leave = (): void => {};
  const left = new Promise<void>((resolve) => (leave = resolve));

  const toggleAll = (): void => {
    transcript.allOpen = !transcript.allOpen;
    draw();
  };
  const commands = Object.entries(words.commands).map(([name, description]) => ({
    name,
    description,
  }));
  editor.setAutocompleteProvider(new CombinedAutocompleteProvider(commands, process.cwd()));
  /** The list of commands was moved through: Enter takes what is selected in it. */
  let picked = false;
  /**
   * The library's list comes a moment after the keys, and Enter completes with whatever it had
   * selected then: `/exi` typed fast would become `/compact`. So the text alone says which
   * command Enter means, the one the list would show first.
   */
  const completeCommand = (): void => {
    const typed = /^\/([\w-]+)$/.exec(editor.getText())?.[1];
    if (typed === undefined || picked) return;
    const command = commands.find((c) => c.name === typed || c.name.startsWith(typed));
    editor.setText(`/${command?.name ?? typed}`);
  };

  const submit = (text: string): void => {
    submitting = true;
    void session.submit(text).finally(() => {
      submitting = false;
      draw();
    });
  };
  editor.onSubmit = (line) => {
    const decision = question.decision(line);
    if (decision !== undefined) return question.answer(decision);
    const text = line.trim();
    if (text === "") return;
    editor.addToHistory(text);
    conversation.scrollToEnd();
    if (text === "/exit" || text === "/quit") return leave();
    if (text === "/verbose") return toggleAll();
    const name = /^\/([\w-]+)/.exec(text)?.[1];
    if (!session.busy || name === "thinking") return submit(text);
    if (name === undefined || !Object.hasOwn(words.commands, name)) return session.steer(text);
    say(words.afterRun(`/${name}`), dim);
    editor.setText(text);
  };

  tui.addInputListener((data) => {
    if (isKeyRelease(data)) return undefined;
    question.beforeKey();
    const enter = matchesKey(data, "enter");
    if (enter && (sending() || editor.getText().trim() === "/")) return { consume: true };
    if (enter) completeCommand();
    picked =
      editor.isShowingAutocomplete() &&
      (matchesKey(data, "up") || matchesKey(data, "down") || (picked && enter));
    const interrupt = matchesKey(data, "ctrl+c");
    if (leaving && !interrupt) {
      leaving = false;
      draw();
    }
    if (interrupt) {
      if (question.open) question.answer("deny");
      else if (editor.getText() !== "") editor.setText("");
      else if (session.busy && !session.away) session.abort();
      else if (leaving) leave();
      else leaving = true;
      draw();
      return { consume: true };
    }
    if (matchesKey(data, "ctrl+d") && editor.getText() === "") {
      leave();
      return { consume: true };
    }
    if (matchesKey(data, "ctrl+o")) {
      toggleAll();
      return { consume: true };
    }
    const page = matchesKey(data, "pageUp") ? -5 : matchesKey(data, "pageDown") ? 5 : 0;
    if (page === 0 || !question.scrolls) return undefined;
    question.scroll(page);
    return { consume: true };
  });

  // The library puts the terminal back when the process exits; a signal must lead there.
  const stop = (): never => process.exit(143);
  process.once("SIGTERM", stop).once("SIGHUP", stop);
  // The main screen comes back first, so that Node prints the error where it can be read.
  const crashed = (): void => tui.stop({ preserveScreen: true });
  process.once("uncaughtExceptionMonitor", crashed);
  process.stdin.once("end", leave);
  // The seconds of a running tool.
  const tick = setInterval(() => session.busy && draw(), 1000);

  tui.start();
  try {
    if (session.session === null) {
      say(session.readinessNotice ?? t.chatNewConversation(), dim);
    } else {
      const joined = await session.join();
      pushMessages(transcript.model, joined.messages);
      if (!joined.running) finalizeHistory(transcript.model);
      if (joined.legacy && joined.running) say(t.chatServerTooOld(), dim);
      if (joined.omitted > 0) say(t.chatRunOmitted(joined.omitted), dim);
      session.start();
      followOn();
    }
    say(words.hints, dim);
    await left;
  } finally {
    clearInterval(tick);
    process.off("SIGTERM", stop).off("SIGHUP", stop).off("uncaughtExceptionMonitor", crashed);
    session.leave();
    session.close();
    tui.stop({ preserveScreen: true });
    process.stdin.off("end", leave).pause();
    if (session.resumeHint !== null) process.stdout.write(`${session.resumeHint}\n`);
  }
  return true;
}
