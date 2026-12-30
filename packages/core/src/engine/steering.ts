/**
 * How a steering input — a user message sent while a Task runs — becomes request input. The
 * queue itself is the engine's.
 */
import { userSteeringText } from "@prismshadow/amsp/markers";
import { userText } from "@prismshadow/amsp/records";
import type { AmspRecord, TextSender } from "@prismshadow/amsp/records";
import { isImage } from "./payloads.js";
import type { ContextEngineDeps } from "./types.js";

/** Whether a message carries steering of its own — an image, or text that isn't blank. */
export function carriesSteering(record: AmspRecord): boolean {
  const p = record.payload as { type?: string; text?: string };
  return p.type === "image_url" || (p.type === "text" && (p.text ?? "").trim().length > 0);
}

/** Whether a message is an image that still carries its bytes inline (a `data:` URL). */
function carriesInlineImage(record: AmspRecord): boolean {
  const url = (record.payload as { image_url?: unknown }).image_url;
  return isImage(record) && typeof url === "string" && url.startsWith("data:");
}

/**
 * One queued steering input -> the messages carrying it: its user text collected into the
 * `[user_steering]`-wrapped message, followed by everything else it held — the image
 * references, on a vision model. That is the shape a Prompt uses, so every consumer down the
 * line — LLM client, Trace, replay — already knows it.
 *
 * When `fold` is given, an input with images goes through it **before** the wrapping so the
 * images' path lines land inside the block: `parseUserSteeringText` only
 * recognizes a text that is exactly one block, and anything appended after the closing tag
 * would cost the message its steering identity — every render layer would read it as a new
 * Task.
 */
export async function steeringMessages(
  input: AmspRecord[],
  fold: ContextEngineDeps["foldInputImages"],
  annotate?: ContextEngineDeps["annotateSteering"],
): Promise<AmspRecord[]> {
  // No images, no fold: an image-free steering message is the same message either way.
  const folded = input.some(isImage) ? await fold?.(input) : null;
  const texts: string[] = [];
  // The delivered message keeps the queued input's sender: a parent agent steering its child
  // (input_subagent) records as "parent_agent" in the child's Trace, while human steering
  // keeps the field absent — origin stays a structural fact.
  let sender: TextSender | undefined;
  const rest: AmspRecord[] = [];
  for (const record of folded ?? input) {
    const p = record.payload as {
      type?: string;
      role?: string;
      text?: string;
      sender?: TextSender;
    };
    if (p.type === "text" && p.role === "user") {
      texts.push(p.text ?? "");
      sender ??= p.sender;
    } else rest.push(record);
  }
  // `foldInputImages` is public API, so a third-party adapter can return something else, and
  // both ways it can break lose the picture: an image that kept its bytes is the very copy the
  // fold exists to keep out of the Trace (an image it keeps for a vision model is a reference),
  // and no text at all means the images were dropped rather than written down as paths. Name
  // the contract instead of delivering a steering message that lost what it was sent to carry.
  if (folded && (rest.some(carriesInlineImage) || texts.length === 0)) {
    throw new Error("foldInputImages must return the input's images folded into a user text.");
  }
  let text = texts.join("\n\n");
  if (sender === undefined || sender === "user") text = (await annotate?.(text)) ?? text;
  return [userText(userSteeringText(text), sender), ...rest];
}
