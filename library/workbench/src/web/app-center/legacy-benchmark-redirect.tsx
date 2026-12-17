/**
 * The Evaluation Center's old addresses: `/benchmark` and every address under it, kept in links
 * and bookmarks from before it became the `rsi-workbench` plugin's workbench. Each leads into that
 * workbench's App Center window, replacing the history entry, with the rest of the path and the
 * query as the window's `at` (lib/app-window-address.ts): `/benchmark` opens it at its start,
 * `/benchmark/b1?agentId=x` at `/b1?agentId=x`.
 *
 * The window is the default Agent's `benchmark` workbench when the App Center lists it as the
 * plugin's, else the first other Agent's; when no tile is the plugin's, the same is looked for
 * among the workbenches taken out of the App Center, and the one found runs with its own shortcut,
 * as an Agent's settings open a hidden workbench. With none at all, the App Center opens with an
 * offer to install the plugin on the default Agent, which then opens the window there; the offer
 * rides in the history entry's state, so the address stays the App Center's own. A list that
 * cannot be read leads to the default Agent's window, which the App Center opens once it lists it.
 *
 * Compatibility for addresses made before the move: it stays until 1.0, and whoever prepares 1.0
 * removes this module, its page in module.ts and the offer in app-center-page.tsx.
 */
import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import type { AppCenterShortcut } from "@prismshadow/penguin-library-workbench";
import {
  Alert,
  AlertAction,
  AlertDescription,
  Button,
  Spinner,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { TriangleAlertIcon, XIcon } from "lucide-react";
import {
  api,
  APP_CENTER_PATH,
  locatedAppKey,
  windowAddress,
  launchApp,
  S,
  toastApiError,
  useProject,
  DEFAULT_AGENT_ID,
} from "@prismshadow/penguin-web/internal";
import { installOnAgent } from "@prismshadow/penguin-library-plugin/web";

/** The plugin that ships the workbench, and the workbench's folder on each Agent that has it. */
const PLUGIN = "rsi-workbench";
const WORKBENCH = "benchmark";
/** The default Agent's window, by its App Center key. */
const DEFAULT_APP = locatedAppKey(DEFAULT_AGENT_ID, WORKBENCH);

/** The history state the offer rides in: where in the workbench to open the window once it is installed. */
interface OfferState {
  legacyBenchmarkAt: string;
}

/** The place inside the workbench an old address names: its path past `/benchmark`, then its query. */
function legacyBenchmarkAt(pathname: string, search: string): string {
  const rest = pathname
    .split("/")
    .filter((segment) => segment !== "")
    .slice(1);
  return `/${rest.join("/")}${search}`;
}

/** The workbench an old address opens among `shortcuts`: the default Agent's, else the first other Agent's. */
function legacyBenchmarkApp(shortcuts: readonly AppCenterShortcut[]): AppCenterShortcut | null {
  const installed = shortcuts.filter(
    (shortcut) => shortcut.workbenchId === WORKBENCH && shortcut.plugin === PLUGIN,
  );
  return (
    installed.find((shortcut) => shortcut.agentId === DEFAULT_AGENT_ID) ?? installed[0] ?? null
  );
}

/**
 * The page at `/benchmark/*`: it shows that it is working and leaves once the App Center's list
 * answers, so a slow list is never a blank pane.
 */
export function LegacyBenchmarkRedirect() {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const projectId = useProject().currentProject?.projectId ?? null;
  useEffect(() => {
    if (projectId === null) return;
    const at = legacyBenchmarkAt(pathname, search);
    let current = true;
    const open = (app: AppCenterShortcut) =>
      void navigate(windowAddress(locatedAppKey(app.agentId, app.workbenchId), at), {
        replace: true,
      });
    void (async () => {
      try {
        const shown = legacyBenchmarkApp((await api.getAppCenter(projectId)).shortcuts);
        if (!current) return;
        if (shown !== null) return open(shown);
        const hidden = legacyBenchmarkApp(
          (await api.getAppCenter(projectId, null, true)).shortcuts,
        );
        if (!current) return;
        if (hidden !== null) {
          // No tile opens it: it runs with its own shortcut, which the window is drawn from.
          launchApp({
            key: locatedAppKey(hidden.agentId, hidden.workbenchId),
            projectId,
            shortcut: hidden,
          });
          return open(hidden);
        }
        void navigate(APP_CENTER_PATH, {
          replace: true,
          state: { legacyBenchmarkAt: at } satisfies OfferState,
        });
      } catch {
        if (current) void navigate(windowAddress(DEFAULT_APP, at), { replace: true });
      }
    })();
    return () => {
      current = false;
    };
  }, [projectId, pathname, search, navigate]);
  return (
    <div
      role="status"
      aria-label={S.appCenter.loading}
      className="flex h-full items-center justify-center text-muted-foreground"
    >
      <Spinner className="size-5" />
    </div>
  );
}

/** Where the offer in the history entry's state opens the window; null when the entry has none. */
function offeredAt(state: unknown): string | null {
  const at = (state as Partial<OfferState> | null)?.legacyBenchmarkAt;
  return typeof at === "string" ? at : null;
}

/**
 * The App Center's offer, on arrival from an old address no Agent's workbench answers: it installs
 * the plugin on the default Agent through the Agent plugin install every page uses, has the App
 * Center read its list again, and opens the window at the place the address named. A refused
 * install says why in a toast and leaves the offer. Its cross replaces the entry with one
 * without it.
 */
export function LegacyBenchmarkOffer({
  projectId,
  onInstalled,
}: {
  projectId: string;
  /** Reads the App Center's list again, so the window has its app to open. */
  onInstalled: () => void;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const [installing, setInstalling] = useState(false);
  const at = offeredAt(location.state);
  if (at === null) return null;
  const install = async () => {
    setInstalling(true);
    try {
      await installOnAgent({ projectId, agentId: DEFAULT_AGENT_ID, machineId: null }, [PLUGIN]);
    } catch (e) {
      toastApiError(e);
      setInstalling(false);
      return;
    }
    onInstalled();
    void navigate(windowAddress(DEFAULT_APP, at), { replace: true });
  };
  return (
    <Alert variant="warning" className="mb-4">
      <TriangleAlertIcon />
      <AlertDescription>{S.appCenter.legacyBenchmark.notice}</AlertDescription>
      <AlertAction>
        <Button size="sm" disabled={installing} onClick={() => void install()}>
          {installing && <Spinner />}
          {S.appCenter.legacyBenchmark.install}
        </Button>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={S.common.dismiss}
                onClick={() =>
                  void navigate(
                    { pathname: location.pathname, search: location.search },
                    { replace: true },
                  )
                }
              />
            }
          >
            <XIcon />
          </TooltipTrigger>
          <TooltipContent>{S.common.dismiss}</TooltipContent>
        </Tooltip>
      </AlertAction>
    </Alert>
  );
}
