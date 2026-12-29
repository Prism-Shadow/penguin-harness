/**
 * Which icon an App Center entry wears. Ours have a drawing of their own, by app id (the kit's
 * `AppIcon`). For any other, the first there is of: its colour icon; its manifest's Lucide icon, its
 * monochrome SVG or a system page's registry glyph, in white on a tile of its hue; the default icon.
 */
import {
  Suspense,
  useEffect,
  useSyncExternalStore,
  type ComponentProps,
  type ComponentType,
} from "react";
import type { AppIconHue } from "@prismshadow/penguin-kit";
import {
  AlarmClockIcon,
  BookOpenIcon,
  BotIcon,
  BrainIcon,
  BuildingIcon,
  CalendarIcon,
  ChartColumnIcon,
  CoinsIcon,
  CpuIcon,
  EyeIcon,
  FolderIcon,
  GlobeIcon,
  LayoutDashboardIcon,
  LayoutGridIcon,
  MessageCircleIcon,
  NetworkIcon,
  PuzzleIcon,
  SendIcon,
  ServerIcon,
  SettingsIcon,
  SquareKanbanIcon,
  SquareTerminalIcon,
  UsersIcon,
  ActivityIcon,
} from "lucide-react";
import type { AppIconHue as ManifestHue } from "@prismshadow/penguin-library-workbench";
import { LucideByName, markHueOf } from "@prismshadow/penguin-web/internal";

export { markHueOf };

type Glyph = ComponentType<ComponentProps<"svg">>;

/** The App Center key of a session tool's tile before its kind. */
const SESSION_TOOL_PREFIX = "session-tools-";

/** An entry's app id: a system app's page key, a session tool's kind, `<plugin>/<id>`, else its id. */
export function appIdOf(app: {
  workbenchId: string;
  plugin?: string | undefined;
  system?: unknown;
}): string {
  if (app.system !== undefined)
    return app.workbenchId.startsWith(SESSION_TOOL_PREFIX)
      ? app.workbenchId.slice(SESSION_TOOL_PREFIX.length)
      : app.workbenchId;
  return app.plugin === undefined ? app.workbenchId : `${app.plugin}/${app.workbenchId}`;
}

/** A manifest's tint, on the tile of the same family (yellow and pink tiles cannot carry white). */
const MANIFEST_HUES: Readonly<Record<ManifestHue, AppIconHue>> = {
  red: "red",
  amber: "orange",
  green: "green",
  teal: "teal",
  blue: "blue",
  violet: "purple",
  pink: "red",
};

export function manifestHueOf(hue: ManifestHue): AppIconHue {
  return MANIFEST_HUES[hue];
}

/** A system page's registry glyph name → the Lucide drawing of the same meaning. */
const BY_NAME: Readonly<Record<string, Glyph>> = {
  robot: BotIcon,
  robotPair: UsersIcon,
  brain: BrainIcon,
  tiles: LayoutGridIcon,
  chip: CpuIcon,
  server: ServerIcon,
  puzzle: PuzzleIcon,
  barChart: ChartColumnIcon,
  eye: EyeIcon,
  terminalWindow: SquareTerminalIcon,
  folder: FolderIcon,
  folderOpen: FolderIcon,
  alarmClock: AlarmClockIcon,
  paperPlane: SendIcon,
  building: BuildingIcon,
  dashboard: LayoutDashboardIcon,
  calendar: CalendarIcon,
  network: NetworkIcon,
  kanban: SquareKanbanIcon,
  dollarCircle: CoinsIcon,
  bookOpen: BookOpenIcon,
  chat: MessageCircleIcon,
  gear: SettingsIcon,
  globe: GlobeIcon,
  pulse: ActivityIcon,
};

/** The line glyph of a system page a server module contributes, by its registry name; null for none. */
export function systemGlyphOf(name: string | undefined): Glyph | null {
  return name !== undefined && Object.hasOwn(BY_NAME, name) ? BY_NAME[name]! : null;
}

const lucideMarks = new Map<string, Glyph>();

/** The ids found not to be Lucide's, and who draws by them. */
const unknownIds = new Set<string>();
const watchers = new Set<() => void>();
function watch(told: () => void): () => void {
  watchers.add(told);
  return () => watchers.delete(told);
}

/**
 * A manifest's Lucide id as a glyph, loaded on demand (the drawing is fetched per icon); one
 * glyph component per id, so a re-render never remounts it. Undefined without an id, and for one
 * Lucide does not have, known once its table is there, so the caller draws what it draws without.
 */
export function useLucideMark(name: string | undefined): Glyph | undefined {
  const unknown = useSyncExternalStore(watch, () => name !== undefined && unknownIds.has(name));
  return name === undefined || unknown ? undefined : lucideMark(name);
}

function lucideMark(name: string): Glyph {
  let mark = lucideMarks.get(name);
  if (mark === undefined) {
    const Unknown = () => {
      useEffect(() => {
        unknownIds.add(name);
        for (const told of watchers) told();
      }, []);
      return null;
    };
    mark = (props) => (
      <Suspense fallback={null}>
        <LucideByName name={name} fallback={Unknown} {...props} />
      </Suspense>
    );
    lucideMarks.set(name, mark);
  }
  return mark;
}
