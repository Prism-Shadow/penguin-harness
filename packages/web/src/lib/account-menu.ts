/**
 * Which account controls the sidebar user menu offers for the current session.
 *
 * vitest runs node-only here (no jsdom, so nothing renders), so the rules live here as pure
 * predicates that the menu and its neighbours consume — see test/account-menu.test.ts.
 */
import type { MeResponse } from "@prismshadow/penguin-server/api";

/** The one field of `GET /api/me` that describes how this session was established. */
export interface AccountMenuSession {
  /** The shell's own self-minted session ("desktop"), a first-login claim ("setup"), the login form… */
  sessionVia: MeResponse["sessionVia"];
}

/**
 * Whether this page IS the desktop shell's own window — the one place a control may reach
 * the app around the page: its updater, the chrome it is drawn in.
 *
 * The session is the whole answer. The server never says who started it — the desktop shell,
 * `penguin server|web` and a launchd job run the same server — and a "desktop" session is one
 * the shell minted into the data root for its own window, whichever of those it talks to. The
 * server gates every route behind these controls on the same session (and answers 503
 * `shell_unreachable` while the shell is not linked).
 */
export function isDesktopShellWindow(session: AccountMenuSession): boolean {
  return session.sessionVia === "desktop";
}

/**
 * Whether to offer a change-password entry at all.
 *
 * The desktop shell's own window is the one session with no password to change: it signs in
 * with a session the shell minted itself instead of a login form, and the seed password of a
 * desktop-created root is fully random and deliberately never printed, so its holder has never
 * seen one and has nothing to type. A root that later needs a usable password is handled
 * offline by `penguin server reset-admin-password` from the machine that owns it.
 */
export function offersChangePassword(session: AccountMenuSession): boolean {
  return !isDesktopShellWindow(session);
}

/**
 * Whether to nag that the account still runs on its initial password.
 *
 * The trail is advice for an operator who HAS that password — the one a server prints, or the
 * first-login link it frames — and whose account is therefore claimable by anyone who reaches
 * it. The desktop shell's own window has neither: the shell seeds a random password it never
 * shows, and the window offers no way to set one. Nagging there is a prompt with no way to act
 * on it, so it is left to the terminal that started the server — the notice it framed at
 * startup says the same thing to the person who can act.
 */
export function nagsAboutInitialPassword(session: AccountMenuSession): boolean {
  return !isDesktopShellWindow(session);
}

/**
 * Whether the change-password form omits the current-password field.
 *
 * Two kinds of session set a password without the old one, mirroring the server's gate in
 * `routes/me.ts`: the desktop shell's own window, and a session claimed through a first-login
 * link. In both, the account's current password is a random value that was hashed and
 * discarded unseen — demanding it would dead-end the one flow the session exists for.
 */
export function omitsOldPassword(session: AccountMenuSession): boolean {
  return isDesktopShellWindow(session) || session.sessionVia === "setup";
}

/** Where the change-password dialog shows a failed save. */
export type PasswordErrorPlace = "new" | "old" | "form";

/**
 * Which part of the change-password dialog a failed save belongs to, by the server's error
 * code: `invalid_password` is about the new password's strength, `password_mismatch` about the
 * current one. Everything else — a refused request, a failed network call, a server error —
 * belongs to no field and goes on the dialog's own line, as does `password_mismatch` when the
 * old-password field is not shown ({@link omitsOldPassword}): an error placed under a field
 * that is not rendered is an error nobody sees.
 */
export function passwordErrorPlace(
  code: string | undefined,
  oldPasswordShown: boolean,
): PasswordErrorPlace {
  if (code === "invalid_password") return "new";
  if (code === "password_mismatch" && oldPasswordShown) return "old";
  return "form";
}
