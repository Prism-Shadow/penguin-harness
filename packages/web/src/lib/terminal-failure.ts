/**
 * What a person reads when a terminal call fails: the failure in words, from the server's error
 * code through the app's error wording (api-error.ts) — never the request's method and path, nor
 * the raw body, which name internal ids (a machine's, a Session's) and stay in the log and the
 * problem report. A route that is not there at all (404 with no code) is not "this terminal is
 * gone" but a server older than the terminal API (the desktop shell can attach to an already
 * running server rather than start its own).
 */
import { ApiError } from "../api/client";
import { apiErrorText } from "./api-error";
import { S } from "./strings";
import { HttpStatusError } from "@prismshadow/penguin-library-terminal/web/terminal-http";

export function terminalFailureText(err: unknown): string {
  if (err instanceof HttpStatusError) {
    if (err.code !== undefined) {
      const words = apiErrorText(new ApiError(err.status, err.code, err.serverMessage ?? ""));
      return words === "" ? S.common.unknownError : words;
    }
    if (err.status === 404) return S.terminal.noTerminalApi;
    return err.serverMessage ?? S.common.unknownError;
  }
  return err instanceof Error && err.message !== "" ? err.message : S.common.unknownError;
}
