/**
 * The messaging binding editor, rendered to static markup
 * (features/messaging/messaging-binding-editor.tsx).
 *
 * - A channel with nothing stored shows the steps of a first connection in the order one does them,
 *   with one button and neither a switch nor a test that cannot work yet; its links are labelled
 *   with what they open.
 * - A channel with credentials stored shows the connection first. A stored secret is removed through
 *   the clear checkbox, gated on screen while the channel holds the connection; the connection
 *   switch's description carries the bind/unbind sentence, and its gating reason.
 * - A connection error gets its own line, whole, and stays on screen after the connection
 *   recovers; arrival is reported while connecting and erroring, naming the inbound stage when
 *   a message arrived but its task never started; held WeChat replies take the failure line.
 * - The delivery and Markdown options follow the connection, each switch rendered from its own field
 *   with its explanation behind a "?"; QQ's replies-only rule is stated on screen.
 * - The help stacks collapsed, self-titled folds with the relocated explanation, the
 *   Telegram-only troubleshooting entries, and each channel's tutorial link.
 * - A Telegram test reports success with the Group Privacy caveat as a second line, nothing
 *   extra when privacy is off or unknown, and a failure as one error line.
 */
import { afterEach, describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { MessagingChannel } from "@prismshadow/penguin-server/api";
import {
  MessagingBindingBody,
  MessagingBindingHelp,
  enablePrerequisite,
  type MessagingBindingEditorState,
  type MessagingChannelFacts,
} from "@prismshadow/penguin-library-messaging/web/messaging-binding-editor";
import { emptyMessagingForm } from "@prismshadow/penguin-library-messaging/web/messaging-binding-form";
import { telegramTestNotices } from "@prismshadow/penguin-library-messaging/web/channels/telegram/test-notices";
import { KitProvider } from "@prismshadow/penguin-kit";
import { UiStringsProvider } from "@prismshadow/penguin-ui";
import { S, setActiveStrings, zh, en, formatDateTime } from "@prismshadow/penguin-web/internal";
import { uiStringsOf } from "@prismshadow/penguin-web/test/ui-strings";
import { elementsOf, readMarkup, seenText } from "@prismshadow/penguin-web/test-helpers/markup";

afterEach(() => setActiveStrings(zh));

const DARK: MessagingChannelFacts = {
  secretConfigured: false,
  secretMasked: null,
  enabled: false,
  status: { state: "disconnected" },
  lastChatKnown: false,
  accountId: null,
};

const STORED: MessagingChannelFacts = {
  ...DARK,
  secretConfigured: true,
  secretMasked: "abcd…7890",
  accountId: "bot-1",
};

const CHANNELS: MessagingChannel[] = ["feishu", "telegram", "qq", "wechat"];

/** A state object shaped like the hook's, with the handlers stubbed (this renders, never acts). */
function stateOf(
  channel: MessagingChannel,
  facts: Partial<Record<MessagingChannel, MessagingChannelFacts>> = {},
  extra: Partial<MessagingBindingEditorState> = {},
): MessagingBindingEditorState {
  const noop = async () => {};
  const channels = { feishu: DARK, telegram: DARK, qq: DARK, wechat: DARK, ...facts };
  return {
    sessionId: "session-under-test",
    location: null,
    access: { live: true, reason: null, asOf: null },
    holdersNote: null,
    form: emptyMessagingForm(channel),
    patchForm: () => {},
    selectChannel: () => {},
    channels,
    configured: channels[channel].secretConfigured,
    enabledChannel: CHANNELS.find((c) => channels[c].enabled) ?? null,
    fieldErrors: {},
    dirty: false,
    valid: true,
    unsavedAny: false,
    discard: () => {},
    busy: false,
    toggling: false,
    testing: false,
    sendingTest: false,
    testable: false,
    toggleBusy: false,
    enableGate: null,
    saveButtonId: "save-under-test",
    adoptBinding: () => {},
    save: noop,
    setDelivery: noop,
    delivering: false,
    connect: noop,
    toggleEnabled: noop,
    testConnection: noop,
    sendTestMessage: noop,
    ...extra,
  };
}

// The "?" labels read the package's UiStrings, which the app provides from the active dictionary.
/** The kit's own words follow the app's language, as the app's LocaleProvider hands them. */
const kitLocale = () => (S === en ? "en" : "zh");

const render = (state: MessagingBindingEditorState) =>
  renderToStaticMarkup(
    createElement(
      KitProvider,
      { locale: kitLocale() },
      createElement(
        UiStringsProvider,
        { strings: uiStringsOf(S) },
        createElement(MessagingBindingBody, { b: state }),
      ),
    ),
  );

describe("MessagingBindingBody", () => {
  it("leads a first connection through its steps in order, with nothing that cannot work yet", () => {
    for (const channel of CHANNELS) {
      const html = render(stateOf(channel));
      const words = S[channel] as {
        setupTitle?: string;
        connectTitle: string;
        finishTitle: string;
        setupSteps: readonly string[];
        intro: string;
      };
      const order = [words.setupTitle, words.connectTitle, words.finishTitle]
        .filter((title) => title !== undefined)
        .map((title) => html.indexOf(`>${title}<`));
      expect(order.every((at) => at >= 0)).toBe(true);
      expect(order).toEqual([...order].sort((a, b) => a - b));
      for (const step of words.setupSteps) expect(html).toContain(step);
      // Neither the switch nor the probes, which would all be waiting for the steps.
      expect(html).not.toContain('role="switch"');
      expect(html).not.toContain(S.messaging.test);
      expect(html).not.toContain(S.messaging.sendTestMessage);
      expect(html).not.toContain(words.intro);
    }
  });

  it("offers Feishu and Lark by name, and an address box only for another one", () => {
    const at = (baseDomain: string) => {
      const form = emptyMessagingForm("feishu");
      form.feishu.baseDomain = baseDomain;
      return render(stateOf("feishu", {}, { form }));
    };
    const chosen = (html: string) =>
      elementsOf(readMarkup(html))
        .filter((el) => el.attrs.role === "radio" && el.attrs["aria-checked"] === "true")
        .map(seenText);
    expect(chosen(at("https://open.feishu.cn"))).toEqual([S.feishu.platformName.feishu]);
    expect(chosen(at("https://open.larksuite.com"))).toEqual([S.feishu.platformName.lark]);
    expect(at("https://open.feishu.cn")).not.toContain(S.feishu.baseDomain);
    const own = at("https://feishu.example.com");
    expect(chosen(own)).toEqual([S.feishu.platformName.own]);
    expect(own).toContain('value="https://feishu.example.com"');
  });

  it("offers one press that connects, or only saves while another channel is connected", () => {
    expect(render(stateOf("telegram"))).toContain(`>${S.messaging.connect}</button>`);
    const taken = render(stateOf("telegram", { feishu: { ...STORED, enabled: true } }));
    expect(taken).not.toContain(`>${S.messaging.connect}</button>`);
    expect(taken).toContain(`>${S.common.save}</button>`);
    expect(taken).toContain(S.messaging.otherEnabledHint(S.messaging.channelName.feishu));
    // WeChat has nothing to type: the scan is its button.
    const wechat = render(stateOf("wechat"));
    expect(wechat).not.toContain(`>${S.messaging.connect}</button>`);
    expect(wechat).toContain(S.wechat.scanStart);
  });

  it("labels the platform link with what it opens, never with a console Telegram has not got", () => {
    // The defect this pins: a link labelled "open developer console" that landed in the API
    // manual. Both dictionaries, because the label is per-locale and `S` is zh until a test
    // says otherwise — an assertion against the active dictionary alone would leave English
    // free to carry the very wording this fixed.
    for (const dict of [zh, en]) {
      setActiveStrings(dict);
      // Label and target in ONE assertion: pinned apart, they pass just as happily with the
      // right href on the wrong anchor.
      const telegram = render(stateOf("telegram"));
      // The kit's external link: a new tab, its arrow drawn after the words.
      const corner = /<a[^>]*href="https:\/\/t\.me\/BotFather"[^>]*>([^<]*)</.exec(telegram);
      expect(corner?.[1]).toBe(dict.telegram.openBotFather);
      expect(corner?.[0]).toContain('target="_blank"');
      expect(telegram).not.toContain(dict.messaging.console);
      // ...and the channels that do have a console keep it.
      expect(render(stateOf("feishu"))).toContain(dict.messaging.console);
      expect(render(stateOf("qq"))).toContain(dict.messaging.console);
    }
  });

  it("offers a stored secret's removal as the clear checkbox, gated on screen while enabled", () => {
    const saved: MessagingChannelFacts = {
      secretConfigured: true,
      secretMasked: "abcd…7890",
      enabled: false,
      status: { state: "disconnected" },
      lastChatKnown: false,
      accountId: "cli_a1b2",
    };
    const dark = render(stateOf("feishu", { feishu: saved }));
    expect(dark).toContain("abcd…7890");
    expect(dark).toContain(S.feishu.clearSecret);
    expect(dark).toMatch(/<input[^>]*type="checkbox"[^>]*\/>/);
    expect(dark).not.toContain(S.messaging.disableBeforeClearHint);

    // Enabled: clearing would leave a live connection running on a credential the store no
    // longer has, so the box is disabled — and says why, since a disabled control does not
    // reliably fire hover.
    const live = render(
      stateOf("feishu", { feishu: { ...saved, enabled: true, status: { state: "connected" } } }),
    );
    expect(live).toMatch(/role="checkbox"[^>]*aria-disabled="true"/);
    expect(live).toMatch(/<input disabled=""[^>]*type="checkbox"/);
    expect(live).toContain(S.messaging.disableBeforeClearHint);
  });

  it("says what the bind switch does under its label, as the switch's description", () => {
    // Enabling the connection is what binds the bot to this conversation, which a label
    // reading "enable connection" does not say. The settings row says it under the label, and
    // screen readers hear it as the switch's description.
    const html = render(stateOf("feishu", { feishu: STORED }));
    const toggle = /<[a-z]+[^>]*role="switch"[^>]*>/.exec(html)?.[0] ?? "";
    const described = /aria-describedby="([^"]+)"/.exec(toggle)?.[1] ?? "";
    expect(described).not.toBe("");
    expect(html).toContain(`id="${described}">${S.messaging.bindByEnableHint}<`);
  });

  it("gives a connection error its own line, whole, instead of a share of the status row", () => {
    // The connection failures worth reporting name the action in the sentence — a share of
    // a row that already carries a switch, a label and a status word cut this one to
    // "Conflict: ter", which tells the reader nothing they can act on.
    const lastError =
      "getUpdates failed: another program is already polling this bot — one bot token can serve only one PenguinHarness server at a time (code 409)";
    const html = render(
      stateOf("telegram", {
        telegram: {
          ...DARK,
          secretConfigured: true,
          enabled: true,
          status: { state: "error", lastError },
        },
      }),
    );
    // An alert of its own, carrying the message whole.
    const all = elementsOf(readMarkup(html));
    const error = all.find(
      (el) => el.attrs["data-slot"] === "clamped-text-content" && seenText(el) === lastError,
    );
    expect(error).toBeDefined();
    // Outside the toggle row: the row holding the switch does not hold the message.
    let row = all.find((el) => el.attrs.role === "switch")?.parent ?? null;
    while (row !== null && row.tag !== "div") row = row.parent;
    expect(row).not.toBeNull();
    let inRow = false;
    for (let at = error!.parent; at !== null; at = at.parent) if (at === row) inRow = true;
    expect(inRow).toBe(false);
    // However long, the whole text is a "Show more" away: the line is clamped text, inside
    // the alert that names it a failure.
    let alert = error!.parent;
    while (alert !== null && alert.attrs.role !== "alert") alert = alert.parent;
    expect(alert).not.toBeNull();
  });

  it('follows the connection with the delivery options, each explanation behind its label\'s "?"', () => {
    for (const channel of CHANNELS) {
      const html = render(stateOf(channel, { [channel]: STORED }));
      // Every channel carries both: they are delivery preferences, not credentials.
      expect(html).toContain(S.messaging.linePerMessage);
      expect(html).toContain(S.messaging.finalReplyOnly);
      // Semantics disclose — each sentence is behind the label's "?", which renders closed.
      expect(html).toContain(S.common.moreInfoAbout(S.messaging.linePerMessage));
      expect(html).toContain(S.common.moreInfoAbout(S.messaging.finalReplyOnly));
      expect(html).not.toContain(S.messaging.linePerMessageHelp);
      expect(html).not.toContain(S.messaging.finalReplyOnlyHelp);
      // After the connection's own switch, before the credentials.
      const at = html.indexOf(S.messaging.finalReplyOnly);
      expect(at).toBeGreaterThan(html.indexOf(S.messaging.enabled));
      expect(at).toBeLessThan(html.indexOf(S.messaging.changeCredentials));
      // In the order the two take effect: which messages are sent, then how each is split.
      expect(html.indexOf(S.messaging.linePerMessage)).toBeGreaterThan(
        html.indexOf(S.messaging.finalReplyOnly),
      );
    }
  });

  it("renders each delivery switch from its own form field", () => {
    // One row per option, each fed from the SELECTED channel's sub-state: a row wired to the
    // wrong field renders a switch that is on while the form says off, which no type checker
    // and no snapshot of the default state would catch.
    const form = emptyMessagingForm("telegram");
    form.telegram.finalReplyOnly = true;
    // Markdown rendering defaults ON, so the fresh form already has two of the three rows in
    // opposite states — which is what makes each row's slice worth reading separately.
    const html = render(stateOf("telegram", { telegram: STORED }, { form }));
    const finalAt = html.indexOf(S.messaging.finalReplyOnly);
    const lineAt = html.indexOf(S.messaging.linePerMessage);
    const markdownAt = html.indexOf(S.messaging.renderMarkdown);
    expect(finalAt).toBeGreaterThanOrEqual(0);
    expect(lineAt).toBeGreaterThan(finalAt);
    expect(markdownAt).toBeGreaterThan(lineAt);
    // Each switch reads its own field: flipped, unflipped, and on by default.
    expect(html.slice(finalAt, lineAt)).toContain('aria-checked="true"');
    expect(html.slice(lineAt, markdownAt)).toContain('aria-checked="false"');
    expect(html.slice(markdownAt)).toContain('aria-checked="true"');
  });

  it('has the Markdown option among them, its per-channel explanation behind the "?"', () => {
    const help = {
      feishu: S.messaging.renderMarkdownHelpFeishu,
      telegram: S.messaging.renderMarkdownHelpTelegram,
      qq: S.messaging.renderMarkdownHelpQQ,
      wechat: S.messaging.renderMarkdownHelpWeChat,
    } as const;
    for (const channel of CHANNELS) {
      const html = render(stateOf(channel, { [channel]: STORED }));
      expect(html).toContain(S.messaging.renderMarkdown);
      // Semantics disclose — the sentence is behind the label's "?", which renders closed.
      expect(html).toContain(S.common.moreInfoAbout(S.messaging.renderMarkdown));
      expect(html).not.toContain(help[channel]);
      // One sentence per channel: what a channel can show is the whole of what the reader
      // needs here, and a shared line would have to say "depending on the channel".
      for (const other of ["feishu", "telegram", "qq", "wechat"] as MessagingChannel[]) {
        if (other !== channel) expect(html).not.toContain(help[other]);
      }
    }
  });

  it("states QQ's replies-only rule on screen, not in a collapsed fold", () => {
    // The one piece of channel copy that cannot wait to be unfolded. QQ delivers only
    // replies to messages sent from QQ, so a user who binds it and then works in the web app
    // sees nothing arrive and concludes the binding is broken. Every other channel's
    // explanation stays in the FAQ; this one is on screen before and after the first connection.
    expect(render(stateOf("qq"))).toContain(S.qq.repliesOnly);
    expect(render(stateOf("qq", { qq: STORED }))).toContain(S.qq.repliesOnly);
    // ...and it belongs to QQ alone.
    expect(render(stateOf("feishu"))).not.toContain(S.qq.repliesOnly);
  });

  it("says whether anything has arrived, and which end failed when something did", () => {
    // A bot Telegram is withholding messages from is `connected` with no error, forever.
    // Without this line the panel has nothing to distinguish it from a healthy binding
    // nobody has written to.
    const quiet = render(
      stateOf("telegram", {
        telegram: {
          ...DARK,
          secretConfigured: true,
          enabled: true,
          status: { state: "connected" },
        },
      }),
    );
    expect(quiet).toContain(S.messaging.inboundNone);

    const seen = render(
      stateOf("telegram", {
        telegram: {
          ...DARK,
          secretConfigured: true,
          enabled: true,
          status: { state: "connected", lastInboundAt: "2026-08-26T09:30:00.000Z" },
        },
      }),
    );
    expect(seen).toContain(S.messaging.inboundLastAt(formatDateTime("2026-08-26T09:30:00.000Z")));
    expect(seen).not.toContain(S.messaging.inboundNone);

    // The two post-arrival failures are the same silence in the chat and different actions
    // for the reader, so the line names the stage rather than only the message.
    const detail = "Bad Request: have no rights to send a message";
    const at = "2026-08-26T09:31:00.000Z";
    const failed = render(
      stateOf("telegram", {
        telegram: {
          ...DARK,
          secretConfigured: true,
          enabled: true,
          status: {
            state: "connected",
            lastInboundAt: "2026-08-26T09:30:00.000Z",
            lastDeliveryError: { at, stage: "send", detail },
          },
        },
      }),
    );
    expect(failed).toContain(S.messaging.deliveryFailedSend(formatDateTime(at), detail));
    expect(failed).not.toContain(S.messaging.deliveryFailedInbound(formatDateTime(at), detail));
    // The failure's own time is in the sentence, not parked in title=: nothing clears the
    // record on a later success, so a rights problem fixed three days ago would otherwise
    // read as live — and a hover-only title is unreachable on a touch screen.
    expect(failed).toContain(`>${S.messaging.deliveryFailedSend(formatDateTime(at), detail)}</p>`);
    // A long one is clamped, with the rest a "Show more" away.
    const sendLine = elementsOf(readMarkup(failed)).find(
      (el) =>
        el.tag === "p" &&
        seenText(el) === S.messaging.deliveryFailedSend(formatDateTime(at), detail),
    );
    expect(sendLine?.attrs["data-slot"]).toBe("clamped-text-content");
    // Arrival is still reported: a send failure is not a delivery failure.
    expect(failed).toContain(S.messaging.inboundLastAt(formatDateTime("2026-08-26T09:30:00.000Z")));
  });

  it("names the inbound stage when a message arrived and its task never started", () => {
    // The stage is an instruction, not a wording: "it never started" sends the reader to the
    // Session, "the reply never went out" sends them to the bot's rights in the chat. Only
    // the send branch had ever been rendered here, so the other could break unseen.
    // No apostrophe in the fixture: renderToStaticMarkup escapes one, and the assertion
    // below matches the rendered text rather than the string the dictionary returned.
    const detail = "The Workspace this Session runs in no longer exists";
    const at = "2026-08-26T09:31:00.000Z";
    const html = render(
      stateOf("telegram", {
        telegram: {
          ...DARK,
          secretConfigured: true,
          enabled: true,
          status: {
            state: "connected",
            lastInboundAt: "2026-08-26T09:30:00.000Z",
            lastDeliveryError: { at, stage: "inbound", detail },
          },
        },
      }),
    );
    expect(html).toContain(`>${S.messaging.deliveryFailedInbound(formatDateTime(at), detail)}</p>`);
    expect(html).not.toContain(S.messaging.deliveryFailedSend(formatDateTime(at), detail));
  });

  it("says WeChat replies are waiting for the next message, in the failure line's place", () => {
    // Held replies are not a failure: the remedy is to message the bot, and an older send
    // failure left beside the held line would read as the reason for the silence.
    const detail = "wechat send failed: prepare failed";
    const at = "2026-08-26T09:31:00.000Z";
    const since = "2026-08-26T09:40:00.000Z";
    const html = render(
      stateOf("wechat", {
        wechat: {
          ...DARK,
          secretConfigured: true,
          enabled: true,
          status: {
            state: "connected",
            lastInboundAt: "2026-08-26T09:30:00.000Z",
            lastDeliveryError: { at, stage: "send", detail },
            heldReplySince: since,
          },
        },
      }),
    );
    expect(html).toContain(`>${S.messaging.repliesHeld(formatDateTime(since))}</p>`);
    expect(html).not.toContain(S.messaging.deliveryFailedSend(formatDateTime(at), detail));
  });

  it("reports arrival while connecting and while erroring: it is traffic, not the socket", () => {
    const live: MessagingChannelFacts = { ...DARK, secretConfigured: true, enabled: true };
    // Telegram's connect runs getMe, getWebhookInfo, a backlog drain and a first getUpdates
    // before it reads as connected, and a token two programs are fighting over sits in
    // `error` half the time. Gating this line on `connected` hid it in both — the flapping
    // case being the one the panel was written for.
    const connecting = render(
      stateOf("telegram", { telegram: { ...live, status: { state: "connecting" } } }),
    );
    expect(connecting).toContain(S.messaging.inboundNone);

    const erroring = render(
      stateOf("telegram", {
        telegram: {
          ...live,
          status: {
            state: "error",
            lastError: "another program is already polling this bot",
            lastInboundAt: "2026-08-26T09:30:00.000Z",
          },
        },
      }),
    );
    // In `error`, a bot that has been receiving fine and one that never has are different
    // problems, and lastConnectionError is hidden there — this line is all that separates them.
    expect(erroring).toContain(
      S.messaging.inboundLastAt(formatDateTime("2026-08-26T09:30:00.000Z")),
    );

    // A binding with no connection has no such record and must not claim one.
    const dark = render(stateOf("telegram", { telegram: { ...DARK, secretConfigured: true } }));
    expect(dark).not.toContain(S.messaging.inboundNone);
  });

  it("leaves the last connection failure on screen after the connection recovers", () => {
    const detail = "another program is already polling this bot";
    const html = render(
      stateOf("telegram", {
        telegram: {
          ...DARK,
          secretConfigured: true,
          enabled: true,
          status: {
            state: "connected",
            lastConnectionError: { at: "2026-08-26T09:00:00.000Z", detail },
          },
        },
      }),
    );
    // A flapping connector is `connected` in every snapshot between its failures, so without
    // this the reader sees a healthy binding and no trace of the cause.
    expect(html).toContain(
      S.messaging.lastConnectionError(formatDateTime("2026-08-26T09:00:00.000Z"), detail),
    );

    // While the connection is actually down, `lastError` is the live one and this must not
    // double up beside it.
    const down = render(
      stateOf("telegram", {
        telegram: {
          ...DARK,
          secretConfigured: true,
          enabled: true,
          status: {
            state: "error",
            lastError: detail,
            lastConnectionError: { at: "2026-08-26T09:00:00.000Z", detail },
          },
        },
      }),
    );
    expect(down).toContain(`>${detail}</p>`);
    expect(down).not.toContain(
      S.messaging.lastConnectionError(formatDateTime("2026-08-26T09:00:00.000Z"), detail),
    );
  });

  it("shows the switch's gating reason, and leaves a gated switch clickable", () => {
    const hint = S.messaging.otherEnabledHint(S.messaging.channelName.feishu);
    const html = render(
      stateOf(
        "telegram",
        { telegram: STORED, feishu: { ...STORED, enabled: true } },
        { enableGate: { hint, toSave: false } },
      ),
    );
    expect(html).toContain(hint);
    // Dimmed and announced as unavailable, but not natively disabled: a click has to reach
    // the handler that explains what to do first.
    const toggle = /<[a-z]+[^>]*role="switch"[^>]*>/.exec(html)?.[0] ?? "";
    expect(toggle).toContain('aria-disabled="true"');
    expect(toggle).not.toContain('disabled=""');
  });
});

describe("enablePrerequisite", () => {
  const off = { enabled: false };

  it("names what keeps stored credentials from connecting, and whether Save is the way out", () => {
    for (const channel of CHANNELS) {
      expect(
        enablePrerequisite({ channel, facts: off, enabledChannel: null, dirty: true }),
      ).toEqual({
        hint: S.messaging.saveBeforeEnable,
        toSave: true,
      });
      // Another channel holds the connection: that outranks the rest, and its fix is not on
      // this form, so focus stays put.
      const other: MessagingChannel = channel === "feishu" ? "telegram" : "feishu";
      expect(
        enablePrerequisite({ channel, facts: off, enabledChannel: other, dirty: true }),
      ).toEqual({
        hint: S.messaging.otherEnabledHint(S.messaging.channelName[other]),
        toSave: false,
      });
      // Nothing missing; and turning a live connection off is never gated.
      expect(
        enablePrerequisite({ channel, facts: off, enabledChannel: null, dirty: false }),
      ).toBeNull();
      expect(
        enablePrerequisite({
          channel,
          facts: { enabled: true },
          enabledChannel: channel,
          dirty: true,
        }),
      ).toBeNull();
    }
  });
});

describe("MessagingBindingHelp", () => {
  it("stacks three self-titled folds, all collapsed, carrying the relocated explanation", () => {
    const html = renderToStaticMarkup(
      createElement(MessagingBindingHelp, { channel: "feishu", configured: true }),
    );
    for (const title of [
      S.messaging.faqSetupTitle,
      S.messaging.faqWhatTitle,
      S.messaging.faqTroubleTitle,
    ]) {
      expect(html).toContain(title);
    }
    expect(html.match(/aria-expanded="false"/g)).toHaveLength(3);
    const panels = html.match(/<div[^>]*\shidden=""[^>]*>/g) ?? [];
    expect(panels, html).toHaveLength(3);
    for (const panel of panels) expect(panel).toMatch(/\sid="[^"]+"/);
    // The panels stay in the DOM while folded (aria-controls has to resolve), so the text is
    // present — hidden, not absent.
    expect(html).toContain(S.feishu.intro);
    // The channel-neutral half of that fold: how one bot moves between conversations, which
    // is the question the enable-time 409 sends a reader here with.
    expect(html).toContain(S.messaging.faqWhatBinding);
    expect(html).toContain(S.messaging.troubleNoChat);
    expect(html).toContain(S.feishu.setupSteps[0]);
  });

  it("leaves the setup fold out while a first connection shows those steps itself", () => {
    const html = renderToStaticMarkup(
      createElement(MessagingBindingHelp, { channel: "feishu", configured: false }),
    );
    expect(html).not.toContain(S.messaging.faqSetupTitle);
    expect(html).toContain(S.messaging.faqTroubleTitle);
  });

  it("carries the Telegram-only troubleshooting entries, and neither of them on Feishu", () => {
    const telegram = renderToStaticMarkup(
      createElement(MessagingBindingHelp, { channel: "telegram", configured: true }),
    );
    // Group Privacy is on by default and produces silence, not an error, so the fold is the
    // only place a user who has not run a credential test can find out about it.
    expect(telegram).toContain(S.messaging.troubleGroupPrivacy);
    expect(telegram).toContain(S.messaging.troubleOnePoller);

    const feishu = renderToStaticMarkup(
      createElement(MessagingBindingHelp, { channel: "feishu", configured: true }),
    );
    expect(feishu).not.toContain(S.messaging.troubleGroupPrivacy);
    expect(feishu).not.toContain(S.messaging.troubleOnePoller);
  });

  it("puts each channel's tutorial link in its setup fold", () => {
    const feishu = renderToStaticMarkup(
      createElement(MessagingBindingHelp, { channel: "feishu", configured: true }),
    );
    expect(feishu).toContain(
      'href="https://open.feishu.cn/document/develop-an-echo-bot/introduction"',
    );
    const telegram = renderToStaticMarkup(
      createElement(MessagingBindingHelp, { channel: "telegram", configured: true }),
    );
    // The BotFather guide, not "From BotFather to 'Hello World'": the reader of this fold is
    // creating a bot to paste a token from, not writing one.
    expect(telegram).toContain('href="https://core.telegram.org/bots/features#botfather"');
    expect(telegram).toContain(S.telegram.setupSteps[0]);
    const qq = renderToStaticMarkup(
      createElement(MessagingBindingHelp, { channel: "qq", configured: true }),
    );
    // The onboarding guide, not the API reference: this fold is read by someone creating a
    // bot and looking for its credentials.
    expect(qq).toContain('href="https://bot.q.qq.com/wiki/"');
    expect(qq).toContain(S.qq.setupSteps[0]);
    // The reply budget is how this channel delivers a long answer, not a fault: it rides the
    // "what binding does" fold, while the passive-reply failure rides troubleshooting.
    expect(qq).toContain(S.qq.replyBudget);
    expect(qq).toContain(S.messaging.troubleQQPassive);
    expect(telegram).not.toContain(S.messaging.troubleQQPassive);
  });
});

describe("telegramTestNotices", () => {
  it("adds the privacy notice as a second line, leaving the success line untouched", () => {
    // Two lines, not one longer one: the credentials passed and a direct chat will answer,
    // so the success line is the truth and the privacy line is a separate caveat.
    expect(
      telegramTestNotices({
        ok: true,
        latencyMs: 12,
        botUsername: "@penguin_bot",
        groupPrivacy: true,
      }),
    ).toEqual([
      { tone: "success", text: S.messaging.testOkAs("@penguin_bot", 12) },
      { tone: "info", text: S.messaging.testPrivacyOn },
    ]);
  });

  it("says nothing extra when privacy is off, or when getMe never reported it", () => {
    expect(telegramTestNotices({ ok: true, latencyMs: 12, groupPrivacy: false })).toEqual([
      { tone: "success", text: S.messaging.testOk(12) },
    ]);
    // Absent is unknown, and unknown is not a problem: a notice on a field the API never
    // sent would send a user to @BotFather for nothing.
    expect(telegramTestNotices({ ok: true, latencyMs: 12 })).toEqual([
      { tone: "success", text: S.messaging.testOk(12) },
    ]);
  });

  it("reports a failed test as one error line and nothing else", () => {
    expect(telegramTestNotices({ ok: false, error: "Unauthorized", groupPrivacy: true })).toEqual([
      { tone: "error", text: S.messaging.testFail("Unauthorized") },
    ]);
  });
});
