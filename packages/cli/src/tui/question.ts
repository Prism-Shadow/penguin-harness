/**
 * The open approval, between the conversation and the message box. It takes no focus and no key:
 * the answer is a line of the message box, by the rule plain `penguin chat` has: `y` or `n` and
 * Enter answers, anything else is a message. Only a line begun after the question could be read
 * can answer it, so neither a key on its way nor the answer to the question before runs a command.
 */
import { truncateToWidth, wrapTextWithAnsi, type Component } from "@earendil-works/pi-tui";
import type { ApprovalDecision } from "@prismshadow/penguin-core";
import { parseApprovalAnswer, type Messages } from "@prismshadow/penguin-server/cli";
import type { ApprovalPrompt } from "../server-task.js";
import { spellOut, spellOutLine } from "./text.js";
import { bold, dim, yellow } from "./theme.js";

/** From the first frame of a question to the first key that may answer it. */
const READING_MS = 500;
/** What a long call leaves of the conversation, where the window has the room. */
const CONVERSATION = 3;

/** The message box, as far as a question reads and empties it. */
interface Draft {
  getText(): string;
  setText(text: string): void;
}

export class Question implements Component {
  private title = "";
  private call = "";
  private settle: ((decision: ApprovalDecision | undefined) => void) | null = null;
  /** Since when the title, the start of the call and the way to answer are on the screen. */
  private shownAt: number | null = null;
  /** The line in the message box was begun with this question readable. */
  private mayAnswer = false;
  /** The first line of the call that shows. */
  private top = 0;
  /** PgUp and PgDn go to the call, not to the conversation, while a part of it is out of sight. */
  scrolls = false;

  constructor(
    private readonly t: Messages,
    private readonly draft: Draft,
    /** The lines the window has for the conversation and this question. */
    private readonly room: (width: number) => number,
    private readonly changed: () => void,
  ) {}

  get open(): boolean {
    return this.settle !== null;
  }

  readonly ask: ApprovalPrompt = (tc, closed) =>
    new Promise((resolve) => {
      this.settle = resolve;
      this.title = this.t.tui.question(spellOutLine(tc.payload.name), (tc.origin?.length ?? 0) > 0);
      this.call = callText(tc.payload.arguments);
      this.top = 0;
      this.shownAt = null;
      this.mayAnswer = false;
      // Answered elsewhere, or the run is over: closed without a decision, never a denial.
      closed.addEventListener("abort", () => {
        if (this.settle === resolve) this.answer(undefined);
      });
      this.changed();
    });

  private get readable(): boolean {
    return this.shownAt !== null && performance.now() - this.shownAt >= READING_MS;
  }

  /** Before each key: the first one of a line says whether the line may be an answer. */
  beforeKey(): void {
    if (this.draft.getText() === "") this.mayAnswer = this.open && this.readable;
  }

  /** An Enter that comes before the question could be read: a `y` or `n` stays where it is. */
  get tooEarly(): boolean {
    const answers = parseApprovalAnswer(this.draft.getText()) !== undefined;
    return this.open && !this.readable && answers;
  }

  /** Puts `text` into the message box as a message to send, never as an answer. */
  giveBack(text: string): void {
    this.draft.setText(text);
    this.mayAnswer = false;
  }

  /** What an entered line decides, or nothing: then it is a message. */
  decision(line: string): ApprovalDecision | undefined {
    const decision =
      this.open && this.readable && this.mayAnswer ? parseApprovalAnswer(line) : undefined;
    this.mayAnswer = false;
    return decision;
  }

  answer(decision: ApprovalDecision | undefined): void {
    const { settle } = this;
    // An answer already typed goes with its question, or its Enter would send it as a message.
    if (this.decision(this.draft.getText()) !== undefined) this.draft.setText("");
    this.settle = null;
    this.scrolls = false;
    this.changed();
    settle?.(decision);
  }

  scroll(lines: number): void {
    this.top += lines;
    this.changed();
  }

  invalidate(): void {}

  render(width: number): readonly string[] {
    if (!this.open) return [];
    const { answer, enlarge, finishFirst, scroll } = this.t.tui;
    const room = this.room(width);
    const title = wrapTextWithAnsi(`${yellow("●")} ${bold(this.title)}`, width);
    const call = wrapTextWithAnsi(this.call, Math.max(1, width - 2)).map((line) => `  ${line}`);
    const line = this.draft.getText() !== "" && !this.mayAnswer ? finishFirst : answer;
    const hint = (text: string): string[] => wrapTextWithAnsi(text, width).map(dim);
    const left = (below: string[]): number =>
      Math.max(1, room - CONVERSATION - 1 - title.length - below.length);
    let below = hint(line);
    this.scrolls = call.length > left(below);
    if (this.scrolls) below = hint(`${scroll} · ${line}`);
    if (title.length + 1 + below.length > room) {
      this.shownAt = null;
      return room > 0 ? [yellow(truncateToWidth(enlarge, width, "…"))] : [];
    }
    this.shownAt ??= performance.now();
    const shown = Math.min(call.length, left(below));
    this.top = Math.max(0, Math.min(this.top, call.length - shown));
    const lines = [...title, ...call.slice(this.top, this.top + shown), ...below];
    return lines.length < room ? ["", ...lines] : lines;
  }
}

/** Everything the call would do, each argument under its name. */
function callText(argumentsText: string): string {
  let args: unknown;
  try {
    args = JSON.parse(argumentsText);
  } catch {
    return spellOut(argumentsText);
  }
  if (args === null || typeof args !== "object") return spellOut(argumentsText);
  return Object.entries(args)
    .map(([name, value]) => {
      const text = spellOut(typeof value === "string" ? value : JSON.stringify(value));
      return `${spellOutLine(name)}: ${text.includes("\n") ? `\n${text}` : text}`;
    })
    .join("\n");
}
