/**
 * Reading a record's payload: the kind checks and field reads the engine and its helpers share.
 * Pure.
 */
import type { AmspRecord, TextPayload } from "@prismshadow/amsp/records";

const typeOf = (record: AmspRecord): string | undefined =>
  (record.payload as { type?: string }).type;

/** A text message, whoever sent it. */
export const isText = (record: AmspRecord): boolean => typeOf(record) === "text";

/** An image the input carries by URL. */
export const isImage = (record: AmspRecord): boolean => typeOf(record) === "image_url";

/** A tool's output, which pairs with a call of one context and means nothing in another. */
export const isToolOutput = (record: AmspRecord): boolean => typeOf(record) === "tool_call_output";

/** The text of a text message. */
export const textOf = (record: AmspRecord): string => (record.payload as TextPayload).text;

/** The `tool_call_id` a call or an output carries. */
export const toolCallIdOf = (record: AmspRecord): string | undefined =>
  (record.payload as { tool_call_id?: string }).tool_call_id;

/** What a thrown value says: an Error's message, anything else as a string. */
export function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
