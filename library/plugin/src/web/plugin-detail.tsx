/**
 * A plugin's detail, opened from its card: a sheet from the right edge (the whole screen on a
 * phone) beside the market, so the list stays where it was.
 *
 * - **Header**: the icon tile, "Selected" when the curation selects it, the name (the package's
 *   display name, else the plugin's name) with the package beneath a display name, the one line,
 *   the tags the card shows (category, "built in", where it runs, its hook points), the caller's
 *   main actions (`actions`) and a facts line: version, the caller's status mark, used by.
 * - **Overview** tab: the cover, the module note, **About** (the full description, then the
 *   package's README.md where it ships one, with its outline and find in the section's title row;
 *   read from the package on this server, never from npm, so a package this server does not have
 *   says so instead), whatever the caller adds (`afterAbout`), the screenshots (each opens in the
 *   lightbox), **What it installs**, **Quick start**, the **MCP servers** (plugin-mcp.tsx) and the
 *   package's **Details** (version, compatibility, category, author, licence, package name with a
 *   copy button, linked directory, homepage and repository — only what the package carries).
 * - **Files** tab, for a plugin of Skills, hooks or workbenches: the kit's file browser over
 *   everything an install writes (GET /api/plugins/:plugin/files, one request) — the tree beside a
 *   preview, resizable on a wide screen, stacked on a phone.
 * - **Footer**: the caller's secondary actions (export, delete).
 *
 * The README and the files are read from the server the caller names (`machineId`): an Agent on
 * a machine reads its plugin from that machine's library. The status mark is the caller's (the
 * Plugins page's status, or an Agent's own): the detail only places it.
 */
import {
  createContext,
  Fragment,
  useContext,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
  Button,
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockLine,
  CopyButton,
  DescriptionList,
  DescriptionListDetails,
  DescriptionListItem,
  DescriptionListTerm,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  FileIcon,
  FindBar,
  Fold,
  FoldContent,
  FoldTrigger,
  FindBarControls,
  FindBarInput,
  Image,
  ImageLightbox,
  ImageLightboxContent,
  ImageLightboxTrigger,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemFooter,
  ItemGroup,
  ItemMedia,
  ItemTitle,
  Markdown,
  MetaLine,
  MetaLineItem,
  Popover,
  PopoverContent,
  PopoverTrigger,
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
  Section,
  SectionAction,
  SectionContent,
  SectionHeader,
  SectionTitle,
  Sheet,
  SheetContent,
  SheetFooter,
  SheetBody,
  SheetTitle,
  Skeleton,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  Tree,
  TreeGroup,
  TreeItem,
  TreeItemLabel,
  cn,
  useFind,
  useHighlightedCode,
  useIsMobile,
} from "@prismshadow/penguin-kit";
import {
  AppWindowIcon,
  BookOpenIcon,
  FileXIcon,
  FishingHookIcon,
  FolderOpenIcon,
  GitBranchIcon,
  GlobeIcon,
  PlugIcon,
  SearchIcon,
  SendIcon,
  TableOfContentsIcon,
  TriangleAlertIcon,
  type LucideIcon,
} from "lucide-react";
import type { Failure } from "@prismshadow/penguin-web/internal";
import type {
  PluginArt,
  PluginItem,
  QuickStartItem,
} from "@prismshadow/penguin-library-plugin/types";
import {
  S,
  useReaderFind,
  localizedText,
  useLocale,
  getLibraryPluginReadme,
  getPluginFiles,
  getPluginReadme,
  ApiError,
  failureOf,
  failureWords,
} from "@prismshadow/penguin-web/internal";
import { TileIcon, type TileIconSource } from "@prismshadow/penguin-web/internal-hub";
import { linkSegments } from "./lib/link-segments";
import { PluginCover, PluginTile, coverSource } from "./plugin-cover";
import { PluginMcpSection } from "./plugin-mcp";
import { formatCompatibility } from "@prismshadow/penguin-core/plugin-index";
import { rowCompatible, type ModulePart, type PluginRow } from "./plugin-groups";
import {
  pluginTags,
  rowDetails,
  rowDescription,
  rowHasDescription,
  rowLinked,
  rowNote,
  rowNoteDetail,
  rowShortDescription,
  rowTitle,
  rowVersion,
} from "./plugin-marks";
import { rowPackage } from "./plugin-market";
import { type DialogPresenceProps } from "@prismshadow/penguin-library-workspace/web/dialog-presence";

/** One collapsible group of installable files. */
interface FileGroup {
  id: string;
  label: string;
  /** Paths (the response's keys), SKILL.md first, the rest in name order. */
  paths: string[];
}

/**
 * The tree's groups, from the response's keys: `skills/<name>/…` files under their skill (in
 * the plugin's skill order), then hooks and workbenches. SKILL.md leads a Skill group;
 * a workbench's package.json leads its source files.
 */
export function groupPluginFiles(
  paths: readonly string[],
  skillOrder: readonly string[],
  hooksLabel: string,
): FileGroup[] {
  const bySkill = new Map<string, string[]>();
  const byWorkbench = new Map<string, string[]>();
  const hooks: string[] = [];
  for (const path of [...paths].sort()) {
    const skill = /^skills\/([^/]+)\//.exec(path)?.[1];
    if (skill !== undefined) {
      const list = bySkill.get(skill) ?? [];
      list.push(path);
      bySkill.set(skill, list);
    } else if (path.startsWith("hooks/")) {
      hooks.push(path);
    } else {
      const workbench = /^workbenches\/([^/]+)\//.exec(path)?.[1];
      if (workbench !== undefined) {
        const list = byWorkbench.get(workbench) ?? [];
        list.push(path);
        byWorkbench.set(workbench, list);
      }
    }
  }
  const leadWithSkillMd = (skill: string, list: string[]): string[] => {
    const lead = `skills/${skill}/SKILL.md`;
    return list.includes(lead) ? [lead, ...list.filter((p) => p !== lead)] : list;
  };
  const skills = [...skillOrder, ...[...bySkill.keys()].filter((s) => !skillOrder.includes(s))];
  const groups: FileGroup[] = [];
  for (const skill of skills) {
    const list = bySkill.get(skill);
    if (list)
      groups.push({ id: `skills/${skill}`, label: skill, paths: leadWithSkillMd(skill, list) });
  }
  if (hooks.length > 0) groups.push({ id: "hooks", label: hooksLabel, paths: hooks });
  for (const [name, paths] of byWorkbench) {
    const id = `workbenches/${name}`;
    const manifest = `${id}/package.json`;
    groups.push({
      id,
      label: id,
      paths: paths.includes(manifest) ? [manifest, ...paths.filter((p) => p !== manifest)] : paths,
    });
  }
  return groups;
}

/** A directory or file of the tree: what nests under a directory. */
export interface TreeNode {
  path: string;
  name: string;
  kind: "dir" | "file";
  children: TreeNode[];
}

/**
 * The tree of `groups`: each group is a directory holding its own files, and a file's remaining
 * path segments nest under it — a skill's `reference/` is a directory of its own rather than a
 * slash inside a name. Order is the group's (SKILL.md leads, the rest by path), with a directory
 * appearing where its first file does.
 */
export function pluginTree(groups: readonly FileGroup[]): TreeNode[] {
  const roots: TreeNode[] = [];
  for (const group of groups) {
    const root: TreeNode = { path: group.id, name: group.label, kind: "dir", children: [] };
    roots.push(root);
    for (const path of group.paths) {
      const segments = path.slice(group.id.length + 1).split("/");
      let node = root;
      for (const [index, segment] of segments.entries()) {
        const childPath = `${node.path}/${segment}`;
        const leaf = index === segments.length - 1;
        let child = node.children.find((c) => c.path === childPath);
        if (child === undefined) {
          child = { path: childPath, name: segment, kind: leaf ? "file" : "dir", children: [] };
          node.children.push(child);
        }
        node = child;
      }
    }
  }
  return roots;
}

/** One row of the tree as it reads top to bottom. */
export interface FileTreeRow {
  path: string;
  name: string;
  kind: "dir" | "file";
  depth: number;
  posInSet: number;
  setSize: number;
  expanded: boolean;
  /** Nothing here is fetched per directory: the whole listing arrived in one response. */
  loaded: boolean;
  empty: boolean;
}

/**
 * The tree's rows for `groups`, in reading order: a collapsed directory contributes its row and
 * no children.
 */
export function pluginTreeRows(
  groups: readonly FileGroup[],
  collapsed: ReadonlySet<string>,
): FileTreeRow[] {
  const rows: FileTreeRow[] = [];
  const walk = (nodes: readonly TreeNode[], depth: number): void => {
    for (const [index, node] of nodes.entries()) {
      const expanded = node.kind === "dir" && !collapsed.has(node.path);
      rows.push({
        path: node.path,
        name: node.name,
        kind: node.kind,
        depth,
        posInSet: index + 1,
        setSize: nodes.length,
        expanded,
        loaded: true,
        empty: node.kind === "dir" && node.children.length === 0,
      });
      if (expanded) walk(node.children, depth + 1);
    }
  };
  walk(pluginTree(groups), 0);
  return rows;
}

/** What the About section shows under the description. */
export type ReadmeState =
  | { kind: "loading" }
  | { kind: "text"; text: string }
  /** The package is not on this server, so there is no README here to read. */
  | { kind: "after-install" }
  | { kind: "none" };

/**
 * Whether a server module's package is on this server, where its README can be read: shipped
 * with the build, or listed here and loaded — or tried and failed, which still means installed.
 */
export function moduleOnThisServer(part: ModulePart): boolean {
  return (
    part.shipped ||
    part.state === "active" ||
    part.state === "pending" ||
    part.state === "failed" ||
    part.state === "disabled"
  );
}

/** Whether a row installs files into an Agent: Skills, or a hook package. */
export function rowHasFiles(row: PluginRow): boolean {
  return (
    (row.library?.skills.length ?? 0) > 0 ||
    (row.library?.hooks.length ?? 0) > 0 ||
    (row.library?.workbenches?.length ?? 0) > 0
  );
}

/** What the header says beside the icon, besides what the sheet's title already names. */
export interface PluginDetailHead {
  /**
   * The status mark, drawn by the caller (PluginStatusMark on the market, the Agent's own on its
   * settings page); null when the badge beside the name already says it.
   */
  status: ReactNode;
  /** A state worth saying beside the name (incompatible, installed on N Agents), as a Badge; absent, none. */
  badge?: ReactNode;
  categoryTitle: string;
  /** How many Agents use its Skills and hooks; null for a server module alone. */
  usedBy: number | null;
}

/** The detail's quick start: the demo, and its button's press. */
export interface PluginDetailQuickStart {
  item: QuickStartItem;
  onStart: () => void;
  /** There is no current Agent to open the draft on. */
  disabled: boolean;
}

/** What the detail shows besides the row: the market's art and what the caller lets it do. */
export interface PluginDetailExtras {
  /** The curation's art for the plugin's package: its cover and screenshots. */
  art?: PluginArt | null;
  /** The curation selects the plugin. */
  selected?: boolean;
  /** The plugin's main actions, primary first: the hero's buttons. */
  actions?: ReactNode;
  /** The quick start section's demo; absent, no section. */
  quickStart?: PluginDetailQuickStart | null;
  /** The workbenches that open here (installed on an Agent of this server), by name. */
  openWorkbench?: ReadonlyMap<string, () => void>;
}

/** A screenshot as the row draws it and the lightbox opens it. */
interface Shot {
  src: string;
  thumb: string;
  alt: string;
  caption: string | undefined;
}

/** A section of the overview: its title row (with the section's own controls at its end), then its body. */
function DetailSection({
  title,
  actions,
  children,
}: {
  title: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Section>
      <SectionHeader>
        <SectionTitle render={<h3 />}>{title}</SectionTitle>
        {actions !== undefined && <SectionAction>{actions}</SectionAction>}
      </SectionHeader>
      <SectionContent>{children}</SectionContent>
    </Section>
  );
}

/**
 * The detail's content: the header (its name drawn by `heading`, the sheet's title in the sheet)
 * and the body — Overview, and Files (`files`, the browser) as a second tab for a plugin that
 * installs any. Rendered without the sheet too, so it reads the same wherever it is drawn.
 */
/** True once the detail's Files tab has been opened: lets PluginFiles prefetch without mounting ResizablePanelGroup while hidden. */
const FilesTabVisitedContext = createContext(false);

export function PluginDetailSections({
  row,
  head,
  readme,
  files,
  locale,
  afterAbout,
  art,
  selected = false,
  actions,
  quickStart,
  openWorkbench,
  heading = (title) => <h2 className="text-base font-semibold">{title}</h2>,
}: {
  row: PluginRow;
  head: PluginDetailHead;
  readme: ReadmeState;
  files: ReactNode;
  locale: "zh" | "en";
  /** A section of the caller's own, between About and what the package ships. */
  afterAbout?: ReactNode;
  /** Draws the name: the sheet passes its title, so the sheet is named after the plugin. */
  heading?: (title: string) => ReactNode;
} & PluginDetailExtras) {
  const version = rowVersion(row);
  const title = rowTitle(row, locale);
  const packageName = rowPackage(row);
  const tagline = rowShortDescription(row, locale);
  const tags = [
    ...pluginTags(row, { categoryTitle: head.categoryTitle }),
    // The hook points the package answers at: bare point names (`stop`, `user_prompt`) — identifiers, not copy.
    ...(row.library?.hooks ?? []).map((event) => (
      <Badge key={`hook:${event}`} variant="outline">
        {event}
      </Badge>
    )),
  ];
  const [filesVisited, setFilesVisited] = useState(false);
  const overview = (
    <PluginOverview
      row={row}
      head={head}
      readme={readme}
      locale={locale}
      afterAbout={afterAbout}
      art={art}
      quickStart={quickStart}
      openWorkbench={openWorkbench}
    />
  );
  return (
    <>
      <header className="flex flex-col gap-3 border-b p-4 pe-12">
        {/* A name alone on its line centres on the tile; with an eyebrow or a package line the
            text column starts at the tile's top. */}
        <div
          className={cn(
            "flex min-w-0 gap-3",
            selected || (packageName !== undefined && title !== row.name)
              ? "items-start"
              : "items-center",
          )}
        >
          <PluginTile row={row} art={art} size={40} />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            {selected && (
              <span className="text-xs text-muted-foreground">{S.plugins.selected}</span>
            )}
            {head.badge !== undefined ? (
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                {heading(title)}
                {head.badge}
              </div>
            ) : (
              heading(title)
            )}
            {packageName !== undefined && title !== row.name && (
              <span className="font-mono text-xs break-all text-muted-foreground">
                {packageName}
              </span>
            )}
          </div>
        </div>
        {tagline !== "" && <p className="text-sm">{tagline}</p>}
        {tags.length > 0 && <div className="flex flex-wrap gap-1.5">{tags}</div>}
        <MetaLine>
          {version !== undefined && <MetaLineItem className="font-mono">v{version}</MetaLineItem>}
          {head.status !== null && <MetaLineItem>{head.status}</MetaLineItem>}
          {head.usedBy !== null && (
            <MetaLineItem>{S.plugins.usedByAgents(head.usedBy)}</MetaLineItem>
          )}
        </MetaLine>
        {actions !== undefined && <div className="flex flex-wrap gap-2">{actions}</div>}
      </header>
      {files === null ? (
        <SheetBody className="py-4">{overview}</SheetBody>
      ) : (
        <Tabs
          defaultValue="overview"
          onValueChange={(value) => {
            if (value === "files") setFilesVisited(true);
          }}
          className="flex min-h-0 flex-1 flex-col gap-0"
        >
          <TabsList variant="line" className="w-full justify-start border-b px-4">
            <TabsTrigger value="overview">{S.plugins.detailOverview}</TabsTrigger>
            <TabsTrigger value="files">{S.plugins.detailFiles}</TabsTrigger>
          </TabsList>
          <TabsContent value="overview" className="flex min-h-0 flex-col">
            <SheetBody className="py-4" style={{ contain: "strict" }}>
              {overview}
            </SheetBody>
          </TabsContent>
          {/* Mounted while hidden: the listing is one request, read once, and a file chosen
              there is still open on coming back. PluginFiles skips mounting ResizablePanelGroup
              until the Files tab is visited while still prefetching the listing. */}
          <TabsContent value="files" keepMounted className="min-h-0 data-hidden:hidden">
            <FilesTabVisitedContext.Provider value={filesVisited}>
              {files}
            </FilesTabVisitedContext.Provider>
          </TabsContent>
        </Tabs>
      )}
    </>
  );
}

/** The Overview tab: the cover, the note, About, the caller's own, the shots, the parts, the details. */
function PluginOverview({
  row,
  head,
  readme,
  locale,
  afterAbout,
  art,
  quickStart,
  openWorkbench,
}: {
  row: PluginRow;
  head: PluginDetailHead;
  readme: ReadmeState;
  locale: "zh" | "en";
  afterAbout?: ReactNode;
} & Pick<PluginDetailExtras, "art" | "quickStart" | "openWorkbench">) {
  const title = rowTitle(row, locale);
  // The README's reader: its outline and find buttons sit in About's title row.
  const readmeReader = useReader(readme.kind === "text" ? readme.text : null);
  // The one the cover shows in full stands there, not a second time among the thumbnails.
  const shown = coverSource(art)?.src;
  const shots: Shot[] = (art?.screenshots ?? [])
    .filter((shot) => shot.url !== shown)
    .map((shot) => {
      const caption = localizedText(locale, shot.caption ?? "", shot.captionZh);
      return {
        src: shot.url,
        thumb: shot.thumbUrl ?? shot.url,
        alt: caption || title,
        caption: caption !== "" ? caption : undefined,
      };
    });
  const parts = includedParts(row, locale, openWorkbench);
  const demo = quickStart ?? null;
  const note = rowNote(row);
  const noteDetail = rowNoteDetail(row);
  return (
    <div className="flex flex-col gap-6">
      {/* Only an authored picture is a hero: the generated cover would repeat the header's tile. */}
      {coverSource(art) !== null && (
        <div className="overflow-hidden rounded-xl border">
          <PluginCover row={row} art={art ?? null} rendition="full" eager />
        </div>
      )}

      {/* What this build cannot run of a server module, in words; the loader's text under Details. */}
      {note !== undefined && (
        <Alert variant="warning">
          <TriangleAlertIcon />
          <AlertTitle className="font-normal">{note}</AlertTitle>
          {noteDetail !== undefined && (
            <AlertDescription>
              <Fold>
                <FoldTrigger size="xs">{S.plugins.reasonDetails}</FoldTrigger>
                <FoldContent keepMounted>
                  <p className="pt-1 font-mono text-xs break-all select-text">{noteDetail}</p>
                </FoldContent>
              </Fold>
            </AlertDescription>
          )}
        </Alert>
      )}

      <DetailSection
        title={S.plugins.detailDescription}
        actions={readme.kind === "text" ? <ReaderControls reader={readmeReader} /> : undefined}
      >
        <p
          className={cn(
            "text-sm leading-relaxed",
            !rowHasDescription(row, locale) && "text-muted-foreground",
          )}
        >
          <LinkedText text={rowDescription(row, locale)} />
        </p>
        {readme.kind === "loading" && <Skeleton className="mt-4 h-24 w-full" />}
        {readme.kind === "text" && (
          <ReaderText
            reader={readmeReader}
            text={readme.text}
            className="mt-4 rounded-lg border p-4"
          />
        )}
        {readme.kind === "after-install" && (
          <p className="mt-2 text-xs text-muted-foreground">{S.plugins.readmeAfterInstall}</p>
        )}
      </DetailSection>

      {afterAbout}

      {shots.length > 0 && (
        <DetailSection title={S.plugins.detailScreenshots}>
          <Gallery shots={shots} label={S.plugins.detailScreenshots} />
        </DetailSection>
      )}

      {parts.length > 0 && (
        <DetailSection title={S.plugins.detailIncludes}>
          <ItemGroup>
            {parts.map((part) => (
              <Item key={part.key} variant="outline" size="sm">
                {part.mark !== undefined && (
                  <ItemMedia variant="icon">
                    <part.mark />
                  </ItemMedia>
                )}
                {part.app !== undefined && (
                  // A size larger than the line icons, in the middle of their column.
                  <ItemMedia className="-mx-px">
                    <TileIcon shortcut={part.app} size={20} />
                  </ItemMedia>
                )}
                <ItemContent>
                  <ItemTitle>
                    {part.name}
                    <Badge variant="secondary">{part.kind}</Badge>
                  </ItemTitle>
                  {part.description !== undefined && (
                    <ItemDescription>{part.description}</ItemDescription>
                  )}
                </ItemContent>
                {part.action !== undefined && <ItemActions>{part.action}</ItemActions>}
              </Item>
            ))}
          </ItemGroup>
        </DetailSection>
      )}

      {demo !== null && (
        <DetailSection title={S.plugins.detailQuickStart}>
          <Item variant="muted">
            <ItemContent>
              <ItemDescription className="line-clamp-none whitespace-pre-wrap text-foreground">
                {localizedText(locale, demo.item.prompt, demo.item.promptZh)}
              </ItemDescription>
            </ItemContent>
            <ItemFooter>
              <span className="text-xs text-muted-foreground">
                {demo.item.skills !== undefined && demo.item.skills.length > 0
                  ? S.plugins.quickStartSkills(demo.item.skills.join(S.todo.listSeparator))
                  : null}
              </span>
              <Button size="sm" variant="outline" disabled={demo.disabled} onClick={demo.onStart}>
                <SendIcon data-icon="inline-start" />
                {S.skills.quickInvoke}
              </Button>
            </ItemFooter>
          </Item>
        </DetailSection>
      )}

      {row.library !== undefined && row.library.mcpServers.length > 0 && (
        <PluginMcpSection servers={row.library.mcpServers} />
      )}

      <DetailSection title={S.plugins.detailDetails}>
        <PackageFacts row={row} head={head} />
      </DetailSection>
    </div>
  );
}

/** The screenshots: a grid of thumbnails, each opening large in the lightbox. */
function Gallery({ shots, label }: { shots: readonly Shot[]; label: string }) {
  return (
    <ul aria-label={label} className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {shots.map((shot) => (
        <li key={shot.src} className="flex min-w-0 flex-col gap-1.5">
          <ImageLightbox>
            <ImageLightboxTrigger aria-label={shot.alt} className="rounded-lg">
              <Image
                src={shot.thumb}
                alt={shot.alt}
                loading="lazy"
                className="aspect-video w-full"
              />
            </ImageLightboxTrigger>
            <ImageLightboxContent src={shot.src} alt={shot.alt}>
              {shot.caption}
            </ImageLightboxContent>
          </ImageLightbox>
          {shot.caption !== undefined && (
            <span className="text-xs text-muted-foreground">{shot.caption}</span>
          )}
        </li>
      ))}
    </ul>
  );
}

/** One thing a plugin installs, as its row in What it installs. */
interface Part {
  key: string;
  /** Its kind's icon; an app has its own. */
  mark?: LucideIcon;
  app?: TileIconSource;
  name: string;
  /** What kind of part it is, in a word ("Skill", "Workbench"). */
  kind: string;
  description?: string;
  /** What the reader can do with it here (open a workbench). */
  action?: ReactNode;
}

/**
 * What a row installs, one part each: its Skills (with their own descriptions), the hook points
 * its hook package answers at, its MCP servers (with their transport) and its workbenches — a
 * workbench that opens here with its Open button.
 */
function includedParts(
  row: PluginRow,
  locale: "zh" | "en",
  openWorkbench: ReadonlyMap<string, () => void> | undefined,
): Part[] {
  const plugin = row.library;
  if (plugin === undefined) return [];
  const parts: Part[] = [];
  for (const skill of plugin.skills) {
    const description =
      locale === "zh"
        ? skill.shortDescriptionZh || skill.shortDescription || skill.description
        : skill.shortDescription || skill.description;
    parts.push({
      key: `skill:${skill.name}`,
      mark: BookOpenIcon,
      name: skill.name,
      kind: S.plugins.partKind.skill,
      ...(description !== "" ? { description } : {}),
    });
  }
  for (const event of plugin.hooks) {
    parts.push({
      key: `hook:${event}`,
      mark: FishingHookIcon,
      name: event,
      kind: S.plugins.partKind.hook,
    });
  }
  for (const server of plugin.mcpServers) {
    parts.push({
      key: `mcp:${server.name}`,
      mark: PlugIcon,
      name: server.name,
      kind: S.plugins.partKind.mcp,
      description: server.transport,
    });
  }
  for (const workbench of plugin.workbenches ?? []) {
    const openIt = openWorkbench?.get(workbench.name);
    parts.push({
      key: `workbench:${workbench.name}`,
      app: { workbenchId: workbench.name, plugin: row.name },
      name: workbench.name,
      kind: S.plugins.partKind.workbench,
      ...(openIt !== undefined
        ? {
            action: (
              <Tooltip>
                <TooltipTrigger render={<Button size="sm" variant="outline" onClick={openIt} />}>
                  <AppWindowIcon data-icon="inline-start" />
                  {S.plugins.openApp}
                </TooltipTrigger>
                <TooltipContent className="max-w-72">{S.plugins.openAppHint}</TooltipContent>
              </Tooltip>
            ),
          }
        : {}),
    });
  }
  return parts;
}

/** A link out of the app with its name: a new tab that keeps no handle on this one. */
function FactLink({ href, label, icon: Icon }: { href: string; label: string; icon: LucideIcon }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      data-tooltip={href}
      data-tooltip-extra
      className="inline-flex items-center gap-1.5 text-foreground underline decoration-muted-foreground/50 underline-offset-2 hover:decoration-foreground [&>svg]:size-3.5 [&>svg]:shrink-0 [&>svg]:text-muted-foreground"
    >
      <Icon aria-hidden />
      {label}
    </a>
  );
}

/**
 * The package's details: what it says of itself — only what it carries. The package name copies;
 * the homepage and repository are named links opening in a new tab that keeps no handle on this one.
 */
function PackageFacts({ row, head }: { row: PluginRow; head: PluginDetailHead }) {
  const version = rowVersion(row);
  const { author, license, homepage, repository } = rowDetails(row);
  const packageName = rowPackage(row);
  const linked = rowLinked(row);
  const facts: { label: string; value: ReactNode }[] = [];
  if (version !== undefined) {
    facts.push({
      label: S.plugins.fact.version,
      value: <span className="font-mono">{version}</span>,
    });
  }
  const compatText = formatCompatibility(rowCompatible(row));
  if (compatText !== null) {
    facts.push({
      label: S.plugins.fact.compatibility,
      value: <span className="font-mono">{compatText}</span>,
    });
  }
  facts.push({ label: S.plugins.fact.category, value: head.categoryTitle });
  if (author !== undefined) facts.push({ label: S.plugins.fact.author, value: author });
  if (license !== undefined) facts.push({ label: S.plugins.fact.license, value: license });
  if (packageName !== undefined) {
    facts.push({
      label: S.plugins.fact.package,
      value: (
        <span className="inline-flex min-w-0 items-center gap-1">
          {/* A long name breaks after its scope (a browser sees no break after a slash), and
              inside a word only when nothing else fits. */}
          <span className="min-w-0 font-mono [overflow-wrap:anywhere]">
            {packageName.split("/").map((part, i) => (
              <Fragment key={i}>
                {i > 0 && (
                  <>
                    /<wbr />
                  </>
                )}
                {part}
              </Fragment>
            ))}
          </span>
          <Tooltip>
            <TooltipTrigger
              render={
                <CopyButton
                  value={packageName}
                  aria-label={S.pluginRegistry.copySpecifier}
                  size="icon-xs"
                />
              }
            />
            <TooltipContent>{S.pluginRegistry.copySpecifier}</TooltipContent>
          </Tooltip>
        </span>
      ),
    });
  }
  if (linked !== null) {
    facts.push({
      label: S.plugins.linkedDirectory,
      value: <span className="font-mono break-all">{linked.linkPath}</span>,
    });
  }
  if (homepage !== undefined || repository !== undefined) {
    facts.push({
      label: S.plugins.fact.links,
      value: (
        <span className="inline-flex flex-wrap items-center gap-x-4 gap-y-1">
          {homepage !== undefined && (
            <FactLink href={homepage} label={S.plugins.detailHomepage} icon={GlobeIcon} />
          )}
          {repository !== undefined && (
            <FactLink href={repository} label={S.plugins.detailRepository} icon={GitBranchIcon} />
          )}
        </span>
      ),
    });
  }
  return (
    // The machine sheet's recipe: the kit default list (default variant and size).
    <DescriptionList>
      {facts.map((fact) => (
        <DescriptionListItem key={fact.label}>
          <DescriptionListTerm>{fact.label}</DescriptionListTerm>
          <DescriptionListDetails>{fact.value}</DescriptionListDetails>
        </DescriptionListItem>
      ))}
    </DescriptionList>
  );
}

/** A heading of the text on screen, for the outline. */
interface Heading {
  el: HTMLElement;
  text: string;
  depth: number;
}

/** The reader's state: its text, the find over it, and the outline of its headings. */
interface Reader {
  box: RefObject<HTMLDivElement | null>;
  findOpen: boolean;
  setFindOpen: (open: boolean) => void;
  find: ReturnType<typeof useFind>;
  headings: Heading[];
  findShortcut: string | null;
  isFindKey: (event: KeyboardEvent) => boolean;
}

/**
 * A Markdown document to read, on the kit: an outline of its headings (h1–h4, read from the
 * rendered text; none with fewer than two) and an in-page find over it. The find opens from its
 * button and from the user's `find.open` binding while the focus is inside the text; Escape closes
 * it and goes no further, so the first Escape closes the find and the second the sheet. A reader
 * whose text changes (another file opened) closes its find. The host draws the controls
 * (`ReaderControls`) in its own title row.
 */
function useReader(text: string | null): Reader {
  const box = useRef<HTMLDivElement>(null);
  const [findOpen, setFindOpen] = useState(false);
  const find = useFind(box, { open: findOpen });
  const [headings, setHeadings] = useState<Heading[]>([]);
  const { isFindKey, findShortcut } = useReaderFind();
  useEffect(() => {
    setFindOpen(false);
    const el = box.current;
    if (el === null || text === null) {
      setHeadings([]);
      return;
    }
    setHeadings(
      [...el.querySelectorAll<HTMLElement>("h1, h2, h3, h4")].map((h) => ({
        el: h,
        text: h.textContent?.trim() ?? "",
        depth: Number(h.tagName.slice(1)),
      })),
    );
  }, [text]);
  return { box, findOpen, setFindOpen, find, headings, findShortcut, isFindKey };
}

/**
 * The reader's controls for the host's title row: the outline (a popover of the headings; a row
 * brings its heading to the top) and the find — its button, or the open bar in its place.
 */
function ReaderControls({ reader }: { reader: Reader }) {
  const [outlineOpen, setOutlineOpen] = useState(false);
  const findName =
    reader.findShortcut !== null
      ? `${S.find.inDocument} (${reader.findShortcut})`
      : S.find.inDocument;
  return (
    <div className="flex items-center gap-1">
      {reader.headings.length >= 2 && (
        <Popover open={outlineOpen} onOpenChange={setOutlineOpen}>
          <Tooltip>
            <TooltipTrigger
              render={
                <PopoverTrigger
                  render={<Button variant="ghost" size="icon-sm" aria-label={S.find.outline} />}
                />
              }
            >
              <TableOfContentsIcon />
            </TooltipTrigger>
            <TooltipContent>{S.find.outline}</TooltipContent>
          </Tooltip>
          <PopoverContent align="end" className="max-h-80 w-64 gap-0 overflow-y-auto p-1">
            <nav aria-label={S.find.outline} className="flex flex-col">
              {reader.headings.map((heading, i) => (
                <Button
                  key={i}
                  variant="ghost"
                  size="sm"
                  className="h-auto justify-start py-1 text-start font-normal whitespace-normal"
                  style={{ paddingInlineStart: `${0.5 + (heading.depth - 1) * 0.75}rem` }}
                  onClick={() => {
                    heading.el.scrollIntoView({ block: "start" });
                    setOutlineOpen(false);
                  }}
                >
                  {heading.text}
                </Button>
              ))}
            </nav>
          </PopoverContent>
        </Popover>
      )}
      {reader.findOpen ? (
        <FindBar
          {...reader.find}
          onClose={() => reader.setFindOpen(false)}
          className="w-56 max-w-[50vw]"
        >
          <FindBarInput autoFocus placeholder={S.find.documentPlaceholder} />
          <FindBarControls />
        </FindBar>
      ) : (
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={findName}
                onClick={() => reader.setFindOpen(true)}
              />
            }
          >
            <SearchIcon />
          </TooltipTrigger>
          <TooltipContent>{findName}</TooltipContent>
        </Tooltip>
      )}
    </div>
  );
}

/** The reader's text: Markdown that takes the find key while the focus is in it. */
function ReaderText({
  reader,
  text,
  className,
}: {
  reader: Reader;
  text: string;
  className?: string;
}) {
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (reader.isFindKey(event.nativeEvent)) {
      event.preventDefault();
      reader.setFindOpen(true);
    }
  };
  return (
    <div
      ref={reader.box}
      tabIndex={0}
      onKeyDown={onKeyDown}
      className={cn("min-w-0 outline-none focus-visible:ring-2 focus-visible:ring-ring", className)}
    >
      <Markdown size="sm">{text}</Markdown>
    </div>
  );
}

/**
 * A description as the package wrote it, with each web address in it a link that opens in a new
 * tab — an algorithm toolkit names its paper that way. The rest stays plain text: a description
 * is not Markdown.
 */
function LinkedText({ text }: { text: string }) {
  return (
    <>
      {linkSegments(text).map((segment, i) =>
        segment.kind === "text" ? (
          <Fragment key={i}>{segment.text}</Fragment>
        ) : (
          <a
            key={i}
            href={segment.href}
            target="_blank"
            rel="noopener noreferrer"
            className="break-all text-foreground underline decoration-muted-foreground/50 underline-offset-2 hover:decoration-foreground"
          >
            {segment.href}
          </a>
        ),
      )}
    </>
  );
}

/**
 * The README the About section shows: a server module's from the registry route (read from the
 * package on this server, so one not here says so without asking), a library plugin's from the
 * library route of the server `machineId` names (null: this one), where a 404 means it ships none.
 */
function usePluginReadme(row: PluginRow, machineId: string | null): ReadmeState {
  // The index lists packages of Agent content too. Once downloaded, their README is the library's,
  // though no server module was ever turned on.
  const part =
    row.library !== undefined && row.module?.state === "none" && !row.module.shipped
      ? undefined
      : row.module;
  const here = part === undefined || moduleOnThisServer(part);
  const [state, setState] = useState<ReadmeState>(
    here ? { kind: "loading" } : { kind: "after-install" },
  );
  const specifier = part?.specifier;
  const name = row.library?.name;
  useEffect(() => {
    // Installing or removing from the sheet's own footer moves the package on or off this
    // server while the sheet is open.
    if (!here) {
      setState({ kind: "after-install" });
      return;
    }
    setState({ kind: "loading" });
    let cancelled = false;
    const read =
      specifier !== undefined
        ? getPluginReadme(specifier, machineId).then((res) => res.readme)
        : name !== undefined
          ? getLibraryPluginReadme(name, machineId).then(
              (res) => res.readme,
              (e: unknown) => {
                if (e instanceof ApiError && e.status === 404) return null;
                throw e;
              },
            )
          : Promise.resolve(null);
    read.then(
      (text) => {
        if (!cancelled) setState(text === null ? { kind: "none" } : { kind: "text", text });
      },
      () => {
        // A readme that cannot be read is not the sheet's failure: the description stands.
        if (!cancelled) setState({ kind: "none" });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [here, specifier, name, machineId]);
  return state;
}

export function PluginDetailModal({
  row,
  head,
  footer,
  onClose,
  machineId = null,
  afterAbout,
  open = true,
  onOpenChangeComplete,
  ...extras
}: {
  row: PluginRow;
  head: PluginDetailHead;
  /** The secondary actions (export, delete), in the footer; null leaves the sheet without one. */
  footer: ReactNode;
  onClose: () => void;
  /** The server whose library the README and the files are read from; null (default) for this server. */
  machineId?: string | null;
  /** A section of the caller's own, between About and what the package ships. */
  afterAbout?: ReactNode;
} & PluginDetailExtras &
  DialogPresenceProps) {
  const { locale } = useLocale();
  const readme = usePluginReadme(row, machineId);
  return (
    <Sheet
      open={open}
      onOpenChangeComplete={onOpenChangeComplete}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent
        side="right"
        aria-label={rowTitle(row, locale)}
        className="w-full gap-0 overflow-hidden after:hidden sm:max-w-3xl"
      >
        <PluginDetailSections
          row={row}
          head={head}
          readme={readme}
          files={
            row.library !== undefined && rowHasFiles(row) ? (
              <PluginFiles plugin={row.library} machineId={machineId} />
            ) : null
          }
          locale={locale}
          afterAbout={afterAbout}
          heading={(title) => <SheetTitle>{title}</SheetTitle>}
          {...extras}
        />
        {footer !== null && (
          <SheetFooter className="flex-row flex-wrap justify-end">{footer}</SheetFooter>
        )}
      </SheetContent>
    </Sheet>
  );
}

/** A file's highlighting language, from its name; one the highlighter does not know draws plain. */
function languageOf(name: string): string {
  const ext = /\.([^./]+)$/.exec(name)?.[1]?.toLowerCase() ?? "";
  if (ext === "mjs" || ext === "cjs") return "javascript";
  if (ext === "mts" || ext === "cts") return "typescript";
  return ext;
}

/** A SKILL.md's body: the frontmatter the header already states, dropped. */
function withoutFrontmatter(text: string): string {
  return text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
}

/** Text that is not Markdown: the pane is its frame, the code fills it flat. */
function SourcePreview({ name, text }: { name: string; text: string }) {
  const lines = useHighlightedCode(text, languageOf(name));
  return (
    <CodeBlock className="min-h-full rounded-none border-0 bg-transparent">
      <CodeBlockActions className="absolute end-2 top-2">
        <CodeBlockCopyButton value={text} />
      </CodeBlockActions>
      <CodeBlockContent lineNumbers>
        {lines.map((line, i) => (
          <CodeBlockLine key={i}>{line}</CodeBlockLine>
        ))}
      </CodeBlockContent>
    </CodeBlock>
  );
}

/** Every directory under `nodes`. */
function allDirs(nodes: readonly TreeNode[]): string[] {
  return nodes.flatMap((n) => (n.kind === "dir" ? [n.path, ...allDirs(n.children)] : []));
}

/** The tree's items for `nodes`, each directory a branch. */
function treeItems(nodes: readonly TreeNode[]): ReactNode {
  return nodes.map((node) => (
    <TreeItem key={node.path} value={node.path} branch={node.kind === "dir"}>
      <TreeItemLabel title={node.path}>
        <FileIcon name={node.name} type={node.kind === "dir" ? "folder" : "file"} />
        <span className="truncate">{node.name}</span>
      </TreeItemLabel>
      {node.kind === "dir" && node.children.length > 0 && (
        <TreeGroup>{treeItems(node.children)}</TreeGroup>
      )}
    </TreeItem>
  ));
}

/**
 * The kit's file browser over what a library plugin installs, read from the library of the server
 * `machineId` names: the tree beside a preview (resizable on a wide screen, stacked on a phone).
 * The preview's bar names the file as a path; a Markdown file reads with its outline and find
 * there, and SKILL.md shows its body without the frontmatter the header already states. Anything
 * else is source, with a copy button.
 */
function PluginFiles({ plugin, machineId }: { plugin: PluginItem; machineId: string | null }) {
  const visited = useContext(FilesTabVisitedContext);
  const [files, setFiles] = useState<Record<string, string> | null>(null);
  const [error, setError] = useState<Failure | null>(null);

  useEffect(() => {
    let cancelled = false;
    getPluginFiles(plugin.name, machineId)
      .then((res) => {
        if (cancelled) return;
        setFiles(res.files);
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(failureOf(e));
      });
    return () => {
      cancelled = true;
    };
  }, [plugin.name, machineId]);

  if (!visited) return null;
  return <PluginFilesBody plugin={plugin} files={files} error={error} />;
}

function PluginFilesBody({
  plugin,
  files,
  error,
}: {
  plugin: PluginItem;
  files: Record<string, string> | null;
  error: Failure | null;
}) {
  /** Collapsed directories: every one starts open, so the whole plugin is in view at once. */
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [selected, setSelected] = useState<string | null>(null);
  const isMobile = useIsMobile();

  const groups =
    files === null
      ? []
      : groupPluginFiles(
          Object.keys(files),
          plugin.skills.map((s) => s.name),
          S.plugins.detailHooks,
        );
  const tree = pluginTree(groups);
  const dirs = allDirs(tree);
  // The first file of the first group opens on arrival, so the pane is never empty while there
  // is something to read.
  const current = selected ?? groups[0]?.paths[0] ?? null;
  const text = current !== null && files !== null ? files[current] : undefined;
  const isMarkdown = current?.endsWith(".md") ?? false;
  const shown =
    text === undefined ? null : current?.endsWith("SKILL.md") ? withoutFrontmatter(text) : text;
  const reader = useReader(isMarkdown ? shown : null);
  const name = current === null ? plugin.name : (current.split("/").at(-1) ?? current);
  const segments = (current ?? plugin.name).split("/");

  const treePane = (
    <div className="h-full min-h-0 overflow-y-auto p-1">
      {files === null ? (
        <div className="flex flex-col gap-1.5 p-2" aria-busy>
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-5 w-full" />
          ))}
        </div>
      ) : (
        <Tree
          aria-label={S.files.treeLabel}
          value={current}
          onValueChange={(value) => {
            if (files[value] !== undefined) setSelected(value);
          }}
          expanded={dirs.filter((d) => !collapsed.has(d))}
          onExpandedChange={(open) => setCollapsed(new Set(dirs.filter((d) => !open.includes(d))))}
        >
          {treeItems(tree)}
        </Tree>
      )}
    </div>
  );

  const previewPane = (
    <div className="flex h-full min-w-0 flex-col">
      <div className="flex h-10 shrink-0 items-center gap-2 border-b px-3">
        <Breadcrumb className="min-w-0 flex-1">
          <BreadcrumbList className="flex-nowrap">
            {segments.map((segment, i) => (
              <Fragment key={i}>
                {i > 0 && <BreadcrumbSeparator />}
                <BreadcrumbItem className="min-w-0">
                  {i === segments.length - 1 ? (
                    <BreadcrumbPage className="truncate">{segment}</BreadcrumbPage>
                  ) : (
                    <span className="truncate">{segment}</span>
                  )}
                </BreadcrumbItem>
              </Fragment>
            ))}
          </BreadcrumbList>
        </Breadcrumb>
        {isMarkdown && shown !== null && <ReaderControls reader={reader} />}
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {shown === null ? (
          files === null ? (
            <Skeleton className="m-4 h-24" />
          ) : (
            <Empty className="h-full">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <FileXIcon />
                </EmptyMedia>
                <EmptyDescription>{S.plugins.filePreviewUnavailable}</EmptyDescription>
              </EmptyHeader>
            </Empty>
          )
        ) : isMarkdown ? (
          <ReaderText reader={reader} text={shown} className="max-w-2xl p-4" />
        ) : (
          <SourcePreview name={name} text={shown} />
        )}
      </div>
    </div>
  );

  // A listing that failed, or came back empty, is one message across the tab: no tree pane
  // beside a preview of nothing.
  if (error !== null || (files !== null && groups.length === 0)) {
    return (
      <Empty className="h-full">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <FolderOpenIcon />
          </EmptyMedia>
          {error !== null ? (
            <EmptyDescription>{failureWords(error)}</EmptyDescription>
          ) : (
            <EmptyTitle>{S.plugins.detailFilesEmpty}</EmptyTitle>
          )}
        </EmptyHeader>
      </Empty>
    );
  }

  return isMobile ? (
    <div className="flex h-full flex-col">
      <div className="h-56 shrink-0 border-b">{treePane}</div>
      <div className="min-h-0 flex-1">{previewPane}</div>
    </div>
  ) : (
    <ResizablePanelGroup orientation="horizontal" className="h-full">
      <ResizablePanel defaultSize="32%" minSize="20%">
        {treePane}
      </ResizablePanel>
      <ResizableHandle withHandle />
      <ResizablePanel defaultSize="68%">{previewPane}</ResizablePanel>
    </ResizablePanelGroup>
  );
}
