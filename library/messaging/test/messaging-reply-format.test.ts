/**
 * The bridge's reply-formatting and outbound-filing pieces, on their own: text chunking,
 * one-message-per-line splitting, media type reading, the not-sent records a failed reply
 * files, and the file mentions a reply's text carries.
 *
 * - A reply is chunked at newline boundaries under the channel's cap; split one message per
 *   non-blank line (indentation and code blocks kept, CRLF read), the tail past the message cap
 *   combined rather than dropped, the cap spent on outbound messages, chunks included.
 * - Media is typed by extension (SVG stays a file) and by its bytes over any header; a download
 *   stops at the byte that crosses its cap, and a transfer dying mid-stream fails.
 * - Files that did not go out are filed one record per cause, naming every file once, scopes and
 *   console links once, and staying under the recorder's cap by giving up names first.
 * - A reply's file mentions are found however they are phrased, never outside the Workspace,
 *   in either spelling of a Windows path, deduplicated.
 */
import { describe, expect, it } from "vitest";
import { MESSAGE_MAX } from "@prismshadow/penguin-library-observability";
import {
  MESSAGING_MAX_LINE_MESSAGES,
  MESSAGING_OUTBOUND_FILE_MAX_BYTES,
  MESSAGING_OUTBOUND_IMAGE_MAX_BYTES,
  chunkMessagingText,
  messagingFilesNotSentRecords,
  splitReplyLines,
} from "../src/bridge.js";
import { messagingErrorKind } from "../src/error-kind.js";
import {
  MessagingPermissionError,
  MessagingUnsupportedError,
  collectUnderCap,
  imageMimeOfName,
  isImageFileName,
  sniffImageMime,
} from "../src/media.js";
import { replyFileMentions } from "../src/reply-files.js";

/** A PNG's magic bytes plus a little payload: enough for a data URL to be asserted verbatim. */
const IMAGE_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02, 0x03]);

describe("chunkMessagingText", () => {
  it("returns short text whole and splits long text at newline boundaries under the cap", () => {
    expect(chunkMessagingText("short")).toEqual(["short"]);
    const chunks = chunkMessagingText(`${"a".repeat(30)}\n${"b".repeat(30)}`, 40);
    expect(chunks).toEqual(["a".repeat(30), "b".repeat(30)]);
    // No usable newline: a hard split at the cap.
    const hard = chunkMessagingText("x".repeat(90), 40);
    expect(hard.map((c) => c.length)).toEqual([40, 40, 10]);
    expect(hard.join("")).toBe("x".repeat(90));
  });
});

describe("splitReplyLines", () => {
  it("makes one message per non-blank line and leaves a single line alone", () => {
    // Trailing whitespace goes with the line break it followed; the indentation in front of
    // a line is content the reader asked for.
    expect(splitReplyLines("one\n\n  two  \nthree")).toEqual(["one", "  two", "three"]);
    expect(splitReplyLines("just one line")).toEqual(["just one line"]);
    // Literal on purpose, fenced code included: the option is worth having because a reader
    // can predict what arrives, and any "smart" grouping would trade that away.
    expect(splitReplyLines("```\ncode()\n```")).toEqual(["```", "code()", "```"]);
  });

  it("keeps the indentation inside a code block and reads a CRLF reply", () => {
    // Stripping the indent would hand the chat Python that does not run — the split is a
    // split, not an edit.
    expect(splitReplyLines("```python\ndef f():\n    return 1  \n```")).toEqual([
      "```python",
      "def f():",
      "    return 1",
      "```",
    ]);
    // A CRLF reply: the CR is trailing whitespace, and a CRLF blank line is still blank.
    expect(splitReplyLines("a\r\n\r\nb\r\n")).toEqual(["a", "b"]);
  });

  it("combines the tail past the cap rather than dropping it", () => {
    const lines = Array.from({ length: 25 }, (_, i) => `l${i}`);
    const out = splitReplyLines(lines.join("\n"), 5);
    expect(out).toHaveLength(5);
    expect(out.slice(0, 4)).toEqual(["l0", "l1", "l2", "l3"]);
    // Everything from the cap on rides the last message, keeping its own line breaks — so
    // nothing is lost, which is the point of combining instead of truncating.
    expect(out[4]).toBe(lines.slice(4).join("\n"));
    expect(out.join("\n")).toBe(lines.join("\n"));
    // Exactly at the cap nothing is combined.
    expect(splitReplyLines(lines.slice(0, 5).join("\n"), 5)).toEqual(lines.slice(0, 5));
  });

  it("spends the cap on outbound MESSAGES, chunking included", () => {
    // An ordinary long answer: every line sits well under the size cap, but the combined
    // tail does not, so counting bodies would promise 20 messages and send 25 — past the
    // rate limit the cap exists to hold.
    const lines = Array.from({ length: 60 }, (_, i) => `${i}`.padEnd(500, "x"));
    const bodies = splitReplyLines(lines.join("\n"));
    const messages = bodies.flatMap((body) => chunkMessagingText(body));
    expect(messages.length).toBeLessThanOrEqual(MESSAGING_MAX_LINE_MESSAGES);
    // And still the whole reply: the budget is spent by combining, never by dropping.
    expect(messages.join("\n")).toBe(lines.join("\n"));
  });
});

describe("messaging media helpers", () => {
  it("classifies file names by extension, case-insensitively, and leaves SVG a file", () => {
    expect(imageMimeOfName("chart.PNG")).toBe("image/png");
    expect(imageMimeOfName("out/photo.jpeg")).toBe("image/jpeg");
    expect(isImageFileName("a.webp")).toBe(true);
    // Scriptable and unrenderable in both clients: it travels as an attachment.
    expect(isImageFileName("diagram.svg")).toBe(false);
    expect(isImageFileName("report.pdf")).toBe(false);
    expect(isImageFileName("Makefile")).toBe(false);
  });

  it("reads the type out of the bytes, which beats whatever a header claims", () => {
    expect(sniffImageMime(IMAGE_BYTES)).toBe("image/png");
    expect(sniffImageMime(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniffImageMime(Buffer.from("GIF89a"))).toBe("image/gif");
    // RIFF, a four-byte size field, then WEBP: the tag is split, so the sniff must skip it.
    const webp = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBPVP8 ")]);
    expect(sniffImageMime(webp)).toBe("image/webp");
    expect(sniffImageMime(Buffer.from("not an image"))).toBeNull();
  });

  it("stops a download at the byte that crosses the cap instead of buffering the rest", async () => {
    const chunks = async function* (sizes: number[]): AsyncGenerator<Uint8Array> {
      for (const size of sizes) yield Buffer.alloc(size, 0x7a);
    };
    expect((await collectUnderCap(chunks([4, 4, 2]), 10, "The image")).length).toBe(10);
    // The third chunk crosses: it is refused rather than collected and measured afterwards.
    await expect(collectUnderCap(chunks([4, 4, 4]), 10, "The image")).rejects.toThrow(
      /The image is larger than the/,
    );
  });

  it("lets a transfer that dies mid-stream fail, rather than returning the half it got", async () => {
    // The shape a real download fails in: the connection drops after some of the file has
    // already been buffered. Half an image handed on as a whole one would reach the model
    // as a corrupt picture and be answered anyway.
    const dies = async function* (): AsyncGenerator<Uint8Array> {
      yield Buffer.alloc(4, 0x7a);
      yield Buffer.alloc(4, 0x7a);
      throw new Error("socket hang up");
    };
    await expect(collectUnderCap(dies(), 1024, "The image")).rejects.toThrow("socket hang up");
  });
});

describe("messagingFilesNotSentRecords", () => {
  /** The console link Feishu hands out for `scopes`, on an app id of real length. */
  const grantUrl = (scopes: readonly string[]) =>
    `https://open.feishu.cn/app/cli_a5f8b2c3d4e6f00b/auth?q=${scopes.join(",")}&op_from=openapi&token_type=tenant`;
  /**
   * Feishu's scope denial for an upload, as larkFailure builds it off the wire (see
   * messaging-wire.test.ts): Feishu's own bilingual `msg`, verbatim, which already names the
   * scopes and the console link, then the code and a log_id that is new on every request.
   */
  const uploadDenied = (logId: number, scopes = ["im:resource:upload", "im:resource"]) =>
    new MessagingPermissionError(
      scopes,
      grantUrl(scopes),
      `Access denied. One of the following scopes is required: [${scopes.join(", ")}]. ` +
        `应用尚未开通所需的应用身份权限：[${scopes.join(", ")}]，点击链接申请并开通任一权限即可：` +
        `${grantUrl(scopes)} (code 99991672, log_id 2026091710101${logId}ABCDEF0123456789ABCD)`,
    );
  const picture = (fileName: string) => ({
    fileName,
    maxBytes: MESSAGING_OUTBOUND_IMAGE_MAX_BYTES,
    asImage: true,
  });

  it("files one record per cause, not per file, each under its own kind", () => {
    const records = messagingFilesNotSentRecords(
      "feishu",
      [picture("huge.png")],
      [
        { fileName: "a.md", err: new MessagingUnsupportedError("This channel takes no files") },
        { fileName: "b.md", err: new Error("socket hang up") },
        { fileName: "c.png", err: uploadDenied(1) },
        { fileName: "d.md", err: new MessagingUnsupportedError("This channel takes no files") },
      ],
    );
    // The causes somebody has to act on come first: the three send failures share a code, and
    // the recorder keeps only the first same-code record inside its window.
    expect(
      records.map((record) => [
        record.code,
        messagingErrorKind(record.err, record.code),
        record.err.message,
      ]),
    ).toEqual([
      [
        "messaging_file_send_failed",
        "unexpected",
        '"c.png" was not sent to the feishu chat: this bot\'s app is missing a permission.\n' +
          "im:resource:upload, im:resource\n" +
          grantUrl(["im:resource:upload", "im:resource"]),
      ],
      [
        "messaging_file_send_failed",
        "unexpected",
        '"b.md" was not sent to the feishu chat: socket hang up',
      ],
      [
        "messaging_file_send_failed",
        "expected",
        '2 files were not sent to the feishu chat: "a.md", "d.md"\nThis channel takes no files',
      ],
      [
        "messaging_file_too_large",
        "expected",
        '"huge.png" was not sent to the feishu chat: it is larger than the 10MB limit for a picture',
      ],
    ]);
  });

  it("names every file once, then the reason they share, or a line each where it differs", () => {
    const messages = (
      oversize: Parameters<typeof messagingFilesNotSentRecords>[1],
      refused: Parameters<typeof messagingFilesNotSentRecords>[2],
    ): string[] =>
      messagingFilesNotSentRecords("telegram", oversize, refused).map(
        (record) => record.err.message,
      );
    expect(
      messages(
        [],
        ["a.md", "b.md", "c.md"].map((fileName) => ({
          fileName,
          err: new Error("upload rejected"),
        })),
      ),
    ).toEqual([
      '3 files were not sent to the telegram chat: "a.md", "b.md", "c.md"\nupload rejected',
    ]);
    expect(
      messages(
        [],
        [
          { fileName: "a.md", err: new Error("Request Entity Too Large") },
          { fileName: "b.md", err: new Error("socket hang up") },
        ],
      ),
    ).toEqual([
      '2 files were not sent to the telegram chat: "a.md", "b.md"\n' +
        '"a.md": Request Entity Too Large\n' +
        '"b.md": socket hang up',
    ]);
    expect(messages([picture("a.png"), picture("b.png")], [])).toEqual([
      '2 files were not sent to the telegram chat: "a.png", "b.png"\n' +
        "each is larger than the 10MB limit for a picture",
    ]);
    // A picture and a document are held back by different ceilings, so each names its own.
    expect(
      messages(
        [
          picture("chart.png"),
          { fileName: "dump.csv", maxBytes: MESSAGING_OUTBOUND_FILE_MAX_BYTES, asImage: false },
        ],
        [],
      ),
    ).toEqual([
      '2 files were not sent to the telegram chat: "chart.png", "dump.csv"\n' +
        '"chart.png": larger than the 10MB limit for a picture\n' +
        '"dump.csv": larger than the 30MB limit for a file',
    ]);
  });

  it("names every file a permission held back, then lists its scopes and console links once", () => {
    const files = ["chart.png", "notes.md", "data.csv"];
    const [record] = messagingFilesNotSentRecords(
      "feishu",
      [],
      [
        { fileName: "chart.png", err: uploadDenied(1) },
        { fileName: "notes.md", err: uploadDenied(2) },
        { fileName: "data.csv", err: uploadDenied(3, ["im:resource"]) },
      ],
    );
    const text = record!.err.message;
    // Nothing Feishu said is quoted: its sentence repeats the fix and its log_id differs on every
    // request, so quoting it gave each file its own line and ran the record into the cap.
    expect(text).toBe(
      '3 files were not sent to the feishu chat: "chart.png", "notes.md", "data.csv"\n' +
        "this bot's app is missing a permission.\n" +
        "im:resource:upload, im:resource\n" +
        `${grantUrl(["im:resource:upload", "im:resource"])}\n` +
        grantUrl(["im:resource"]),
    );
    expect(text.length).toBeLessThanOrEqual(MESSAGE_MAX);
    const occurrences = (part: string): number => text.split(part).length - 1;
    expect(occurrences("im:resource:upload, im:resource")).toBe(1);
    expect(occurrences(grantUrl(["im:resource:upload", "im:resource"]))).toBe(1);
    expect(occurrences(grantUrl(["im:resource"]))).toBe(1);
    for (const fileName of files) expect(occurrences(`"${fileName}"`)).toBe(1);
  });

  it("stays under the recorder's cap, giving up names before any reason", () => {
    // The recorder cuts a long message from its end, which is where the reasons are.
    const names = ["a", "b", "c", "d", "e"].map((letter) => `${letter.repeat(120)}.md`);
    const [shared] = messagingFilesNotSentRecords(
      "wechat",
      [],
      names.map((fileName) => ({ fileName, err: new Error("upload rejected") })),
    );
    const sharedText = shared!.err.message;
    expect(sharedText.length).toBeLessThanOrEqual(MESSAGE_MAX);
    // The reason whole; the list cut short, and marked as cut.
    expect(sharedText.endsWith('", …\nupload rejected')).toBe(true);
    expect(sharedText).toContain(`"${names[0]}", `);
    expect(sharedText).not.toContain(names[4]);

    // Reasons too long to fit even without the list are cut alike, so every file keeps its
    // line, its name and the start of its reason.
    const files = ["chart.png", "notes.md", "data.csv", "report.pdf", "summary.md"];
    const [perFile] = messagingFilesNotSentRecords(
      "feishu",
      [],
      files.map((fileName, i) => ({
        fileName,
        err: new Error(
          `Upload failed (log_id ${i}): ${"The platform answered 502 Bad Gateway. ".repeat(6)}`,
        ),
      })),
    );
    const perFileText = perFile!.err.message;
    expect(perFileText.length).toBeLessThanOrEqual(MESSAGE_MAX);
    expect(perFileText.startsWith("5 files were not sent to the feishu chat: …\n")).toBe(true);
    for (const fileName of files) {
      expect(perFileText).toContain(`\n"${fileName}": Upload failed (log_id `);
    }

    // A lone file has no list to give up: its reason is cut, and marked as cut.
    const [lone] = messagingFilesNotSentRecords(
      "telegram",
      [],
      [{ fileName: "a.md", err: new Error("x".repeat(600)) }],
    );
    expect(lone!.err.message.length).toBeLessThanOrEqual(MESSAGE_MAX);
    expect(lone!.err.message.startsWith('"a.md" was not sent to the telegram chat: xxx')).toBe(
      true,
    );
    expect(lone!.err.message.endsWith("x…")).toBe(true);
  });
});

describe("replyFileMentions", () => {
  const WS = "/data/ws";
  /** Just the deliverable half: the resolvable mentions, in order. */
  const paths = (text: string, workspace = WS): (string | null)[] =>
    replyFileMentions(text, workspace)
      .map((m) => m.rel)
      .filter((rel) => rel !== null);

  // The regression that matters: this rule used to read inline-code spans only, which is
  // what the Web App's file card does. Applied to a chat it delivered almost nothing — a
  // model that writes a filename in a sentence, which is most of them, named no file at
  // all. Each line below is a way a reply really does hand a file over.
  it("finds a mentioned path however the reply happens to phrase it", () => {
    const cases: Array<[string, string[]]> = [
      ["Done — the chart is `chart.png`.", ["chart.png"]],
      ["Saved to `/data/ws/out/chart.png`.", ["out/chart.png"]],
      ["I've written the chart to chart.png for you.", ["chart.png"]],
      ["Saved it at /data/ws/out/chart.png — take a look.", ["out/chart.png"]],
      ["The report is report.md.", ["report.md"]],
      ["图表已生成：/data/ws/chart.png。", ["chart.png"]],
      ["已经把图表保存为 chart.png，请查收。", ["chart.png"]],
      ["Wrote **chart.png** to the workspace.", ["chart.png"]],
      ["See [the chart](chart.png).", ["chart.png"]],
      ["The chart (chart.png) is ready.", ["chart.png"]],
      ['Saved as "chart.png".', ["chart.png"]],
      ["- chart.png\n- report.md", ["chart.png", "report.md"]],
      // A leading dot is part of the path, not prose punctuation: stripping it turned
      // `./chart.png` into an absolute path outside the Workspace and `.eslintrc.json`
      // into a file that is not there.
      ["Saved to ./chart.png for you.", ["chart.png"]],
      ["See ./out/chart.png", ["out/chart.png"]],
      ["Config is in .eslintrc.json now.", [".eslintrc.json"]],
    ];
    for (const [text, expected] of cases) {
      expect(paths(text), text).toEqual(expected);
    }
  });

  it("still refuses what is not a Workspace file, which is what keeps the loose rule safe", () => {
    for (const text of [
      "See https://example.com/logo.png for the original.",
      "Check www.example.com/x.png.",
      "Upgraded to v1.2 and 3.14 today.",
      // Escapes are refused here as well as by the file service behind it.
      "Read ../../etc/passwd earlier.",
      "Compared against /etc/hostname just now.",
      "Config lives at ~/.penguinrc.toml.",
    ]) {
      expect(paths(text), text).toEqual([]);
    }
  });

  it("reads a Windows Workspace's path in either spelling, and dedupes on the result", () => {
    // core spells model-visible paths with "/" while path.join produces "\\"; the same file
    // named both ways is one file, and must not be sent twice.
    expect(paths("Wrote C:\\ws\\out\\chart.png just now.", "C:\\ws")).toEqual(["out/chart.png"]);
    expect(paths("Wrote C:/ws/out/chart.png, i.e. C:\\ws\\out\\chart.png.", "C:\\ws")).toEqual([
      "out/chart.png",
    ]);
  });
});
