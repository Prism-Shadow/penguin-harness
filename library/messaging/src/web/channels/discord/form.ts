/**
 * Discord's form logic: the whole credential is one Bot Token, so the sub-state is that token,
 * its clear checkbox and the delivery preferences. Pure, unit-tested without a DOM.
 */
import type {
  DiscordBindingInfo,
  DiscordBindingPutRequest,
  DiscordTestRequest,
} from "@prismshadow/penguin-library-messaging/vocabulary";
import type { MessagingDeliveryFields, MessagingFormErrors } from "../channel-form";

/** The token shape the developer portal's Bot page issues — three dot-separated segments, an optional "Bot " prefix tolerated. */
const DISCORD_TOKEN_RE = /^(?:Bot\s+)?[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{10,}$/;

export interface DiscordFormFields extends MessagingDeliveryFields {
  /** Always starts empty; a non-empty value replaces the stored token on save. */
  botToken: string;
  /** The stored-token clear checkbox (models idiom): applied on save, a typed token wins over it. */
  clearToken: boolean;
}

export function emptyDiscordFields(): DiscordFormFields {
  return {
    botToken: "",
    clearToken: false,
    linePerMessage: false,
    finalReplyOnly: false,
    renderMarkdown: true,
  };
}

/**
 * Discord's only credential field is the secret itself, so its sub-state loads empty apart
 * from the delivery preferences, which are not credentials.
 */
export function loadDiscordFields(info: DiscordBindingInfo): DiscordFormFields {
  return {
    botToken: "",
    clearToken: false,
    linePerMessage: info.linePerMessage,
    finalReplyOnly: info.finalReplyOnly,
    renderMarkdown: info.renderMarkdown,
  };
}

export function discordToPut(
  fields: DiscordFormFields,
  hasStoredSecret: boolean,
): { ok: true; body: DiscordBindingPutRequest } | { ok: false; errors: MessagingFormErrors } {
  const errors: MessagingFormErrors = {};
  const botToken = fields.botToken.trim();
  // A typed token wins over a stale clear checkbox (the models idiom).
  const clearing = botToken === "" && fields.clearToken && hasStoredSecret;
  if (botToken === "" && !hasStoredSecret) errors.botToken = "required";
  else if (botToken !== "" && !DISCORD_TOKEN_RE.test(botToken)) {
    errors.botToken = "token_invalid";
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    body: {
      ...(botToken !== "" ? { botToken } : {}),
      ...(clearing ? { clearBotToken: true } : {}),
      // Always sent, unlike the credential fields: an omitted flag means "keep", which
      // would make turning either option back off impossible.
      linePerMessage: fields.linePerMessage,
      finalReplyOnly: fields.finalReplyOnly,
      renderMarkdown: fields.renderMarkdown,
    },
  };
}

export function discordToTest(fields: DiscordFormFields): DiscordTestRequest {
  const botToken = fields.botToken.trim();
  return { ...(botToken !== "" ? { botToken } : {}) };
}

/**
 * The token field always loads empty, so a typed token and a checked clear box are the dirty
 * signals — and either delivery preference, which are the only edits a Discord form can
 * otherwise have nothing to show for.
 */
export function discordDirty(fields: DiscordFormFields, baseline: DiscordFormFields): boolean {
  return (
    fields.botToken.trim() !== "" ||
    fields.clearToken ||
    fields.linePerMessage !== baseline.linePerMessage ||
    fields.finalReplyOnly !== baseline.finalReplyOnly ||
    fields.renderMarkdown !== baseline.renderMarkdown
  );
}

/** The token is the whole credential. */
export function discordTestable(fields: DiscordFormFields, secretConfigured: boolean): boolean {
  return fields.botToken.trim() !== "" || secretConfigured;
}
