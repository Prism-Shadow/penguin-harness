/**
 * The steering queue: user messages sent while a Task runs, held until the next request's
 * input is assembled and taken out as standalone `[user_steering]` user messages.
 */
import { userText } from "@prismshadow/amsp/records";
import type { AmspRecord, TextSender } from "@prismshadow/amsp/records";
import { userSteeringText } from "@prismshadow/amsp/markers";

const isImage = (msg: AmspRecord): boolean =>
  (msg.payload as { type?: string }).type === "image_url";

/** Whether a message carries steering of its own — an image, or text that isn't blank. */
export function carriesSteering(msg: AmspRecord): boolean {
  const p = msg.payload as { type?: string; text?: string };
  return p.type === "image_url" || (p.type === "text" && (p.text ?? "").trim().length > 0);
}

export class SteeringQueue {
  private entries: AmspRecord[][] = [];

  /** `foldInputImages`: the adapter for a model without vision (see ContextEngineDeps.foldInputImages). */
  constructor(
    private readonly foldInputImages?: (messages: AmspRecord[]) => Promise<AmspRecord[] | null>,
  ) {}

  /** Whether an entry is waiting to be delivered. */
  get waiting(): boolean {
    return this.entries.length > 0;
  }

  push(input: AmspRecord[]): void {
    this.entries.push(input);
  }

  /** Takes back the entry that is exactly `input` (matched by identity); false once it was delivered or dropped. */
  withdraw(input: AmspRecord[]): boolean {
    const at = this.entries.indexOf(input);
    if (at < 0) return false;
    this.entries.splice(at, 1);
    return true;
  }

  /** Drops what is still waiting: a run that exits delivers nothing more. */
  clear(): void {
    this.entries = [];
  }

  /**
   * Empties the queue into the messages that deliver it: one `[user_steering]` user message
   * per entry, in arrival order, each followed by its images. An entry is gone from the queue
   * before its images are folded, so one taken here can no longer be withdrawn.
   */
  async take(): Promise<AmspRecord[]> {
    const taken = this.entries;
    this.entries = [];
    const messages: AmspRecord[] = [];
    for (const input of taken) messages.push(...(await this.messagesOf(input)));
    return messages;
  }

  /**
   * One entry as the messages carrying it: its user text collected into the
   * `[user_steering]`-wrapped message, followed by everything else it held — the images, on a
   * vision model. That is the shape a Prompt uses, so the LLM client, the Trace and replay
   * already know it.
   *
   * The fold runs **before** the wrapping so the images land inside the block:
   * `parseUserSteeringText` only recognizes a text that is exactly one block, and anything
   * appended after the closing tag would cost the message its steering identity — every render
   * layer would read it as a new Task.
   */
  private async messagesOf(input: AmspRecord[]): Promise<AmspRecord[]> {
    // No images, no fold: an image-free steering message is the same message either way.
    const folded = input.some(isImage) ? await this.foldInputImages?.(input) : null;
    const messages = folded ?? input;
    const texts: string[] = [];
    // The delivered message keeps the queued input's sender: a parent agent steering its child
    // records as "parent_agent" in the child's Trace, while human steering keeps the field
    // absent — origin stays a structural fact.
    let sender: TextSender | undefined;
    const rest: AmspRecord[] = [];
    for (const msg of messages) {
      const p = msg.payload as { type?: string; role?: string; text?: string; sender?: TextSender };
      if (p.type === "text" && p.role === "user") {
        texts.push(p.text ?? "");
        sender ??= p.sender;
      } else rest.push(msg);
    }
    // The adapter is public API, so a third-party one can return something else, and both ways
    // it can break lose the picture: an image that survived the fold goes to the one model
    // known to refuse it, and no text at all means the images were dropped rather than written
    // down as paths. Name the contract instead of delivering a steering message that lost what
    // it was sent to carry.
    if (folded && (rest.some(isImage) || texts.length === 0)) {
      throw new Error("foldInputImages must return the input's images folded into a user text.");
    }
    return [userText(userSteeringText(texts.join("\n\n")), sender), ...rest];
  }
}
