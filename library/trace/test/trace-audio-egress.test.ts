/**
 * A user audio clip recorded by reference (PRFC-0041) never leaves as a reference: the Agent API's
 * full read and stream frames, and a windowed page, carry it as zero bytes (`data: ""`), while
 * the Trace keeps the reference and every other record goes out as it is.
 */
import { describe, expect, it } from "vitest";
import { inlineData, userText } from "@prismshadow/penguin-core";
import type { AmspRecord } from "@prismshadow/penguin-core";
import type { HistoryMessage } from "../src/trace.js";
import { withImagesByReference, withScratchpadImageUrls } from "../src/trace-images.js";

const SID = "session-20261211-000000-abcd";
const at = { fileIndex: 0, ordinal: 3 };

describe("audio references on the way out", () => {
  it("a referenced clip goes out as zero bytes, and the recorded record is unchanged", () => {
    const recorded = inlineData("user", "penguin-file:upload-0000000a.wav", "audio/wav");
    const framed = withScratchpadImageUrls(SID, recorded);
    expect(framed.payload).toMatchObject({ type: "inline_data", mime_type: "audio/wav", data: "" });
    expect(recorded.payload).toMatchObject({ data: "penguin-file:upload-0000000a.wav" });

    const paged = withImagesByReference(SID, { ...recorded, tracePosition: at } as HistoryMessage);
    expect(paged.payload).toMatchObject({ data: "" });
    expect(paged.tracePosition).toEqual(at);
  });

  it("inline audio bytes, assistant data and text go out as they are", () => {
    const records: AmspRecord[] = [
      inlineData("user", "UklGRg==", "audio/wav"),
      inlineData("assistant", "penguin-file:upload-0000000b.wav", "audio/wav"),
      userText("hello"),
    ];
    for (const record of records) {
      expect(withScratchpadImageUrls(SID, record)).toEqual(record);
    }
  });
});
