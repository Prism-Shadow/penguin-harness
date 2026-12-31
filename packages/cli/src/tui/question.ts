/**
 * The open approval, between the conversation and the message box. It takes no focus and no key:
 * the answer is a line of the message box, by the rule plain `penguin chat` has: `y`, `n` or Enter
 * alone answers, nothing allows before the question could be read, anything else is a message, and
 * so is a line begun before the question. Enter alone needs the whole call on the screen.
 */
import { truncateToWidth, wrapTextWithAnsi, type Component } from "@earendil-works/pi-tui";
import type { ApprovalDecision } from "@prismshadow/penguin-core";
import { approvalAnswer, type Messages } from "@prismshadow/penguin-server/cli";
import type { ApprovalPrompt } from "../server-task.js";
import { spellOut, spellOutLine } from "./text.js";
import { bold, dim, yellow } from "./theme.js";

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
  /** Since when the question stands right above an empty message box, or above its answer. */
  private shownAt: number | null = null;
  /** The line in the message box was begun under this question. */
  private mayAnswer = false;
  /** An answer came before the question could be read. */
  private tooSoon = false;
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
      this.tooSoon = false;
      // Answered elsewhere, or the run is over: closed without a decision, never a denial.
      closed.addEventListener("abort", () => {
        if (this.settle === resolve) this.answer(undefined);
      });
      this.changed();
    });

  /** Before each key: the first one of a line says whether the line may be an answer. */
  beforeKey(): void {
    if (this.draft.getText() === "") this.mayAnswer = this.open && this.shownAt !== null;
  }

  /** Puts `text` into the message box as a message to send, never as an answer. */
  giveBack(text: string): void {
    this.draft.setText(text);
    this.mayAnswer = false;
  }

  /** What an entered line decides, `early` for nothing yet, or undefined: then it is a message. */
  decision(line: string): ApprovalDecision | "early" | undefined {
    const { mayAnswer, shownAt } = this;
    this.mayAnswer = false;
    if (!this.open || !mayAnswer || shownAt === null) {
      this.shownAt = null;
      return undefined;
    }
    if (line.trim() === "" && this.scrolls) return undefined;
    const answer = approvalAnswer(line, shownAt);
    // The next Enter may come by reflex: the question stands there anew.
    this.shownAt = performance.now();
    this.tooSoon ||= answer === "early";
    this.changed();
    return answer;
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
    const { answer, answerCut, enlarge, finishFirst, scroll } = this.t.tui;
    const room = this.room(width);
    const title = wrapTextWithAnsi(`${yellow("●")} ${bold(this.title)}`, width);
    const call = wrapTextWithAnsi(this.call, Math.max(1, width - 2)).map((line) => `  ${line}`);
    const messageFirst = this.draft.getText() !== "" && !this.mayAnswer;
    const hint = (keys: string): string[] => {
      const text = messageFirst ? finishFirst : keys;
      const lines = this.tooSoon ? [this.t.approveTooSoon(), text] : [text];
      return lines.flatMap((line) => wrapTextWithAnsi(line, width)).map(dim);
    };
    const left = (below: string[]): number =>
      Math.max(1, room - CONVERSATION - 1 - title.length - below.length);
    let below = hint(answer);
    const cut = call.length > left(below);
    if (cut) below = hint(`${scroll} · ${answerCut}`);
    if (messageFirst || cut !== this.scrolls) this.shownAt = null;
    this.scrolls = cut;
    if (title.length + 1 + below.length > room) {
      this.shownAt = null;
      return room > 0 ? [yellow(truncateToWidth(enlarge, width, "…"))] : [];
    }
    if (!messageFirst) this.shownAt ??= performance.now();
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
