/**
 * The CLI host's own message groups, and the composed table its commands receive. The base
 * table — the groups of every server-backed command — comes from the server package
 * (`@prismshadow/penguin-server/cli`'s `Messages`); the groups of the commands this package
 * implements (serve, update, version) spread in from the files beside this module.
 */
import {
  getMessages as getHostMessages,
  resolveLanguage,
  type Language,
  type Messages,
} from "@prismshadow/penguin-server/cli";
import { serveEn, serveZh, type ServeText } from "./serve.messages.js";
import { updateEn, updateZh, type UpdateText } from "./update.messages.js";
import { versionEn, versionZh, type VersionText } from "./version.messages.js";

/** The CLI host's whole message table: the server package's groups plus this package's own. */
export interface CliMessages extends Messages, ServeText, UpdateText, VersionText {}

const en: CliMessages = { ...getHostMessages("en"), ...serveEn, ...updateEn, ...versionEn };
const zh: CliMessages = { ...getHostMessages("zh"), ...serveZh, ...updateZh, ...versionZh };

/** Get the message set for a language. */
export function getMessages(language: Language): CliMessages {
  return language === "zh" ? zh : en;
}

export { resolveLanguage };
export * from "./serve.messages.js";
export * from "./update.messages.js";
export * from "./version.messages.js";
