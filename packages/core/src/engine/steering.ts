/**
 * How a steering input — a user message sent while a Task runs — becomes request input. The
 * queue itself is the engine's.
 */
import { userSteeringText } from "@prismshadow/amsp/markers";
import { isUserAudioRecord, parseAudioFileReference, userText } from "@prismshadow/amsp/records";
import type { AmspRecord, TextSender } from "@prismshadow/amsp/records";
import { withMessageId } from "../internal/session-support.js";
import { isImage } from "./payloads.js";
import type { ContextEngineDeps } from "./types.js";

/** Whether a message carries steering of its own — an image, an audio clip, or text that isn't blank. */
export function carriesSteering(record: AmspRecord): boolean {
  const p = record.payload as { type?: string; text?: string };
  return isAttachment(record) || (p.type === "text" && (p.text ?? "").trim().length > 0);
}

/** What the fold writes to the scratchpad: an image or an audio clip. */
function isAttachment(record: AmspRecord): boolean {
  return isImage(record) || isUserAudioRecord(record);
}

/** Whether a message still carries its bytes inline: an image as a `data:` URL, a clip as base64. */
function carriesBytes(record: AmspRecord): boolean {
  if (isUserAudioRecord(record)) return parseAudioFileReference(record.payload.data) === null;
  const url = (record.payload as { image_url?: unknown }).image_url;
  return isImage(record) && typeof url === "string" && url.startsWith("data:");
}

/**
 * One queued steering input -> the messages carrying it: its user text collected into the
 * `[user_steering]`-wrapped message, followed by everything else it held — the image
 * and audio references, on a model that takes them. That is the shape a Prompt uses, so every consumer down the
 * line — LLM client, Trace, replay — already knows it.
 *
 * When `fold` is given, an input with images or clips goes through it **before** the wrapping so
 * their path lines land inside the block: `parseUserSteeringText` only
 * recognizes a text that is exactly one block, and anything appended after the closing tag
 * would cost the message its steering identity — every render layer would read it as a new
 * Task.
 */
export async function steeringMessages(
  input: AmspRecord[],
  fold: ContextEngineDeps["foldInputImages"],
): Promise<AmspRecord[]> {
  // Nothing attached, no fold: it would be the same message either way.
  const folded = input.some(isAttachment) ? await fold?.(input) : null;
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
  // both ways it can break lose the attachment: one that kept its bytes is the very copy the
  // fold exists to keep out of the Trace (one it keeps for the model is a reference),
  // and no text at all means the attachments were dropped rather than written down as paths. Name
  // the contract instead of delivering a steering message that lost what it was sent to carry.
  if (folded && (rest.some(carriesBytes) || texts.length === 0)) {
    throw new Error(
      "foldInputImages must return the input's images and audio clips folded into a user text.",
    );
  }
  const text = userText(userSteeringText(texts.join("\n\n")), sender);
  return [withMessageId(text, input), ...rest];
}
