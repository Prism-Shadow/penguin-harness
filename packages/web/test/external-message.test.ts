/**
 * Native external IM message envelope parser & stream-model integration tests
 * (QQ, Feishu, Telegram, Discord).
 */
import { describe, expect, it } from "vitest";
import { createStreamModel, pushMessage } from "../src/lib/amsp/stream-model";
import { parseExternalMessage } from "../src/lib/amsp/external-message";

const HEX_A = "a".repeat(64);
const HEX_B = "b".repeat(64);
const HEX_C = "c".repeat(64);
const HEX_D = "d".repeat(64);

function makeUserTextRecord(text: string) {
  return {
    type: "model_msg" as const,
    timestamp: "2026-12-18T10:00:00Z",
    payload: {
      role: "user" as const,
      type: "text" as const,
      text,
    },
  };
}

describe("parseExternalMessage", () => {
  it("parses legacy QQ preview group & DM envelopes with ephemeral per-scope member numbering", () => {
    const model = createStreamModel();
    const raw1 = JSON.stringify({
      origin: { scope: "qq1/four", scopeId: HEX_A, eventId: HEX_B, kind: "group", mentioned: true },
      sender: HEX_C,
      text: "今天发布几点开始？",
    });
    const raw2 = JSON.stringify({
      origin: { scope: "qq1/four", scopeId: HEX_A, eventId: HEX_D, kind: "group", mentioned: true },
      sender: HEX_D,
      text: "下午三点。",
    });
    const raw3 = JSON.stringify({
      origin: {
        scope: "qq1/four",
        scopeId: HEX_A,
        eventId: "1".repeat(64),
        kind: "group",
        mentioned: true,
      },
      sender: HEX_C,
      text: "收到！",
    });
    const dmRaw = JSON.stringify({
      origin: {
        scope: "qq1/dm",
        scopeId: HEX_B,
        eventId: "2".repeat(64),
        kind: "private",
        mentioned: false,
      },
      sender: HEX_C,
      text: "私聊测试",
    });

    const m1 = parseExternalMessage(model, { role: "user", type: "text", text: raw1 });
    const m2 = parseExternalMessage(model, { role: "user", type: "text", text: raw2 });
    const m3 = parseExternalMessage(model, { role: "user", type: "text", text: raw3 });
    const dm = parseExternalMessage(model, { role: "user", type: "text", text: dmRaw });

    expect(m1).toMatchObject({
      platform: "qq",
      platformLabel: "QQ",
      chatKind: "group",
      chatLabel: "4 人群",
      memberLabel: "成员 1",
      headerLabel: "4 人群 · 成员 1",
      mentioned: true,
      body: "今天发布几点开始？",
    });
    expect(m2?.memberLabel).toBe("成员 2");
    expect(m3?.memberLabel).toBe("成员 1");
    expect(dm).toMatchObject({
      platform: "qq",
      chatKind: "private",
      chatLabel: "私聊",
      headerLabel: "私聊",
      mentioned: false,
      body: "私聊测试",
    });
    expect(dm?.memberLabel).toBeUndefined();
  });

  it("parses Feishu, Telegram (with topic), Discord, and [external_im_message]-prefixed envelopes", () => {
    const model = createStreamModel();
    const feishu = parseExternalMessage(model, {
      role: "user",
      type: "text",
      text: JSON.stringify({
        platform: "feishu",
        origin: {
          scope: "feishu/bot1/oc_123",
          scopeId: "oc_123",
          eventId: "om_001",
          kind: "group",
          mentioned: true,
          chatLabel: "研发同步群",
        },
        sender: "ou_alice",
        text: "请总结今天的变更",
      }),
    });
    expect(feishu).toMatchObject({
      platform: "feishu",
      platformLabel: "飞书",
      chatLabel: "研发同步群",
      memberLabel: "成员 1",
      headerLabel: "研发同步群 · 成员 1",
    });

    const tg = parseExternalMessage(model, {
      role: "user",
      type: "text",
      text: `[external_im_message]\n${JSON.stringify({
        platform: "telegram",
        origin: {
          scope: "telegram/bot42/group/-10099/topic/7",
          scopeId: "-10099:7",
          eventId: "tg_88",
          kind: "group",
          mentioned: false,
          chatLabel: "社区论坛",
          topicLabel: "发布讨论",
        },
        sender: "u_991",
        text: "v2 已经上线了吗？",
      })}`,
    });
    expect(tg).toMatchObject({
      platform: "telegram",
      platformLabel: "Telegram",
      chatLabel: "社区论坛",
      topicLabel: "发布讨论",
      headerLabel: "社区论坛 / 发布讨论 · 成员 1",
    });

    const discord = parseExternalMessage(model, {
      role: "user",
      type: "text",
      text: JSON.stringify({
        platform: "discord",
        origin: {
          scope: "discord/app1/ch_555",
          scopeId: "ch_555",
          eventId: "dc_999",
          kind: "group",
          mentioned: true,
          chatLabel: "#general",
          topicLabel: "release-thread",
        },
        sender: "user_77",
        senderLabel: "Alex",
        text: "Check the logs please",
      }),
    });
    expect(discord).toMatchObject({
      platform: "discord",
      platformLabel: "Discord",
      headerLabel: "#general / release-thread · Alex",
      body: "Check the logs please",
    });
  });

  it("parses voice transcripts, text files, unavailable items, and integrates with stream-model", () => {
    const model = createStreamModel();
    const envelope = JSON.stringify({
      origin: { scope: "qq1/five", scopeId: HEX_A, eventId: HEX_B, kind: "group", mentioned: true },
      sender: HEX_C,
      text: "",
      attachments: [
        { kind: "voice", transcript: "platform_asr", content: "明天上午十点开会", note: "asr" },
        {
          kind: "voice",
          transcript: "unavailable",
          content: "内容不可用，请勿猜测",
          note: "no asr",
        },
        { kind: "file", content: "line 1\nline 2" },
        { kind: "unsupported", content: "内容不可用，请勿猜测" },
      ],
    });

    pushMessage(model, makeUserTextRecord(envelope));
    expect(model.items).toHaveLength(1);
    const item = model.items[0]!;
    expect(item.kind).toBe("user_text");
    if (item.kind !== "user_text") return;
    expect(item.externalMessage).toBeDefined();
    expect(item.externalMessage?.attachments).toEqual([
      { kind: "voice", label: "语音 · QQ 参考转写", text: "明天上午十点开会" },
      { kind: "voice", label: "语音 · 未提供转写", unavailable: true },
      { kind: "file", label: "文本文件", text: "line 1\nline 2" },
      { kind: "unsupported", label: "附件 · 暂不支持", unavailable: true },
    ]);
    expect(item.text).toContain("[QQ]");
    expect(item.text).toContain("5 人群 · 成员 1");
  });

  it("ignores normal prompts, malformed JSON, nested subagent models, and harness inputs", () => {
    const main = createStreamModel();
    const nested = { nested: true };
    const valid = JSON.stringify({
      platform: "telegram",
      origin: {
        scope: "telegram/b1/c1",
        scopeId: "c1",
        eventId: "e1",
        kind: "private",
        mentioned: false,
      },
      sender: "u1",
      text: "hello",
    });

    expect(
      parseExternalMessage(main, { role: "user", type: "text", text: "普通用户提问" }),
    ).toBeUndefined();
    expect(
      parseExternalMessage(main, { role: "user", type: "text", text: "{broken" }),
    ).toBeUndefined();
    expect(
      parseExternalMessage(nested, { role: "user", type: "text", text: valid }),
    ).toBeUndefined();
    expect(
      parseExternalMessage(main, { role: "user", type: "text", sender: "harness", text: valid }),
    ).toBeUndefined();
  });
});
