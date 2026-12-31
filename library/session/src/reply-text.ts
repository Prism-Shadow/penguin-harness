/**
 * A reply as plain text, on the server (PRFC-0060): what messaging sends and what a terminal
 * prints (`?replies=plain` on a Session's stream and messages). A plugin that brings a language
 * of its own for replies contributes `ReplyTextModule.plain`; the first in `order` reads every
 * reply. While none does, the tags nobody draws are left out (plain-reply.ts).
 */
import {
  Interface,
  Module,
  Provide,
  type ClassCtx,
  type Slot,
} from "@prismshadow/penguin-core/plugin";
import type { AmspRecord } from "@prismshadow/penguin-core";
import { a2uiAsText } from "./a2ui-text.js";
import { plainTextStream, withoutUndrawnTags, type PlainTextStream } from "./plain-reply.js";

export type { PlainTextStream };

/** The code half of `ReplyTextModule.plain`. */
export interface ReplyPlainText {
  /**
   * One reply as it arrives. `push` gives what can be shown now and holds back only what is not
   * whole yet; everything given, one after the other, is the reply as Markdown without tags.
   * `lang` is the reader's, when known.
   */
  stream(lang?: string): PlainTextStream;
}

export interface ReplyTextSlots {
  /** Reads replies as text; the first contributor in `order` reads them all. */
  plain: Slot<{ order: number }, ReplyPlainText>;
}

@Interface()
export abstract class ReplyText {
  /** One reply as it arrives. */
  abstract stream(): PlainTextStream;
  /** A whole reply. */
  abstract plain(text: string): string;
}

const HAN = /\p{Script=Han}/u;
const NOTE = {
  zh: "（这条回复有部分内容需要相应插件才能显示。）",
  en: "(Part of this reply needs a plugin to be shown.)",
};

/** The host's own reading: the reply without its tags, and a line at the end when something is missing. */
function hostStream(): PlainTextStream {
  return plainTextStream((source, done) => {
    const { text, incomplete } = withoutUndrawnTags(source, done);
    if (!done || !incomplete) return text;
    const gap = /\n*$/.exec(text)![0].length;
    return `${text}${"\n".repeat(Math.max(0, 2 - gap))}${HAN.test(source) ? NOTE.zh : NOTE.en}`;
  });
}

export class ReplyTextService {
  constructor(private readonly contributed: ReplyPlainText | undefined) {}

  stream(): PlainTextStream {
    const reply = this.contributed?.stream() ?? hostStream();
    const old = plainTextStream(a2uiAsText);
    return {
      push: (delta) => reply.push(old.push(delta)),
      end: () => reply.push(old.end()) + reply.end(),
    };
  }

  plain(text: string): string {
    const stream = this.stream();
    return stream.push(text) + stream.end();
  }
}

@Module({})
export class ReplyTextModule {
  @Provide() replyText!: ReplyText;
  setup({ contributions }: ClassCtx) {
    const [first] = [...(contributions.plain ?? [])].sort(
      (a, b) => (a.data as { order: number }).order - (b.data as { order: number }).order,
    );
    this.replyText = new ReplyTextService(first?.code as ReplyPlainText | undefined);
  }
}

/**
 * Rewrites one reader's records, in their order: the assistant's text, whole or arriving, becomes
 * plain. Text held back while a block is open is given with the text that follows or, at the
 * latest, when the reply stops. Every other record passes as it is.
 */
export function plainReplyRecords(replies: ReplyText): <M extends AmspRecord>(record: M) => M {
  /** The reply that is arriving, by the chain of Sessions it comes from. */
  const arriving = new Map<string, PlainTextStream>();
  return (record) => {
    if (record.type !== "model_msg") return record;
    const payload = record.payload as {
      type?: string;
      role?: string;
      event_type?: string;
      text?: string;
    };
    if (payload.type === "text" && payload.role === "assistant") {
      return { ...record, payload: { ...payload, text: replies.plain(payload.text ?? "") } };
    }
    if (payload.type !== "partial_text") return record;
    const from = record.origin?.join("/") ?? "";
    if (payload.event_type === "start") arriving.delete(from);
    const reply = arriving.get(from) ?? replies.stream();
    arriving.set(from, reply);
    let text = reply.push(payload.text ?? "");
    if (payload.event_type === "stop") {
      text += reply.end();
      arriving.delete(from);
    }
    return { ...record, payload: { ...payload, text } };
  };
}
