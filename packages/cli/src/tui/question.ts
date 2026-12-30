/**
 * The open approval, between the conversation and the message box. It takes no focus and no key:
 * the answer is a line of the message box, by the rule plain `penguin chat` has: `y` or `n` and
 * Enter answers, anything else is a message. Only a line begun after the question was drawn can
 * answer it, so neither a key on its way nor the answer to the question before can run a command.
 */
import {
  ScrollView,
  Text,
  truncateToWidth,
  VStack,
  type Component,
  type Editor,
} from "@earendil-works/pi-tui";
import type { AmspRecord, ApprovalDecision, ToolCallPayload } from "@prismshadow/penguin-core";
import { parseApprovalAnswer, type Messages } from "@prismshadow/penguin-server/cli";
import type { ApprovalPrompt } from "../server-task.js";
import { spellOut } from "./text.js";
import { bold, dim, yellow } from "./theme.js";

export class Question {
  readonly panel = new VStack([]);
  private body = new ScrollView(new Text("", 0, 0));
  private settle: ((decision: ApprovalDecision | undefined) => void) | null = null;
  private drawn = false;
  /** The line in the message box was begun with this question on the screen. */
  private mayAnswer = false;
  /** The call has more lines than show; null until a first frame has said how many do. */
  private overflows: boolean | null = null;

  constructor(
    private readonly t: Messages,
    private readonly editor: Editor,
    private readonly changed: () => void,
  ) {}

  get open(): boolean {
    return this.settle !== null;
  }

  readonly ask: ApprovalPrompt = (tc, closed) =>
    new Promise((resolve) => {
      this.settle = resolve;
      this.drawn = false;
      this.mayAnswer = false;
      this.overflows = null;
      // Answered elsewhere, or the run is over: closed without a decision, never a denial.
      closed.addEventListener("abort", () => {
        if (this.settle === resolve) this.answer(undefined);
      });
      this.show(tc);
    });

  /** Before each key: the first one of a line says whether the line may be an answer. */
  beforeKey(): void {
    if (this.editor.getText() === "") this.mayAnswer = this.open && this.drawn;
  }

  /** What an entered line decides, or nothing: then it is a message. */
  decision(line: string): ApprovalDecision | undefined {
    const decision = this.open && this.mayAnswer ? parseApprovalAnswer(line) : undefined;
    this.mayAnswer = false;
    return decision;
  }

  answer(decision: ApprovalDecision | undefined): void {
    const { settle } = this;
    // An answer already typed goes with its question, or its Enter would send it as a message.
    if (this.decision(this.editor.getText()) !== undefined) this.editor.setText("");
    this.settle = null;
    this.panel.clear();
    this.changed();
    settle?.(decision);
  }

  /** PgUp and PgDn go to the call, not to the conversation, while a part of it is out of sight. */
  get scrolls(): boolean {
    return this.open && this.overflows === true;
  }

  scroll(lines: number): void {
    this.body.scrollBy(lines);
    this.changed();
  }

  private show(tc: AmspRecord<ToolCallPayload>): void {
    const text = new Text(callText(tc.payload.arguments), 2, 0);
    this.body = new ScrollView(text, { scrollbar: "hidden" });
    const title = this.t.tui.question(spellOut(tc.payload.name), (tc.origin?.length ?? 0) > 0);
    const hint: Component = {
      invalidate: () => {},
      render: (width) => {
        this.drawn = true;
        // The height is that of the frame before: another frame follows where it changes the hint.
        const room = this.body.viewportHeight;
        const overflows = room > 0 && text.render(width).length > room;
        if (overflows !== this.overflows) {
          this.body.setScrollbar(overflows ? "always" : "hidden");
          queueMicrotask(this.changed);
        }
        this.overflows = overflows;
        const { answer, finishFirst, scroll } = this.t.tui;
        const line = this.editor.getText() !== "" && !this.mayAnswer ? finishFirst : answer;
        return [dim(truncateToWidth(`${this.overflows ? `${scroll} · ` : ""}${line}`, width, "…"))];
      },
    };
    this.panel.clear();
    this.panel.addChild(new Text(`\n${yellow("●")} ${bold(title)}`, 0, 0), { shrink: 0 });
    this.panel.addChild(this.body, { shrink: 1, minSize: 1 });
    this.panel.addChild(hint, { shrink: 0 });
    this.changed();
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
      return `${spellOut(name)}: ${text.includes("\n") ? `\n${text}` : text}`;
    })
    .join("\n");
}
