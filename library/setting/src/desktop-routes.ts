/**
 * The desktop routes: POST /api/desktop/shutdown and the GET /api/desktop/work the shell asks
 * before it, the client-update relay under /api/desktop/update, the tray-icon preference at /api/desktop/tray, the Privacy & Security
 * pane at /api/desktop/privacy-settings and a second window at /api/desktop/window.
 *
 * Every server serves them, whoever started it: there is no desktop mode. What they check is
 * the caller — the desktop app's own window, a session the shell minted into the data root
 * (`sessionVia === "desktop"`) — and whether a shell is linked right now (desktop-link.ts);
 * with none, a relayed command answers 503 `shell_unreachable`.
 *
 * The route groups are this package's (they speak the desktop service's own vocabulary); the
 * @Component classes that bind them into the platform tree stay with the server
 * (`http/routes/desktop.ts`), because they reach the HMR layer's `Desktop` capability handle,
 * which a library cannot name. The server file re-exports everything here.
 */
import { Hono } from "hono";
import type { Context } from "hono";
import type { AppEnv } from "@prismshadow/penguin-library-http/app-env";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import type { DesktopService } from "./desktop-service.js";
import type {
  DesktopTrayPatch,
  DesktopTrayStatusResponse,
  DesktopUpdateStatusResponse,
  DesktopWorkResponse,
} from "./types.js";

/**
 * The shell's service as the platform sees it. Null only on a layer older than the desktop
 * link outside its desktop mode: such a server has no shell to relay to at all.
 */
export interface DesktopRouteDeps {
  desktop: DesktopService | null;
}

export interface DesktopStopDeps extends DesktopRouteDeps {
  /** What a stop of this server would cut off right now, over every Project. */
  work: () => Promise<DesktopWorkResponse>;
}

/** Delay between answering 202 and starting shutdown: lets the response flush. */
const SHUTDOWN_DELAY_MS = 50;

/**
 * The graceful stop, for the desktop shell: the shell stops the server it started this way when
 * it quits, and before an app update it stops any server of its installation on its data root,
 * whoever started that one. Its credential is the session it minted into the data root — the
 * same authority as signalling the process, which whoever can write the root also has — so the
 * caller must be an admin `desktop` session; a browser's session, even an admin's, may not.
 *
 * What the stop would cut off is the same caller's to ask first (`/work`): it names no Session, only
 * the programs in terminals, and counts those of every user, since the stop ends them all.
 */
export function desktopRoutes(deps: DesktopStopDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  const requireShell = (c: Context<AppEnv>): void => {
    if (c.var.sessionVia !== "desktop" || !c.var.user.isAdmin) {
      throw new HttpError(403, "desktop_shell_only", "Only the desktop app may stop this server.");
    }
  };

  app.get("/work", async (c) => {
    requireShell(c);
    return c.json((await deps.work()) satisfies DesktopWorkResponse);
  });

  app.post("/shutdown", (c) => {
    requireShell(c);
    const desktop = deps.desktop;
    if (!desktop)
      throw new HttpError(503, "shell_unreachable", "This server cannot be stopped here.");
    setTimeout(() => desktop.requestShutdown(), SHUTDOWN_DELAY_MS).unref();
    return c.body(null, 202);
  });

  return app;
}

/**
 * The shared gate for the page-facing desktop surfaces: only the desktop app's own window
 * (`sessionVia === "desktop"`, the same rule as the change-password gate, inverted), whoever
 * started the server. A browser signed into the same server must not read the machine's
 * updater state, restart its GUI app, or reach into the chrome of a window it is not looking
 * at. Whether a shell is linked is the relay's answer (503 below), not this gate's.
 */
function shellSessionOf(
  deps: DesktopRouteDeps,
  c: Context<AppEnv>,
  refusal: string,
): DesktopService | null {
  if (c.var.sessionVia !== "desktop") throw new HttpError(403, "desktop_shell_only", refusal);
  return deps.desktop;
}

/**
 * Client-update relay routes. Restricted to the shell's own window (`sessionVia ===
 * "desktop"`): a browser signed into the same server must not read the machine's updater
 * state or restart its GUI app. Consent is collected by the page's update modal before each POST:
 * `download` fetches only the release the shell has offered, and `install` restarts only
 * into what its updater already downloaded and verified.
 *
 * The relay members are optional on the service: a layer older than the update modal has
 * none, and this platform still runs on it — with no status and a 503 for every command.
 */
export function desktopUpdateRoutes(deps: DesktopRouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  const requireShellSession = (c: Context<AppEnv>): DesktopService | null =>
    shellSessionOf(deps, c, "Client updates are managed from the desktop app's own window.");

  const relay = (action: "check" | "download" | "install", c: Context<AppEnv>) => {
    const desktop = requireShellSession(c);
    if (!desktop?.requestUpdateCommand?.(action)) {
      throw new HttpError(503, "shell_unreachable", "The desktop shell is not listening.");
    }
    return c.body(null, 202);
  };

  app.get("/", (c) => {
    const desktop = requireShellSession(c);
    const status = desktop?.getUpdateStatus?.() ?? null;
    // A service from an older layer has no isLinked: its shell is its parent process, always there.
    const linked = desktop !== null && (desktop.isLinked?.() ?? true);
    return c.json({ status, linked } satisfies DesktopUpdateStatusResponse);
  });
  app.post("/check", (c) => relay("check", c));
  app.post("/download", (c) => relay("download", c));
  app.post("/install", (c) => relay("install", c));
  // The shell saves the switch and pushes its state back, so the GET is what tells the truth.
  app.put("/auto-check", async (c) => {
    const desktop = requireShellSession(c);
    const body = (await c.req.json().catch(() => null)) as { enabled?: unknown } | null;
    if (typeof body?.enabled !== "boolean") {
      throw new HttpError(400, "invalid_auto_check", "enabled must be a boolean.");
    }
    if (!desktop?.requestUpdateAutoCheck?.(body.enabled)) {
      throw new HttpError(503, "shell_unreachable", "The desktop shell is not listening.");
    }
    return c.body(null, 202);
  });

  return app;
}

/**
 * The tray-icon preference. GET reads what the shell last pushed — null until that first push,
 * which the page reads as on, the shell's own default (and again after the shell unlinks). PUT relays a patch — the switch, the
 * page's UI language, or both; the shell applies it, persists it and pushes the new state
 * straight back, so the answer here is an acknowledgement and the GET is what tells the truth.
 * Like the update relay, the members are optional on a layer older than the tray icon.
 */
export function desktopTrayRoutes(deps: DesktopRouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const refusal = "The tray icon is managed from the desktop app's own window.";

  app.get("/", (c) => {
    const desktop = shellSessionOf(deps, c, refusal);
    const status = desktop?.getTrayStatus?.() ?? null;
    return c.json({ status } satisfies DesktopTrayStatusResponse);
  });

  app.put("/", async (c) => {
    const desktop = shellSessionOf(deps, c, refusal);
    const body = (await c.req.json().catch(() => null)) as {
      showTrayIcon?: unknown;
      locale?: unknown;
    } | null;
    const patch: DesktopTrayPatch = {};
    if (body?.showTrayIcon !== undefined) {
      if (typeof body.showTrayIcon !== "boolean") {
        throw new HttpError(400, "invalid_show_tray_icon", "showTrayIcon must be a boolean.");
      }
      patch.showTrayIcon = body.showTrayIcon;
    }
    if (body?.locale !== undefined) {
      if (body.locale !== "zh" && body.locale !== "en") {
        throw new HttpError(400, "invalid_locale", 'locale must be "zh" or "en".');
      }
      patch.locale = body.locale;
    }
    // An empty patch is a caller bug, not a no-op worth relaying to the shell.
    if (patch.showTrayIcon === undefined && patch.locale === undefined) {
      throw new HttpError(400, "empty_tray_patch", "Pass showTrayIcon, locale, or both.");
    }
    if (!desktop?.requestTrayCommand?.(patch)) {
      throw new HttpError(503, "shell_unreachable", "The desktop shell is not listening.");
    }
    return c.body(null, 202);
  });

  return app;
}

/**
 * Opens System Settings at a Privacy & Security pane — Files and Folders, or Full Disk Access —
 * for the Workspace picker's box about a folder macOS refused. The shell opens it (on macOS
 * only) and sends nothing back, so the answer is an acknowledgement. Like the relays above, the
 * member is optional on a layer older than the picker's box.
 */
export function desktopPrivacySettingsRoutes(deps: DesktopRouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.post("/", async (c) => {
    const desktop = shellSessionOf(
      deps,
      c,
      "System Settings is opened from the desktop app's own window.",
    );
    const body = (await c.req.json().catch(() => null)) as { pane?: unknown } | null;
    const pane = body?.pane;
    if (pane !== "files" && pane !== "fullDisk") {
      throw new HttpError(400, "invalid_privacy_pane", 'pane must be "files" or "fullDisk".');
    }
    if (!desktop?.requestPrivacySettings?.(pane)) {
      throw new HttpError(503, "shell_unreachable", "The desktop shell is not listening.");
    }
    return c.body(null, 202);
  });

  return app;
}

/**
 * Opens another window of the desktop app on the App, for the command palette's New Window.
 * The page cannot open one itself: the shell refuses a window-open request for the App from
 * any page, because it cannot tell the App's own frame from the Agent-written HTML the Files
 * panel previews. So the request comes here, where the session is what is checked, and the
 * shell opens the window. It sends nothing back, so the answer is an acknowledgement; a shell
 * older than this route ignores the frame, and nothing opens. Like the relays above, the
 * member is optional on a layer older than the route.
 */
export function desktopWindowRoutes(deps: DesktopRouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.post("/", (c) => {
    const desktop = shellSessionOf(
      deps,
      c,
      "A window of the desktop app is opened from the desktop app's own window.",
    );
    if (!desktop?.requestOpenWindow?.()) {
      throw new HttpError(503, "shell_unreachable", "The desktop shell is not listening.");
    }
    return c.body(null, 202);
  });

  return app;
}
