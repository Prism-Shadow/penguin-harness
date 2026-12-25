/**
 * Current user context:
 * initialized via GET /api/me on mount; when unauthenticated, the route guard (RequireAuth)
 * redirects to /login; a successful login/registration holds a session cookie (HttpOnly,
 * issued by the server).
 *
 * A user is adopted only after the account's preferences and drafts are in this browser's cache
 * (lib/account-sync, bounded wait): the signed-in app's first render then shows the account's
 * theme and language, and every composer mounts with the account's draft. Signing out sends what
 * is still pending first, then stops carrying edits.
 */
import { clearDraftUploads } from "../lib/draft-uploads";
import { clearDownloads } from "../lib/downloads";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";

import type { MeResponse, UploadPolicy, UserInfo } from "@prismshadow/penguin-server/api";
import * as api from "../api/endpoints";
import { ApiError, setUnauthorizedHandler } from "../api/client";
import { probeSession } from "../api/session-probe";
import { setPerfSwitch } from "../lib/perf/switch";
import { flushAccountSync, startAccountSync, stopAccountSync } from "../lib/account-sync/sync";
import { forgetCatalogs } from "../lib/catalog-storage";

/** How long signing out waits for pending edits to reach the account before it goes ahead. */
const SIGN_OUT_FLUSH_MS = 2000;

/**
 * Stand-in until GET /api/me answers, matching the server's shipped defaults. The window is the
 * mount-time fetch, before a composer can be used at all; the server re-validates every upload
 * against the real limits regardless, so a stale value here can only make the composer's
 * pre-flight check slightly wrong, never let an oversize file through.
 */
const DEFAULT_UPLOAD_LIMITS: UploadLimits = {
  attachmentMaxMb: 100,
  attachmentTotalMb: 120,
  attachmentMaxCount: 20,
  imageMaxMb: 20,
  imageMaxCount: 20,
  attachmentLimitMinMb: 1,
  attachmentLimitMaxMb: 200,
};

/**
 * A GET /api/me issued right after a successful login failed: does the session it was meant to
 * read still stand? A 401 is the one answer that says it does not — the login held, but the
 * session cookie never took (blocked cookies, a cross-site context, a proxy dropping
 * `Set-Cookie`), so there is no session to adopt a user onto, and the client's 401 handler has
 * already cleared the user. Any other failure (offline, a 5xx) leaves the session standing and
 * costs only the flags that read would have refreshed.
 *
 * Exported as a test seam: this package's vitest runs in node with no DOM, so the decision is
 * asserted by value rather than by mounting the Provider.
 */
export function loginSessionSurvives(error: unknown): boolean {
  return !(error instanceof ApiError && error.status === 401);
}

/**
 * Stand-in until GET /api/me answers, matching the server's shipped defaults. The window is the
 * mount-time fetch, before a composer can be used at all, and the policy shapes what a tab
 * uploads rather than what the server accepts — so a stale value here costs at most one image
 * that was re-encoded, or not, against the previous setting.
 */
const DEFAULT_UPLOAD_POLICY: UploadPolicy = {
  attachmentMaxCount: 20,
  imageCompression: true,
  imageCompressionOverMb: 4,
  imageCompressionMinMb: 1,
  imageCompressionMaxMb: 64,
};

interface AuthContextValue {
  /** undefined = initializing; null = not logged in. */
  user: UserInfo | null | undefined;
  /**
   * Whether Workspace HTML previews open on a separate origin. False means this
   * deployment falls back to the same-origin sandbox, where `localStorage`, cookies and
   * third-party embeds do not work — the Files panel warns before opening. Comes from
   * /api/me because it depends on the host the browser is using.
   */
  previewIsolated: boolean;
  /**
   * How THIS session was established — the one fact that tells the desktop app's own window
   * ("desktop", a session the shell minted for itself, whoever started the server) from every
   * other page (see isDesktopShellWindow in lib/account-menu). The UI then hides the logout
   * entry and the initial-password banner and updates through the shell. "desktop" and
   * "setup" may change the password without the old one (see omitsOldPassword). "remote" is a page reached through Penguin
   * Remote and is treated like "password" everywhere. ("token" marks Bearer-authenticated API
   * callers and never occurs in a browser session; it is carried for type parity with the
   * server.)
   */
  sessionVia: MeResponse["sessionVia"];
  /**
   * How this server wants uploads handled (admin-settable). The composer reads it to decide
   * whether a large image is re-encoded before it is uploaded.
   */
  uploadPolicy: UploadPolicy;
  /**
   * Whether company mode is enabled server-wide (the admin master switch in server settings,
   * default off). Off hides the work-mode switch for everyone and 404s every organization
   * route; the user's own preference (`UiPrefs.companyMode`) only hides the switch for them.
   */
  companyMode: boolean;
  login: (userId: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  /** Refetch /api/me (e.g. to refresh the passwordIsInitial flag after a password change). */
  refresh: () => Promise<void>;
  /**
   * Adopt a user the server has just returned — the Profile page's save. `refresh()` would
   * reach the same state through a second request, and the fields it would bring back with it
   * (previewIsolated, the upload limits) did not change, so the response is the cheaper and
   * more direct source: the sidebar's avatar and name move in the same commit as the save.
   */
  setUserInfo: (user: UserInfo) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/** The boot's `GET /api/me`, until the provider's mount has used it — see {@link prefetchMe}. */
let bootMe: Promise<MeResponse> | null = null;

/**
 * Asks `GET /api/me` before the app mounts, so the answer is on its way while the boot waits
 * for `GET /api/install` (main.tsx) instead of being asked only after it. The provider's
 * mount takes this request rather than making its own, and lets go of it only once a mount
 * that was not torn down has read it: StrictMode's first mount in development is cleaned up
 * before any answer can reach it, and its second takes the same request.
 */
export function prefetchMe(): void {
  if (bootMe !== null) return;
  bootMe = api.getMe();
  bootMe.catch(() => {}); // read by the provider's mount, which handles the failure
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserInfo | null | undefined>(undefined);
  // Assume isolated until told otherwise: the warning is the exceptional state, and
  // flashing it during initialization would be noise.
  const [previewIsolated, setPreviewIsolated] = useState(true);
  const [sessionVia, setSessionVia] = useState<MeResponse["sessionVia"]>("password");
  const [uploadPolicy, setUploadPolicy] = useState<UploadPolicy>(DEFAULT_UPLOAD_POLICY);
  // Off until /api/me says otherwise, as it is on a server nobody has turned it on: the mode
  // switch must not flash for a server that has company mode off.
  const [companyMode, setCompanyMode] = useState(false);

  // Any API returning 401 (session expired / database rebuilt) clears the current user, and
  // RequireAuth redirects back to the login page.
  // Must be registered before the GET /api/me effect below (effects in the same component
  // run in declaration order).
  useEffect(() => {
    setUnauthorizedHandler(() => {
      // The session is gone: nothing more can reach the account, and the journal keeps what
      // was pending for this account's next sign-in. What machines answered it is not kept.
      stopAccountSync();
      clearDraftUploads();
      forgetCatalogs(() => true);
      setUser(null);
      setPerfSwitch(false);
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (bootMe ?? api.getMe())
      .then(async (res) => {
        if (cancelled) return;
        bootMe = null;
        // A refused read already signed the client out (the 401 handler): nothing to adopt.
        if (!(await startAccountSync(res.user.userId)) || cancelled) return;
        setUser(res.user);
        setPreviewIsolated(res.previewIsolated);
        setSessionVia(res.sessionVia);
        setUploadPolicy(res.uploadPolicy);
        setCompanyMode(res.companyMode);
        setPerfSwitch(res.telemetry === true);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        bootMe = null;
        if (err instanceof ApiError && err.status === 401) setUser(null);
        else setUser(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // A window that only reads — a tab left open overnight, a page with no live stream —
  // learns nothing about a session revoked meanwhile until its reader acts, and then finds
  // out through a failed action. Re-asking when the window comes back to the foreground is
  // one request at the moment someone is about to use it, and probeSession collapses a
  // burst of focus events into that one request.
  const signedIn = user !== null && user !== undefined;
  useEffect(() => {
    if (!signedIn) return;
    const recheck = () => {
      if (document.visibilityState === "hidden") return;
      void probeSession();
    };
    window.addEventListener("focus", recheck);
    document.addEventListener("visibilitychange", recheck);
    return () => {
      window.removeEventListener("focus", recheck);
      document.removeEventListener("visibilitychange", recheck);
    };
  }, [signedIn]);

  const login = useCallback(async (userId: string, password: string) => {
    const res = await api.login({ userId, password });
    // previewIsolated only rides on GET /api/me, and the mount-time fetch ran before
    // this session existed — without a refetch, a deployment with no separate preview
    // origin would keep the optimistic `true` after a UI login (navigation is
    // client-side, so nothing else re-asks) and the Files panel would take the isolated
    // preview path it can't actually serve. Never fail the login over it: the session
    // cookie is already set, so a transient /me error just leaves the default in place
    // until the next refresh.
    //
    // The user is adopted together with that answer, not before it: the shell mounts the
    // moment there is a user, and a shell mounted on the pre-login flags acts on them — the
    // company store reads an "off" master switch as its cue to put the chosen work mode
    // back to development, which would cost every UI login a company choice.
    try {
      const me = await api.getMe();
      if (!(await startAccountSync(me.user.userId))) return;
      setUser(me.user);
      setPreviewIsolated(me.previewIsolated);
      setSessionVia(me.sessionVia);
      setUploadPolicy(me.uploadPolicy);
      setCompanyMode(me.companyMode);
      setPerfSwitch(me.telemetry === true);
    } catch (e) {
      // Login itself succeeded; adopt the user and keep the optimistic defaults — unless the
      // read came back 401, which says the session cookie never took. Adopting a user on a
      // session that does not exist would undo the 401 handler's setUser(null) in the same
      // continuation and mount the shell over a dead session.
      if (loginSessionSurvives(e) && (await startAccountSync(res.user.userId))) {
        setUser(res.user);
      }
    }
  }, []);

  const logout = useCallback(async () => {
    // Before the session ends: afterwards nothing pending could reach the account.
    await Promise.race([
      flushAccountSync(),
      new Promise<void>((resolve) => setTimeout(resolve, SIGN_OUT_FLUSH_MS)),
    ]);
    stopAccountSync();
    clearDraftUploads();
    // The download list names files: nothing of it stays for the next person in this browser.
    clearDownloads();
    try {
      await api.logout();
    } finally {
      forgetCatalogs(() => true);
      setUser(null);
      setPerfSwitch(false);
    }
  }, []);

  const setUserInfo = useCallback((next: UserInfo) => setUser(next), []);

  const refresh = useCallback(async () => {
    const res = await api.getMe();
    setUser(res.user);
    setPreviewIsolated(res.previewIsolated);
    setSessionVia(res.sessionVia);
    setCompanyMode(res.companyMode);
    setPerfSwitch(res.telemetry === true);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        previewIsolated,
        sessionVia,
        uploadPolicy,
        companyMode,
        login,
        logout,
        refresh,
        setUserInfo,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within an AuthProvider");
  return ctx;
}
