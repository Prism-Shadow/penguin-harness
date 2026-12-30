/**
 * Which evolution cards of a reply a run really reported. Self-Evolution Mode writes the card and
 * has the main Agent copy it into its reply, so what stands in the reply is only the model's word.
 * A card counts when the mode handed the same one over in the same turn: in the message its stop
 * hook sent, or in what its own `take` command printed. Every other output may be of the Agent's
 * making, and a card repeated from an earlier turn may pass for the result of a new run.
 *
 * What is shown is the mode's copy, not the reply's: a sentence of it may come out reworded there,
 * and even then no figure is the Agent's.
 */
import { parseFloe } from "./parser.js";
import type { FloeElement, FloeExpr, FloeNode } from "./types.js";

/** What a turn holds before a reply that the model did not write. */
export type TurnInput =
  /** A message of the harness: a stop hook's `continue`. */
  | { kind: "harness"; text: string }
  /** A finished tool call. `rest` fetches the output where only a part of it is at hand. */
  | { kind: "tool"; name: string; arguments: string; output: string; rest?: () => void };

/** How the mode's own messages begin. */
const MODE_MESSAGE = /^(?:Self-evolution|RSI Loop): /;
const LAUNCHER = /[\\/]scratchpad[\\/][\w.-]+[\\/]evolve[\\/]evolve(?:\.cmd)?$/;

/** Whether a tool call ran the mode's `take`, and nothing beside it that could print a card. */
function isTake(name: string, args: string): boolean {
  if (name !== "exec_command") return false;
  let command: unknown;
  try {
    const read = JSON.parse(args) as { cmd?: unknown; command?: unknown } | null;
    command = read?.cmd ?? read?.command;
  } catch {
    return false;
  }
  if (typeof command !== "string") return false;
  // A change of folder prints nothing, `&` is how PowerShell calls a quoted path.
  const call = command
    .trim()
    .replace(/^cd (?:"[^"]*"|'[^']*'|[^\s"']+)\s*&&\s*/, (cd) => (/[;|<>$`\n]/.test(cd) ? cd : ""))
    .replace(/^& /, "")
    .replace(/ 2>&1$/, "");
  const [, quoted, bare] = /^(?:"([^"]+)"|([^\s"']+)) take$/.exec(call) ?? [];
  const file = quoted ?? bare ?? "";
  return !/[;|&<>$`\n]/.test(file) && LAUNCHER.test(file);
}

function cardsIn(text: string): Evolution[] {
  return [...text.matchAll(/^[ \t]*<Evolution(?=[\s/>])/gm)].flatMap(({ index }) => {
    const card = parseFloe(text.slice(index)).nodes[0];
    return card?.kind === "element" && card.name === "Evolution" ? [card as Evolution] : [];
  });
}

type Evolution = FloeElement<"Evolution">;

/** The attributes that hold sentences. The mode lets a word in them come out differently. */
const SENTENCES: ReadonlySet<string> = new Set(["better", "causes", "rejected"]);

const written = (expr: FloeExpr | undefined): string | undefined =>
  JSON.stringify(expr, (_, value: unknown) =>
    typeof value === "string" ? value.replace(/\s+/g, "") : value,
  );

/** Whether a reply's card is `card`, or while its tag is still being written may yet become it. */
function agrees(node: FloeElement, card: Evolution): boolean {
  const names = Object.keys(node.attrs);
  // The last attribute of an open tag may have come in half.
  const sure = node.tagDone ? names : names.slice(0, -1);
  return (
    (!node.tagDone || names.length === Object.keys(card.attrs).length) &&
    sure.every(
      (name) =>
        Object.hasOwn(card.attrs, name) &&
        (SENTENCES.has(name) || written(node.attrs[name]) === written(card.attrs[name])),
    )
  );
}

/** The cards a run handed over in one turn, against which the turn's replies are read. */
export class Reported {
  /** A node keeps the same stand-in for as long as it stays the same, so it is drawn once. */
  private readonly kept = new WeakMap<FloeElement, FloeElement | null>();

  constructor(
    private readonly cards: readonly Evolution[],
    /**
     * Fetches what the mode printed where only a part of it is at hand (TurnInput); until then no
     * card is ruled out, and none is shown. Absent when all of it is there.
     */
    readonly rest?: () => void,
  ) {}

  /** The nodes without every card the run did not report. */
  keep(nodes: readonly FloeNode[]): readonly FloeNode[] {
    let same = true;
    const out = nodes.flatMap((node): readonly FloeNode[] => {
      const kept = node.kind === "markdown" ? node : this.element(node);
      if (kept !== node) same = false;
      return kept === null ? [] : [kept];
    });
    return same ? nodes : out;
  }

  private element(node: FloeElement): FloeElement | null {
    if (node.name !== "Evolution") {
      const children = this.keep(node.children);
      return children === node.children ? node : { ...node, children };
    }
    let kept = this.kept.get(node);
    if (kept === undefined) {
      kept = this.card(node);
      this.kept.set(node, kept);
    }
    return kept;
  }

  private card(node: FloeElement): FloeElement | null {
    const { id, line } = node;
    const card = this.cards.find((each) => agrees(node, each));
    if (card !== undefined && node.tagDone) return { ...card, id, line };
    // Still to be written or to be compared: a place with nothing in it that could be read.
    return card !== undefined || this.rest !== undefined
      ? { ...node, open: true, tagDone: false, attrs: {} }
      : null;
  }
}

/** What the run reported in a turn. */
export function reportedIn(turn: readonly TurnInput[]): Reported {
  const own = turn.filter((input) =>
    input.kind === "harness" ? MODE_MESSAGE.test(input.text) : isTake(input.name, input.arguments),
  );
  return new Reported(
    own.flatMap((input) => cardsIn(input.kind === "harness" ? input.text : input.output)),
    own.flatMap((input) => (input.kind === "tool" && input.rest ? [input.rest] : []))[0],
  );
}

/** A record of a conversation, as far as it is read here. */
interface ConversationRecord {
  type: string;
  payload: unknown;
  /** The subagents a record came through; absent for the conversation's own. */
  origin?: readonly unknown[] | undefined;
}

/**
 * The turn a conversation is in, from its records as they pass: for a surface that prints replies
 * one after another (a terminal, a messaging channel). A person's message begins a turn, and so
 * does one of the mode's; a subagent's conversation is one of its own.
 */
export class TurnReader {
  private readonly turns = new Map<string, TurnInput[]>();
  private readonly calls = new Map<string, { name: string; arguments: string }>();

  read({ type, payload, origin }: ConversationRecord): void {
    if (type !== "model_msg") return;
    const p = payload as Readonly<Record<string, string | undefined>>;
    const from = JSON.stringify(origin ?? []);
    const call = `${from} ${p.tool_call_id}`;
    if (p.type === "tool_call") {
      this.calls.set(call, { name: p.name ?? "", arguments: p.arguments ?? "" });
    } else if (p.type === "tool_call_output") {
      const made = this.calls.get(call);
      this.calls.delete(call);
      if (made !== undefined && isTake(made.name, made.arguments))
        this.turn(from).push({ kind: "tool", ...made, output: p.output ?? "" });
    } else if (p.type === "text" && p.role === "user") {
      const text = p.text ?? "";
      const mode = p.sender === "harness" && MODE_MESSAGE.test(text);
      // Other messages of the harness, and what a person says while the turn runs, leave it open.
      if (!mode && (p.sender === "harness" || text.startsWith("[user_steering]"))) return;
      this.turns.set(from, mode ? [{ kind: "harness", text }] : []);
    }
  }

  /** What was reported in the current turn of the conversation, or of a subagent's. */
  reported(origin?: readonly unknown[]): Reported {
    return reportedIn(this.turns.get(JSON.stringify(origin ?? [])) ?? []);
  }

  private turn(from: string): TurnInput[] {
    const turn = this.turns.get(from) ?? [];
    this.turns.set(from, turn);
    return turn;
  }
}
