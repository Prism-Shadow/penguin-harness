/**
 * Browser-safe wire DTOs and shared constants for `@prismshadow/penguin-library-setting`.
 */
import type { HarnessHistory, VersionReport } from "@prismshadow/penguin-core";
import type { IfacesDiff } from "@prismshadow/penguin-hmr";

// ---------------------------------------------------------------------------
// Theme packs (per server: an admin imports, every account picks; PRFC-0026)
// ---------------------------------------------------------------------------
//   GET    /api/themes                  → ThemePacksResponse (any user): the imported packs
//                                         only, in the order they were installed; the client
//                                         ships its built-in packs itself
//   GET    /api/themes/:id/files/<path> → one file the pack serves (any user): its `index.css`,
//                                         a font or a drawing; 404 for anything else
//   POST   /api/themes[?replace=1]      → 201 ThemePackImportResponse (admin). The body is the
//                                         raw zip sent as `application/octet-stream`. Refusals:
//                                         400 `theme_invalid` (details: ThemeInvalidDetails),
//                                         400 `theme_id_reserved`, 409 `theme_exists` (details:
//                                         `themeId`) unless `replace=1`, 413 `theme_too_large`,
//                                         422 `theme_api_unsupported`, 503 `themes_unavailable`
//   DELETE /api/themes/:id              → 204 (admin); 400 `theme_builtin`, 404 `theme_not_found`
//   GET    /api/themes/:id/export       → the pack as a zip attachment (any user), built-in or
//                                         imported; 404 `theme_not_found`
// Every write tells every signed-in tab with `themes_changed` on the user event stream.

/** A theme mode, as a manifest names it. */
export type ThemePackMode = "light" | "dark";

/**
 * What a pack builds on: `modern`, Frost's token values and its hook recipes (the root carries
 * `data-theme-base="modern"`); `foundation`, Frost's values only, as the fallback for a name the
 * pack leaves out.
 */
export type ThemePackBase = "modern" | "foundation";

/** The three colours a picker draws for a pack in one mode, as hex. */
export interface ThemePackSwatch {
  canvas: string;
  ink: string;
  accent: string;
}

/** One accent preset a pack offers: the `data-accent` id its `accents.css` declares, and its dot. */
export interface ThemePackAccentPreset {
  id: string;
  swatch: string;
}

/**
 * An imported pack as the picker and the pre-paint cache read it: its normalised manifest
 * (`pack.json`), plus where its stylesheet is served and at which version. `v` is a digest of
 * the pack's content and of the cascade layer order the served Web App build puts in front of its
 * stylesheet, so it changes when a replace changes anything, or a new build changes that order,
 * and a cached stylesheet misses; `href` is `/api/themes/<id>/files/index.css?v=<v>`, which the
 * browser builds from `id` and `v` itself before the first paint.
 */
export interface ThemePackDto {
  /** `^[a-z][a-z0-9-]{1,31}$`, never a built-in pack's id. */
  id: string;
  names: { zh: string; en: string };
  /** The pack's own semver. */
  version: string;
  /** The theme API the pack targets; a build implementing a lower one lists it and never loads it. */
  api: number;
  base: ThemePackBase;
  /** The modes the pack declares; a mode it leaves out renders from the base. */
  modes: ThemePackMode[];
  swatches: Record<ThemePackMode, ThemePackSwatch>;
  accent: {
    /** The theme's own accent per mode: what `neutral` paints. */
    own: Record<ThemePackMode, string>;
    /** The presets, in the picker's order. */
    presets: ThemePackAccentPreset[];
  };
  /** The family each stack puts first. */
  fonts: { sans: string; ui: string; mono: string; cjk: string; display: string };
  /** The built-in Agent-avatar variant the pack shows, when it shows its own. */
  avatar?: string;
  href: string;
  /** Hex, 8–64 characters. */
  v: string;
}

/** GET /api/themes. */
export interface ThemePacksResponse {
  themes: ThemePackDto[];
}

/** POST /api/themes: the pack as it is now installed. */
export interface ThemePackImportResponse {
  theme: ThemePackDto;
}

/** The codes the theme-pack routes refuse with, beside the shared `admin_required`. */
export type ThemePackErrorCode =
  | "theme_invalid"
  | "theme_id_reserved"
  | "theme_exists"
  | "theme_too_large"
  | "theme_api_unsupported"
  | "theme_builtin"
  | "theme_not_found"
  | "themes_unavailable";

/**
 * `details` of a 400 `theme_invalid`: the first thing the validator refused, so a designer can go
 * to it. `file` is the entry's path inside the pack (`recipes.css`, `fonts/hand.woff2`, the
 * entry a zip may not hold); `line` and `column` (1-based, decimal strings) are present when the
 * refusal points into a stylesheet or the manifest.
 */
export interface ThemeInvalidDetails {
  file: string;
  reason: string;
  line?: string;
  column?: string;
}

// ---------------------------------------------------------------------------
// The account's keyboard shortcut overrides (`ui_prefs.keybindings`).
// ---------------------------------------------------------------------------

/**
 * The account's keyboard shortcut overrides, one section per platform (the Web App's `Mod` token
 * is ⌘ on macOS and Ctrl elsewhere, so a deliberate macOS-only binding must not leak to Windows).
 * Each section maps a command id to a chord string ("Mod+Shift+KeyW") or null (explicitly
 * unbound); only rows that differ from the Web App's default are present. Bounded on write by
 * the `./keybindings` validator.
 */
export interface StoredKeybindings {
  v: 1;
  mac?: Record<string, string | null>;
  windows?: Record<string, string | null>;
  linux?: Record<string, string | null>;
}

// ---------------------------------------------------------------------------
// The desktop link and the frames it carries
// ---------------------------------------------------------------------------

/**
 * The desktop link's WebSocket path: a desktop shell signed in with a session it minted into
 * the data root (`via = desktop`) opens it to whichever server holds that root, and every frame
 * below travels over it, one JSON message per WebSocket message (desktop-link.ts).
 */
export const DESKTOP_LINK_PATH = "/api/desktop/link";

/**
 * The close code of a link another desktop shell took over: the server keeps one link at a
 * time, and a shell whose link was closed with this code does not reconnect.
 */
export const DESKTOP_LINK_REPLACED = 4001;

/**
 * GET /api/desktop/work (admin desktop-shell sessions only): what stopping this server would cut
 * off right now. The shell asks before it quits, and quits without a word when it is all zero.
 */
export interface DesktopWorkResponse {
  /** Conversations answering, compacting, or with a subagent still working. */
  chats: number;
  /** Messages waiting for a run to end before they are sent. */
  messages: number;
  /** Commands conversations left running in the background. */
  commands: number;
  /** Terminals with a program running, in the background and stopped ones too. */
  terminals: number;
  /** The names of those programs, one for each. */
  programs: string[];
}

/**
 * The desktop shell's updater snapshot, pushed over the desktop link and served at
 * GET /api/desktop/update. `state` is the
 * discriminator; the optional fields belong to the states named on them.
 *
 * The shell never downloads on its own: a check ends in `available`, and the download
 * starts only on the page's (or the native dialog's) say-so — the `download` command. A
 * `downloaded` build stays the reported state until it is installed: a later periodic
 * check (or its failure) must not hide the actionable "restart to install" step.
 */
export interface DesktopUpdateStatus {
  /** Installed shell version (Electron app.getVersion()). */
  appVersion: string;
  /**
   * Bumped by the shell on every updater event it folds, whether or not the visible
   * state changed. A row-initiated check settles when the seq has moved past its
   * at-click value and the state is no longer `checking` — snapshot equality can't
   * carry that signal (a check that ends where it started is byte-identical).
   */
  seq?: number;
  state:
    | "idle"
    | "checking"
    | "up-to-date"
    | "available"
    | "downloading"
    | "downloaded"
    | "error"
    | "unsupported";
  /** The newer release: offered (`available`), being fetched (`downloading`) or ready to install (`downloaded`). */
  version?: string;
  /** Download progress 0–100 (`downloading`). */
  percent?: number;
  /** Updater failure text (`error`). */
  message?: string;
  /** Why this install form cannot update itself (`unsupported`): dev run, or a Linux install that is not an AppImage (e.g. .deb — the system package manager owns it). */
  reason?: "dev" | "linux-not-appimage";
  /**
   * Whether the shell looks for releases on its own: the user's switch, or off because the
   * environment says so (`PENGUIN_UPDATE_CHECK=off`), which the switch cannot undo. Absent from
   * a shell older than the switch and from an install that cannot update itself; the page then
   * offers no switch.
   */
  autoCheck?: DesktopUpdateAutoCheck;
}

export type DesktopUpdateAutoCheck = "on" | "off" | "off-by-env";

/**
 * GET /api/desktop/update (desktop-shell sessions only): the latest shell snapshot.
 * `status` is null until the shell's first push lands (a beat after server start).
 */
export interface DesktopUpdateStatusResponse {
  status: DesktopUpdateStatus | null;
  /**
   * Whether a desktop app is linked to this server right now. False while none is: the page
   * says the app is not connected yet instead of "not checked yet". Absent from a platform
   * older than the desktop link, which the page reads as linked.
   */
  linked?: boolean;
}

/** Shell → server push over the desktop link. */
export interface DesktopUpdaterStatusMessage {
  type: "desktop-updater-status";
  status: DesktopUpdateStatus;
}

/**
 * Server → shell command over the desktop link (relayed from
 * POST /api/desktop/update/check|download|install): look for a release, fetch the one
 * offered, or restart into the one downloaded.
 */
export interface DesktopUpdaterCommandMessage {
  type: "desktop-updater-command";
  action: "check" | "download" | "install";
}

/** PUT /api/desktop/update/auto-check: the switch for the shell's automatic release check. */
export interface DesktopUpdateAutoCheckRequest {
  enabled: boolean;
}

/** Server → shell command over the desktop link (relayed from PUT /api/desktop/update/auto-check). The shell answers with a status push. */
export interface DesktopUpdateAutoCheckMessage extends DesktopUpdateAutoCheckRequest {
  type: "desktop-update-auto-check";
}

// Desktop tray icon (over the desktop link)
//
// The shell keeps an icon in the system tray for as long as the app runs, and Settings ›
// Appearance is where it is turned off and on. The switch rides the desktop link with the
// client updater above: the shell pushes what it currently shows,
// the page reads it at GET /api/desktop/tray and writes through PUT, which is relayed
// back. The window stays a plain browser — no renderer IPC bridge.
//
// The page reports its UI language over the same route, so the tray menu reads in the
// language the window does. The shell cannot see that preference itself: it lives in the
// browser's localStorage, on the other side of a boundary this design keeps one-way.

/** The two languages the Web App has; the shell's tray menu follows whichever is in use. */
export type DesktopTrayLocale = "zh" | "en";

/** What the shell is currently doing about its tray icon. */
export interface DesktopTrayStatus {
  /** Whether an icon is shown in the system tray while the app runs. */
  showTrayIcon: boolean;
  /**
   * The language the tray menu is drawn in. Until a page reports one the shell uses the
   * device language, so this can differ from the Web App's until the first report lands.
   */
  locale: DesktopTrayLocale;
}

/**
 * What one PUT asks the shell to change. Every field is optional and a request must carry at
 * least one: the switch and the language reach this route from different parts of the page.
 */
export interface DesktopTrayPatch {
  showTrayIcon?: boolean;
  locale?: DesktopTrayLocale;
}

/**
 * GET / PUT /api/desktop/tray (desktop-shell sessions only): the tray preference.
 * `status` is null until the shell's first push lands (a beat after server start); a
 * client that finds null reads it as on, which is the shell's own default.
 */
export interface DesktopTrayStatusResponse {
  status: DesktopTrayStatus | null;
}

/** Shell → server push over the desktop link. */
export interface DesktopTrayStatusMessage {
  type: "desktop-tray-status";
  status: DesktopTrayStatus;
}

/**
 * Server → shell command over the desktop link (relayed from PUT
 * /api/desktop/tray). A patch, not a snapshot: the switch and the language are written by
 * different parts of the page at different moments, and neither should have to restate the
 * other's value to change its own.
 */
export interface DesktopTrayCommandMessage {
  type: "desktop-tray-command";
  showTrayIcon?: boolean;
  locale?: DesktopTrayLocale;
}

// Desktop folder access (macOS, over the desktop link)
//
// macOS privacy protection (TCC) guards Desktop, Documents, Downloads and removable and network
// volumes. It asks the user only on behalf of an app it holds responsible for a read, and lists
// under Files and Folders only the apps it has asked about; any other read gets a silent EPERM.
// The Workspace picker's "Allow access" therefore goes to the shell, over the desktop
// link with the updater and tray above: its main process reads the folder once in the app's own
// name and says whether it could, and once the app is allowed its children read too — a server
// the app started and the agents' shells under it; a server started from a terminal or by
// launchd answers to whoever started it. The page can also have the shell open
// the Privacy & Security pane to change it. What either outcome means for the user is the
// page's to say; the shell only reports.

/** What the shell's read of one folder came to. */
export interface DesktopFolderAccessResult {
  /** The folder could be read. Always true off macOS, where the shell reads nothing. */
  granted: boolean;
  /** The failed read's errno code (`EPERM`, `EACCES`, `ENOENT`, …); `EINVAL` for a path that is not absolute. */
  code?: string;
  /**
   * Whether the app is a packaged build (Electron's `app.isPackaged`). An unpackaged one is a
   * development instance started from a terminal, and macOS holds that terminal responsible
   * for its reads rather than the app.
   */
  packaged: boolean;
}

/** Server → shell request over the desktop link (relayed from POST /api/projects/:projectId/dirs/access). */
export interface DesktopFolderAccessMessage {
  type: "desktop-folder-access";
  /** Pairs the reply with its request. */
  id: string;
  /** The folder to read, as an absolute path. */
  path: string;
}

/** Shell → server reply to one {@link DesktopFolderAccessMessage}, carrying its `id`. */
export interface DesktopFolderAccessResultMessage extends DesktopFolderAccessResult {
  type: "desktop-folder-access-result";
  id: string;
}

/** POST /api/projects/:projectId/dirs/access: the shell's answer, for the picker to act on. */
export interface DirAccessResponse {
  granted: boolean;
  packaged: boolean;
}

/** The Privacy & Security panes the page may open: Files and Folders, and Full Disk Access. */
export type DesktopPrivacyPane = "files" | "fullDisk";

/** Server → shell command over the desktop link (relayed from POST /api/desktop/privacy-settings). No reply. */
export interface DesktopOpenPrivacySettingsMessage {
  type: "desktop-open-privacy-settings";
  pane: DesktopPrivacyPane;
}

/** Server → shell command over the desktop link (relayed from POST /api/desktop/window). No reply. */
export interface DesktopOpenWindowMessage {
  type: "desktop-open-window";
}

/**
 * A native action the host process can run on the page's behalf — what the desktop shell's
 * application menu used to offer, reached from the command palette instead (the menu bar
 * stays hidden so a lone Alt no longer takes the keyboard). A plain server offers none.
 *
 * `open-devtools` is the same story one step further: the shell's View menu toggles DevTools
 * and the shell binds F12 to it, but neither is visible with the menu bar hidden — so
 * someone reading a console error has to be told a key. Naming it here makes it findable.
 * It stays a HOST command, run by the shell on its own window: the page is a plain browser
 * environment with no bridge of its own, and adding one for this was rejected
 * (packages/desktop/src/main.ts).
 *
 * This list is NOT the set of runnable commands — {@link HostCommandOffer} is, and the host
 * writes it. What this list holds is the ids this build has its OWN words for, so the page
 * can show a better label than the host sent (translated, with search terms). An id absent
 * here is still offered, still runnable, and shown in the host's words.
 */
export const HOST_COMMANDS = ["install-cli", "check-updates", "open-devtools"] as const;
export type HostCommand = (typeof HOST_COMMANDS)[number];

/**
 * The ids the legacy `commands` field of `GET /api/command` may carry — the set the page
 * that predates `offers` knows. That page looks every id up in a table of its own and
 * throws on a miss, so this set is PINNED: an id added to {@link HOST_COMMANDS} travels
 * only in `offers` (whose words ride along) until the old page is gone. Filtering by the
 * build's own `HOST_COMMANDS` here would leak each new id to a page that cannot say it.
 */
export const LEGACY_HOST_COMMANDS = ["install-cli", "check-updates"] as const;

/**
 * One command the host offers, carrying the words to show for it.
 *
 * The words travel WITH the command because the three programs involved ship apart: the
 * shell reaches users through an installer, the server and the page through a hot push. A
 * page that could only render commands it already had words for made the offer list pointless
 * — a host could never offer anything new — and reading words it did not have blanked it.
 *
 * `command` is opaque to both server and page: the host decides what it means and the host
 * runs it. Neither side validates it against a list of its own; the only question either asks
 * is whether the host offered it.
 */
export interface HostCommandOffer {
  command: string;
  label: string;
  /** The same words in Chinese. A host with only one language sends it in both. */
  labelZh: string;
  /**
   * The host asks the page to suggest this command now — the desktop shell's `penguin`
   * install when a launch found it needs administrator permission. The page shows the words
   * as a dismissible banner whose button runs the command. Absent when there is nothing to
   * suggest, and from a host older than the field.
   */
  notice?: HostCommandNotice;
}

/** The words of a host's suggestion, in both languages the App speaks (see {@link HostCommandOffer}). */
export interface HostCommandNotice {
  text: string;
  /** The same words in Chinese. A host with only one language sends it in both. */
  textZh: string;
}

/** Shell → server push over the desktop link, once per link: what this host offers. */
export interface HostCommandsMessage {
  type: "host-commands";
  commands: HostCommandOffer[];
}

/** `GET /api/command` (admin): what the host offers — empty under a plain server, or before the shell's push. */
export interface HostCommandsResponse {
  /**
   * The offered ids this build also has words for, and nothing else.
   *
   * For pages older than `offers`, which look up every id in a table of their own: an id
   * they have never heard of throws while they build the palette, and a throw there blanks
   * the App. So this field stays conservative and the new field carries everything.
   */
  commands: HostCommand[];
  /** Everything the host offers, in the host's words. What a current page renders. */
  offers: HostCommandOffer[];
}

/** Server → shell: run one. `POST /api/command/:command` sends it. */
export interface HostCommandMessage {
  type: "host-command";
  command: string;
}

// ---------------------------------------------------------------------------
// Admin server settings (`GET|PUT /api/admin/settings`) and the outbound-proxy
// reachability probe beside them. The server's `api/types.ts` re-exports these so
// the Web App keeps reading them from the server's own `/api` surface.
// ---------------------------------------------------------------------------

/**
 * Admin-level server-global settings (SQLite server_settings):
 * two independent proxy switches sharing one optional explicit address. In every
 * on-state the effective NO_PROXY always includes localhost/127.0.0.1/::1 (loopback is
 * never proxied), and changes apply to newly initiated connections/spawns immediately —
 * no restart.
 */
export interface ServerSettings {
  terminalMaxOpen: number;
  browserMaxOpen: number;
  /**
   * "Application uses the proxy" (default on): the server's own outbound traffic (LLM
   * requests, the update check, image fetches). On with `proxyUrl` set = that address
   * for both http and https; on without an address = the proxy environment variables
   * HTTP_PROXY / HTTPS_PROXY (both spellings); off = always direct.
   */
  proxyForApp: boolean;
  /**
   * "Agent environment uses the proxy" (default on): agent command subprocess
   * environments. On with `proxyUrl` set = HTTP_PROXY / HTTPS_PROXY (plus lowercase
   * twins) injected as that address with the merged NO_PROXY, overriding inherited
   * values; on without an address = the host environment passes through unchanged;
   * off = the proxy variables are stripped (NO_PROXY kept).
   */
  proxyForAgent: boolean;
  /**
   * The shared explicit proxy address (a canonical URL — http(s):// or socks5:// /
   * socks://), or null = follow the proxy environment variables. When set it takes
   * precedence over HTTP_PROXY / HTTPS_PROXY wherever the owning switch is on.
   */
  proxyUrl: string | null;
  /**
   * Per-file cap for composer file attachments, in whole MB (default 100). Applies to the very
   * next upload — the validators read it per request, nothing is snapshotted at boot.
   */
  attachmentMaxMb: number;
  /**
   * Per-message total of decoded attachment bytes, in whole MB (default 120). Never below
   * `attachmentMaxMb`, so a message may always carry one full-size attachment. The global request
   * body cap is derived from this value (base64 inflates it by 4/3, plus headroom for one inline
   * image and the JSON framing), which is why raising it needs no separate setting.
   */
  attachmentTotalMb: number;
  /**
   * Company mode master switch (default on). Off stops the organization scheduler (no
   * calendar event or chat mention fires, nothing is backfilled when it is turned on again),
   * every `/api/projects/:projectId/organizations` route answers 404, and `GET /api/me`
   * reports it so clients hide the mode switch. Organizations on disk are untouched.
   */
  companyMode: boolean;
  /**
   * Whether users may drive their own Chrome through the PenguinHarness Browser extension
   * (default on). Off closes every connected extension (close code 4009), refuses new
   * connections, and makes the chrome backend unavailable (`extension_disabled`); pairings are
   * kept, so turning it on again lets the extensions reconnect.
   */
  browserExtensionsEnabled: boolean;
  /**
   * Whether external programs may talk to Agents through the Agent API (default on). Off answers
   * every `/api/amsp/v1` request 403 `agent_api_disabled` (a CORS preflight excepted); every
   * Agent's API switch, approval mode and keys are kept, so turning it on again restores them.
   */
  agentApiEnabled: boolean;
}

/** `GET /api/admin/settings`. */
export interface ServerSettingsResponse {
  settings: ServerSettings;
}

/** PUT body: every field optional, omitted fields keep their current value (mirrors prefs). */
export interface ServerSettingsUpdateRequest {
  terminalMaxOpen?: number;
  browserMaxOpen?: number;
  proxyForApp?: boolean;
  proxyForAgent?: boolean;
  /** Company mode master switch; see `ServerSettings.companyMode`. */
  companyMode?: boolean;
  /** Chrome extension switch; see `ServerSettings.browserExtensionsEnabled`. */
  browserExtensionsEnabled?: boolean;
  /** Agent API switch; see `ServerSettings.agentApiEnabled`. */
  agentApiEnabled?: boolean;
  /**
   * New proxy address. Accepted forms: any proxy URL undici's dispatcher takes —
   * `http://`, `https://`, `socks5://` / `socks://`, credentials allowed — or bare
   * `host[:port]` (normalized to `http://…`; only normalized values are stored, and the
   * response echoes the stored form). Empty/whitespace-only or null clears the address
   * (follow the environment variables); anything else is 400 `invalid_proxy_url`.
   */
  proxyUrl?: string | null;
  /**
   * New per-file attachment cap in whole MB. Must be an integer between 1 and 200; anything else
   * — a fraction, a string, 102400 for "100GB" — is 400 `invalid_attachment_limit` and writes
   * nothing.
   */
  attachmentMaxMb?: number;
  /**
   * New per-message total attachment cap in whole MB. Same 1..200 integer range, and additionally
   * must not be below the *effective* per-file cap (the value in the same PUT, or the stored one
   * when this PUT does not change it) — a total below the per-file cap would make a legal single
   * attachment unsendable. Violations are 400 `invalid_attachment_limit`.
   */
  attachmentTotalMb?: number;
}

/**
 * The endpoints the proxy reachability probe covers. A fixed list: the route takes a provider
 * id from this set and never a URL, so nothing a caller sends decides what the server fetches.
 *
 * GLM is two entries rather than one because it is two hosts: Z.AI serves the global endpoint
 * and BigModel the mainland one, they are reached over different routes, and a proxy can carry
 * one and not the other.
 */
export type ProxyProbeProvider =
  "openai" | "anthropic" | "gemini" | "deepseek" | "zai" | "bigmodel";

/**
 * One probe's verdict. `reachable` means an HTTP answer arrived, whatever its status — a
 * rejected credential still proves the whole path works. The rest are transport failures,
 * named so a proxy that swallows connections can be told apart from one whose address does
 * not resolve: `timeout` (no answer within the probe's window), `dns` (the name never
 * became an address), `refused` (the connection was refused at the TCP level), `tls` (the
 * handshake or the certificate failed) and `network` (anything else).
 */
export type ProxyProbeOutcome = "reachable" | "timeout" | "dns" | "refused" | "tls" | "network";

/**
 * One probe target. Served before any probe runs so the page can list what it is about to
 * request — the URLs are the concrete answer to "what does no API key mean here".
 */
export interface ProxyProbeTargetDto {
  provider: ProxyProbeProvider;
  /** The exact URL a probe requests, unauthenticated. */
  url: string;
}

/** What the probe endpoint would request, without requesting it. */
export interface ProxyProbeTargetsResponse {
  targets: ProxyProbeTargetDto[];
}

/** One provider's probe result. */
export interface ProxyProbeDto extends ProxyProbeTargetDto {
  outcome: ProxyProbeOutcome;
  /** Wall time in milliseconds until the answer's headers arrived, or until the attempt failed. */
  ms: number;
  /** The HTTP status, present only when `outcome` is `reachable`. */
  status?: number;
}

/**
 * One probe's answer. The route measures a single target per call: the page asks for all of
 * them at once and fills each row the moment its own answer lands, so one black-holed host
 * cannot hold every other result behind its timeout.
 */
export interface ProxyProbeResponse {
  probe: ProxyProbeDto;
}

// ---------------------------------------------------------------------------
// Install identity, languages, start-page contributions, and version/update
// ---------------------------------------------------------------------------

/** GET /api/install — opaque per-data-root id (null when unreadable/unwritable). */
export interface InstallResponse {
  installId: string | null;
}

/** One language a plugin contributes, as the listing reports it. */
export interface LanguageSummary {
  /** Canonical id: the fence info string, and the id both endpoints address. */
  id: string;
  displayName: string;
  /** Alternative fence info strings, needed BEFORE the grammar loads. */
  aliases?: string[];
  /** File extensions without the dot, for the Workspace file viewer. */
  extensions?: string[];
}

/** GET /api/languages: every language this App's plugins contributed, by id. */
export interface LanguageIndexResponse {
  languages: LanguageSummary[];
}

/** One contribution to a web slot: its id, the contributing module, and the slot's data. */
export interface WebContribution {
  id: string;
  from: string;
  [key: string]: unknown;
}

/** The data of one `StartPageModule.metrics` contribution. */
export type StartMetricData = {
  key: string;
  title: string;
  titleZh?: string;
  icon?: string;
  order: number;
  value: number;
  app?: string;
};

/** A start-page count as GET /api/contributions answers it. */
export type StartMetricContribution = WebContribution & StartMetricData;

/** How the web app draws a contributed surface: in an iframe of a document the contributing module serves. */
export type RendererRef = { iframe: { src: string; namespace: string } };

/** The data of one `WebModule.pages` contribution. */
export type WebPageData = {
  key: string;
  path: string;
  nav: "main" | "org" | "none";
  admin: boolean;
  renderer: RendererRef;
  parent?: string;
  title?: string;
  titleZh?: string;
  icon?: string;
  app?: { order: number };
};

/** A page contribution as GET /api/contributions answers it. */
export type WebPageContribution = WebContribution & WebPageData;

/** The data of one `WebModule.pageRemovals` contribution. */
export type WebPageRemovalData = {
  key: string;
};

/** A page removal as GET /api/contributions answers it. */
export type WebPageRemovalContribution = WebContribution & WebPageRemovalData;

/** GET /api/contributions: the contributions this generation of the App runs, by slot. */
export interface ContributionsResponse {
  pages: WebPageContribution[];
  pageRemovals: WebPageRemovalContribution[];
  agentTabs: WebContribution[];
  sessionTabs: WebContribution[];
  /** The server modules plugins provide that this generation runs, by name. */
  modules?: string[];
  /** The start page's contributed counts; this server always sends the list, an older one none. */
  startMetrics?: StartMetricContribution[];
}

/** GET /api/version: the running build's identity plus this root's pushed harness. */
export type VersionResponse = VersionReport;

/** GET /api/version/history: the harness versions this data root has committed, newest first. */
export type VersionHistoryResponse = HarnessHistory;

/** POST /api/version/history/rollback `{ id }`: the push back has started; the swap follows. */
export interface VersionRollbackResponse {
  started: true;
  id: string;
}

/** GET /api/version/history/diff?from=&to=: what changed between two stored interface tables. */
export type VersionHistoryDiffResponse = IfacesDiff;

/** GET /api/version/update-check: newest published release vs the running version. */
export interface UpdateCheckResponse {
  currentVersion: string;
  buildDate: string | null;
  latestVersion: string | null;
  updateAvailable: boolean;
  releaseUrl: string | null;
  publishedAt: string | null;
  checkedAt: string;
  disabled?: true;
  error?: "network" | "rate_limited" | "bad_response";
}

/** The outcome of one self-update run (`penguin update --yes` on the server host). */
export interface UpdateRunResponse {
  status: "updated" | "failed" | "unsupported";
  reason?: "not_launched_via_cli";
  output: string;
  needsRestart: boolean;
}

/** Where a running self-update is. */
export type UpdateJobPhase = "resolving" | "downloading" | "installing";

/** GET / POST /api/version/update (admin only): the self-update job. */
export interface UpdateJobStatus {
  state: "idle" | "running" | "done";
  targetVersion: string | null;
  phase?: UpdateJobPhase;
  percent?: number | null;
  output: string;
  result?: UpdateRunResponse;
  startedAt?: string;
  finishedAt?: string;
}

/** POST /api/version/restart (admin only). */
export interface RestartResponse {
  restarting: boolean;
  reason?: "no_supervisor";
}

/**
 * English fragments of the CLI's `penguin update` refusals (packages/cli/src/i18n.ts
 * `update.*`), one per refusal reason: a clean exit whose output carries one is "unsupported".
 */
export const UPDATE_REFUSAL_MARKERS: readonly string[] = [
  "runs from a source checkout", // sourceCheckout
  "Cannot tell how this penguin was installed", // unknownInstall
  "could not be identified", // npmUnknownManager
  "does not run on Windows", // windowsUnsupported
  "cannot run your package manager for you", // windowsGlobalInstall
];

// ---------------------------------------------------------------------------
// Account preferences and custom background image
// ---------------------------------------------------------------------------

/** The cap enforced for a background image, in characters of the data URL. */
export const BACKGROUND_IMAGE_MAX_CHARS = 1024 * 1024;

/** The custom background's display settings, as the Web App stores them. */
export interface BackgroundSettingsDto {
  /** 0–100: how much of the page colour shows through the image. */
  transparency: number;
  mode: string;
  position: string;
}

/** A group balance pinned beside the user name: which Project's key reads which group's balance. */
export interface PinnedBalance {
  projectId: string;
  provider: string;
}

/** GET /api/me/background-image. */
export interface BackgroundImageResponse {
  /** A PNG / JPEG / WebP data URL, or null when the account holds no image. */
  image: string | null;
  imageId: string | null;
}

/** PUT /api/me/background-image: the image to keep, or null to remove it. */
export interface BackgroundImageRequest {
  image: string | null;
}

/** PUT /api/me/background-image's answer: the id the image is now known by (null once removed). */
export interface BackgroundImagePutResponse {
  imageId: string | null;
}
