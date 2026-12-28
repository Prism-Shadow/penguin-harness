/**
 * The app's surfaces: what the gallery frames, one page each (`/s/<id>`), grouped the way the
 * index and the left nav list them. A surface is a route of the real Web App plus how the
 * frame opens it — signed in or out, and the Settings page to open once it is up. The titles and
 * descriptions are chrome copy (`S.surfaces`), keyed by these ids.
 *
 * Pure data with no value imports, so Node can import this file as it is (the screenshot
 * script does): the ids the routes name are spelled here, and a test holds them to the demo
 * store's (src/app/mock/ids.ts).
 */

/**
 * The moment and the timezone the Gallery's still pictures are taken at, and compared at
 * (kit-site's capture-gallery.mjs, e2e/kit-snapshots.spec.mjs): the demo's dates, its charts by
 * day and its calendar then draw the same on any day and any machine.
 */
export const CAPTURE_CLOCK = { time: "2026-12-22T14:30:00Z", timezoneId: "UTC" } as const;

export const SURFACE_GROUP_IDS = [
  "conversation",
  "workbench",
  "resources",
  "measure",
  "system",
  "company",
] as const;
export type SurfaceGroupId = (typeof SURFACE_GROUP_IDS)[number];

export const SURFACE_IDS = [
  "chat",
  "chat-running",
  "chat-thinking",
  "chat-streaming",
  "chat-approval",
  "chat-harness",
  "chat-org",
  "chat-rsi",
  "chat-new",
  "agents",
  "agent-settings",
  "schedules",
  "apps",
  "plugins",
  "models",
  "machines",
  "usage",
  "tasks",
  "benchmark",
  "benchmark-detail",
  "settings",
  "settings-appearance",
  "settings-storage",
  "desktop-window",
  "login",
  "company-overview",
  "company-channel",
  "company-chart",
  "company-calendar",
  "company-tickets",
  "company-finance",
  "company-handbook",
] as const;
export type SurfaceId = (typeof SURFACE_IDS)[number];

/** What the frame asks the app to open once it is up: Settings, on the page named after the dot. */
export type SurfaceOpen = "settings" | `settings.${string}`;

export interface Surface {
  id: SurfaceId;
  group: SurfaceGroupId;
  /** The app route the frame opens on (path, query and all). */
  route: string;
  /** Start signed out: the frame lands on the login page and signs in from there. */
  signedOut?: true;
  open?: SurfaceOpen;
  /** Frame the app as the desktop shell's main window on this platform (the title band). */
  window?: "darwin" | "win32" | "linux";
  /** Turn company mode on, in the company work mode, with the demo organization. */
  company?: true;
}

export const SURFACES: readonly Surface[] = [
  { id: "chat", group: "conversation", route: "/chat/s-hooks-index" },
  { id: "chat-running", group: "conversation", route: "/chat/s-link-check" },
  { id: "chat-thinking", group: "conversation", route: "/chat/s-release-plan" },
  { id: "chat-streaming", group: "conversation", route: "/chat/s-citation-guard" },
  { id: "chat-approval", group: "conversation", route: "/chat/s-publish" },
  { id: "chat-harness", group: "conversation", route: "/chat/s-harness-rows" },
  { id: "chat-org", group: "conversation", route: "/chat/s-org-digest" },
  { id: "chat-rsi", group: "conversation", route: "/chat/s-optimize-docs" },
  // The draft's own route: a bare `/chat` opens the newest conversation instead.
  { id: "chat-new", group: "conversation", route: "/chat/new" },
  { id: "agents", group: "workbench", route: "/agents" },
  { id: "agent-settings", group: "workbench", route: "/agents/docs-expert" },
  { id: "schedules", group: "workbench", route: "/agents/docs-expert?tab=schedules" },
  { id: "apps", group: "workbench", route: "/apps" },
  { id: "plugins", group: "resources", route: "/plugins" },
  { id: "models", group: "resources", route: "/models" },
  { id: "machines", group: "resources", route: "/machines" },
  { id: "usage", group: "measure", route: "/usage" },
  { id: "tasks", group: "measure", route: "/tasks" },
  // The default Agent's Self-Evolution Workbench in the App Center's window, at its list and at
  // one Benchmark's page (the window's `at`).
  { id: "benchmark", group: "measure", route: "/apps?app=default_agent%2Fbenchmark" },
  {
    id: "benchmark-detail",
    group: "measure",
    route: "/apps?app=default_agent%2Fbenchmark&at=%2Fdocs-qa-v1",
  },
  { id: "settings", group: "system", route: "/chat/s-hooks-index", open: "settings" },
  {
    id: "settings-appearance",
    group: "system",
    route: "/chat/s-hooks-index",
    open: "settings.appearance",
  },
  {
    id: "settings-storage",
    group: "system",
    route: "/chat/s-hooks-index",
    open: "settings.storage",
  },
  // A page whose scroller fills the main column, so its scrollbar runs to the window's corner.
  { id: "desktop-window", group: "system", route: "/plugins", window: "win32" },
  { id: "login", group: "system", route: "/login", signedOut: true },
  // Company mode, on the demo organization (mock/company-demo.ts).
  {
    id: "company-overview",
    group: "company",
    route: "/org/demo/docs-team/overview",
    company: true,
  },
  {
    id: "company-channel",
    group: "company",
    route: "/org/demo/docs-team/channels/default_channel",
    company: true,
  },
  { id: "company-chart", group: "company", route: "/org/demo/docs-team/chart", company: true },
  {
    id: "company-calendar",
    group: "company",
    route: "/org/demo/docs-team/calendar",
    company: true,
  },
  { id: "company-tickets", group: "company", route: "/org/demo/docs-team/tickets", company: true },
  { id: "company-finance", group: "company", route: "/org/demo/docs-team/finance", company: true },
  {
    id: "company-handbook",
    group: "company",
    route: "/org/demo/docs-team/handbook",
    company: true,
  },
];

const BY_ID = new Map<string, Surface>(SURFACES.map((surface) => [surface.id, surface]));

export const isSurfaceId = (id: string): id is SurfaceId => BY_ID.has(id);

export function surfaceById(id: string): Surface | undefined {
  return BY_ID.get(id);
}

/** The groups in index order, each listing its surfaces in `SURFACES` order. */
export const SURFACE_GROUPS: readonly { id: SurfaceGroupId; surfaces: readonly Surface[] }[] =
  SURFACE_GROUP_IDS.map((id) => ({
    id,
    surfaces: SURFACES.filter((surface) => surface.group === id),
  }));

/** The surface the home page frames: the finished conversation, the app's everyday view. */
export const HOME_SURFACE: SurfaceId = "chat";
