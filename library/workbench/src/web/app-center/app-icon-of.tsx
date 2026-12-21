/**
 * Which icon an App Center entry wears, on every surface that draws one through `TileIcon` (the
 * App Center's cards and folders, the sidebar's app rows, the new-folder dialog's list): upstream
 * main's crafted full-colour drawings, by app id, through the kit's `AppIcon`.
 *
 * An entry is named by its app id (`appIdOf`), as main names it: a session tool by its dock
 * panel's kind (the Terminal card, `session-tools-terminal`, is `terminal`), a system app by its
 * page key, an installed workbench by `<plugin>/<workbench id>`, the plugin being the short name
 * that installed it. The kit holds the drawings and knows which ids have one.
 *
 * What an entry the drawings do not cover wears, first that applies (main's order, with the
 * manifest's Lucide icon that this branch added):
 * - a third party's full-colour icon (`colorIcon`), filling the tile;
 * - its manifest's Lucide icon (`lucide`), in white on a saturated tile: the hue it names, else
 *   one its id picks by a stable hash (main's `markTileOf`), so neighbours usually differ;
 * - its monochrome SVG icon (`icon` with `tint`), the same way;
 * - for a system page a server module contributes, its registry glyph, the same way;
 * - else the default app icon. Never a letter.
 */
import { Suspense, type ComponentProps, type ComponentType } from "react";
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
  AppWindowIcon,
} from "lucide-react";
import type { AppIconHue as ManifestHue } from "@prismshadow/penguin-library-workbench";
import { LucideByName } from "@prismshadow/penguin-web/internal";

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

/** The tiles a mark may wear, in the order the hash picks from (main's `MARK_TILES`). */
const MARK_HUES: readonly AppIconHue[] = [
  "blue",
  "sky",
  "green",
  "teal",
  "orange",
  "red",
  "purple",
  "graphite",
];

/** The tile for the entry keyed `key`: FNV-1a over its UTF-16 units, so it never moves. */
export function markHueOf(key: string): AppIconHue {
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return MARK_HUES[(hash >>> 0) % MARK_HUES.length]!;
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

/**
 * A manifest's Lucide id as a glyph, loaded on demand (the drawing is fetched per icon); one
 * glyph component per id, so a re-render never remounts it. An id Lucide does not have draws an
 * app's window, the default app icon's glyph.
 */
export function lucideMark(name: string): Glyph {
  let mark = lucideMarks.get(name);
  if (mark === undefined) {
    mark = (props) => (
      <Suspense fallback={null}>
        <LucideByName name={name} fallback={AppWindowIcon} {...props} />
      </Suspense>
    );
    lucideMarks.set(name, mark);
  }
  return mark;
}

const imageMarks = new Map<string, Glyph>();

/**
 * A monochrome SVG icon (an image the server serves, never markup put into the page) as a glyph
 * in the text colour: the picture is the mask of a box filled with `currentColor`.
 */
export function imageMark(url: string): Glyph {
  let mark = imageMarks.get(url);
  if (mark === undefined) {
    mark = ({ className, style }) => (
      <span
        className={`bg-current ${className ?? ""}`}
        style={{ ...style, mask: `url("${url}") center / contain no-repeat` }}
      />
    );
    imageMarks.set(url, mark);
  }
  return mark;
}
