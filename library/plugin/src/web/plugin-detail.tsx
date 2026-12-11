/**
 * A plugin's detail — every plugin's, opened from its card (the model library's card-detail
 * pattern): a product page in a large dialog over the market, not a page of its own. One
 * scroller holds all of it, the close cross stays at the dialog's top-right corner, and the
 * caller's secondary actions stay in a footer bar under the scroller.
 *
 * - **The hero**: the cover at its full rendition (the curation's picture, else the generated
 *   one — plugin-cover.tsx), the icon tile, "Selected" over the name when the curation selects
 *   it, the name (the package's display name, else the plugin's name) with the package beneath a
 *   display name, the one line, the tags the card shows (category, "built in", where it runs,
 *   its hook points), the caller's main actions (`actions`) and a facts line: version, the
 *   caller's status mark, used by.
 * - **Screenshots**, when the curation has any: one row that scrolls sideways; a shot opens in
 *   the kit's image lightbox.
 * - Beside a column of the package's facts (version, category, author, licence, package name
 *   with a copy button, homepage and repository — only what the package carries), in order:
 *   **About** (the full description, then the package's README.md where it ships one, in the
 *   reader with its outline and find in the section's title row; read from the package on this
 *   server, never from npm, so a package this server does not have says so instead); whatever
 *   section the caller adds of its own (`afterAbout`: an Agent's settings say what of the plugin
 *   is on that Agent); **What it installs** (one row per Skill, hook point, MCP server and
 *   workbench — a workbench installed on an Agent of this server opens in the App Center);
 *   **Quick start** (the prompt in the UI language, the Skills it pre-selects, and its button);
 *   the **MCP servers** (plugin-mcp.tsx), for a plugin that carries any.
 * - **Files**, full width under the columns, for a plugin of Skills, hooks or workbenches: a
 *   read-only browser over everything an install writes (GET /api/plugins/:plugin/files, one
 *   request): the kit's tree, and a preview beside it.
 *
 * The README and the files are read from the server the caller names (`machineId`): an Agent on
 * a machine reads its plugin from that machine's library. The status mark is the caller's (the
 * Plugins page's status, or an Agent's own): the detail only places it.
 */
import {
  Fragment,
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
  Badge,
  Button,
  CodeBlock,
  CodeBlockContent,
  CodeBlockLine,
  CopyButton,
  DescriptionList,
  DescriptionListDetails,
  DescriptionListItem,
  DescriptionListTerm,
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogTitle,
  FileIcon,
  FindBar,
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
  ItemGroup,
  ItemMedia,
  ItemTitle,
  Markdown,
  MetaLine,
  MetaLineItem,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Section,
  SectionAction,
  SectionContent,
  SectionHeader,
  SectionTitle,
  Skeleton,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  Tree,
  TreeGroup,
  TreeItem,
  TreeItemLabel,
  buttonVariants,
  cn,
  useFind,
  useHighlightedCode,
} from "@prismshadow/penguin-kit";
import {
  AnvilIcon,
  AppWindowIcon,
  BookOpenIcon,
  FishingHookIcon,
  GitBranchIcon,
  GlobeIcon,
  PlugIcon,
  SearchIcon,
  SendIcon,
  TableOfContentsIcon,
  TriangleAlertIcon,
  XIcon,
  type LucideIcon,
} from "lucide-react";
import { FailureText, type Failure } from "@prismshadow/penguin-ui";
import type {
  PluginArt,
  PluginItem,
  QuickStartItem,
} from "@prismshadow/penguin-library-plugin/types";
import {
  NAV_ICONS,
  S,
  useReaderFind,
  localizedText,
  useLocale,
  getLibraryPluginReadme,
  getPluginFiles,
  getPluginReadme,
  ApiError,
  failureOf,
} from "@prismshadow/penguin-web/internal";
import { SkillTile } from "@prismshadow/penguin-web/internal-hub";
import { linkSegments } from "./lib/link-segments";
import { PluginCover } from "./plugin-cover";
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
  rowShortDescription,
  rowTitle,
  rowVersion,
} from "./plugin-marks";
import { marketIcon, rowPackage } from "./plugin-market";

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

/** What the header says beside the icon, besides what the dialog's title already names. */
export interface PluginDetailHead {
  /** The status mark, drawn by the caller (PluginStatusMark on the market, the Agent's own on its settings page). */
  status: ReactNode;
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

/** A section of the page: its title row (with the section's own controls at its end), then its body. */
function DetailSection({
  title,
  actions,
  children,
  className,
}: {
  title: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Section className={cn("mt-8 first:mt-0", className)}>
      <SectionHeader className="border-b border-border pb-2">
        <SectionTitle>{title}</SectionTitle>
        {actions !== undefined && (
          <SectionAction className="flex items-center gap-1">{actions}</SectionAction>
        )}
      </SectionHeader>
      <SectionContent>{children}</SectionContent>
    </Section>
  );
}

/**
 * The detail's content: the hero, the screenshots, the columns of sections beside the facts,
 * and Files — `files`, the browser — for a plugin that installs any. Rendered without the
 * dialog, so it reads the same wherever it is drawn.
 */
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
}: {
  row: PluginRow;
  head: PluginDetailHead;
  readme: ReadmeState;
  files: ReactNode;
  locale: "zh" | "en";
  /** A section of the caller's own, between About and what the package ships. */
  afterAbout?: ReactNode;
} & PluginDetailExtras) {
  const version = rowVersion(row);
  const title = rowTitle(row, locale);
  // The README's reader: its outline and find buttons sit in the section's title row.
  const readmeReader = useReader(readme.kind === "text" ? readme.text : null);
  const packageName = rowPackage(row);
  const shots: Shot[] = (art?.screenshots ?? []).map((shot) => {
    const caption = localizedText(locale, shot.caption ?? "", shot.captionZh);
    return {
      src: shot.url,
      thumb: shot.thumbUrl ?? shot.url,
      alt: caption || title,
      caption: caption !== "" ? caption : undefined,
    };
  });
  const tags = [
    ...pluginTags(row, { categoryTitle: head.categoryTitle }),
    // The hook points the package answers at: bare point names (`stop`, `user_prompt`) — identifiers, not copy.
    ...(row.library?.hooks ?? []).map((event) => (
      <Badge key={`hook:${event}`} variant="outline">
        {event}
      </Badge>
    )),
  ];
  const parts = includedParts(row, locale, openWorkbench);
  const demo = quickStart ?? null;
  const note = rowNote(row);
  const tagline = rowShortDescription(row, locale);
  return (
    <>
      <header className="grid gap-6 md:grid-cols-2 md:items-center md:gap-10">
        <div className="order-2 flex min-w-0 flex-col gap-3 md:order-1">
          {selected && (
            <p className="text-xs font-medium text-muted-foreground">{S.plugins.selected}</p>
          )}
          <div className="flex min-w-0 items-center gap-3">
            <SkillTile
              icon={marketIcon(row, art ?? null)}
              name={row.name}
              fallback={NAV_ICONS.plugins}
              size={44}
              glyph={24}
            />
            <div className="min-w-0">
              <h2 className="break-words font-heading text-2xl font-semibold tracking-tight text-foreground">
                {title}
              </h2>
              {packageName !== undefined && title !== row.name && (
                <p className="break-all font-mono text-xs text-muted-foreground">{packageName}</p>
              )}
            </div>
          </div>
          {tagline !== "" && <p className="text-base text-foreground">{tagline}</p>}
          {tags.length > 0 && <div className="flex flex-wrap gap-1.5">{tags}</div>}
          {actions !== undefined && <div className="flex flex-wrap gap-2">{actions}</div>}
          <MetaLine className="text-xs text-muted-foreground">
            {version !== undefined && <MetaLineItem className="font-mono">v{version}</MetaLineItem>}
            <MetaLineItem>{head.status}</MetaLineItem>
            {head.usedBy !== null && (
              <MetaLineItem>{S.plugins.usedByAgents(head.usedBy)}</MetaLineItem>
            )}
          </MetaLine>
        </div>
        <div className="order-1 min-w-0 overflow-hidden rounded-xl md:order-2">
          <PluginCover row={row} art={art ?? null} rendition="full" eager />
        </div>
      </header>

      {/* What this build cannot run of a server module: the row card's note, said once here. */}
      {note !== undefined && (
        <Alert variant="warning" className="mt-6">
          <TriangleAlertIcon />
          <AlertDescription>{note}</AlertDescription>
        </Alert>
      )}

      {shots.length > 0 && (
        <DetailSection title={S.plugins.detailScreenshots} className="mt-8">
          <Gallery shots={shots} label={S.plugins.detailScreenshots} />
        </DetailSection>
      )}

      <div className="mt-8 grid gap-10 lg:grid-cols-[minmax(0,1fr)_16rem]">
        <div className="min-w-0">
          <DetailSection
            title={S.plugins.detailDescription}
            actions={readme.kind === "text" ? <ReaderControls reader={readmeReader} /> : undefined}
          >
            {readme.kind === "text" && readmeReader.findOpen && (
              <ReaderFind reader={readmeReader} className="mb-3 w-full sm:hidden" />
            )}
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
                className="mt-4 max-h-[60vh] rounded-lg border border-border p-4"
              />
            )}
            {readme.kind === "after-install" && (
              <p className="mt-2 text-xs text-muted-foreground">{S.plugins.readmeAfterInstall}</p>
            )}
          </DetailSection>

          {afterAbout}

          {parts.length > 0 && (
            <DetailSection title={S.plugins.detailIncludes}>
              <ItemGroup>
                {parts.map((part) => (
                  <Item key={part.key} size="sm" className="items-start px-0">
                    <ItemMedia variant="icon" className="text-muted-foreground">
                      <part.mark />
                    </ItemMedia>
                    <ItemContent>
                      <ItemTitle className="flex-wrap">
                        <span className="break-all">{part.name}</span>
                        <span className="text-xs font-normal text-muted-foreground">
                          {part.kind}
                        </span>
                      </ItemTitle>
                      {part.description !== undefined && (
                        <ItemDescription className="line-clamp-none">
                          {part.description}
                        </ItemDescription>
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
              <div className="rounded-lg border border-border bg-muted/50 p-4">
                <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">
                  {localizedText(locale, demo.item.prompt, demo.item.promptZh)}
                </p>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <p className="min-w-0 text-xs text-muted-foreground">
                    {demo.item.skills !== undefined && demo.item.skills.length > 0
                      ? S.plugins.quickStartSkills(demo.item.skills.join(S.todo.listSeparator))
                      : null}
                  </p>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={demo.disabled}
                    onClick={demo.onStart}
                  >
                    <SendIcon data-icon="inline-start" />
                    {S.skills.quickInvoke}
                  </Button>
                </div>
              </div>
            </DetailSection>
          )}

          {row.library !== undefined && row.library.mcpServers.length > 0 && (
            <div className="mt-8">
              <PluginMcpSection servers={row.library.mcpServers} />
            </div>
          )}
        </div>
        <aside className="min-w-0">
          <PackageFacts row={row} head={head} />
        </aside>
      </div>

      {files !== null && (
        <DetailSection title={S.plugins.detailFiles} className="mt-8">
          {files}
        </DetailSection>
      )}
    </>
  );
}

/** The screenshots: one row that scrolls sideways, each shot opening large in the lightbox. */
function Gallery({ shots, label }: { shots: readonly Shot[]; label: string }) {
  return (
    <ul aria-label={label} className="-mx-1 flex snap-x gap-3 overflow-x-auto px-1 pb-2">
      {shots.map((shot) => (
        <li key={shot.src} className="w-72 max-w-[80%] shrink-0 snap-start">
          <ImageLightbox>
            <ImageLightboxTrigger
              aria-label={shot.alt}
              className="block w-full overflow-hidden rounded-lg ring-1 ring-foreground/10 outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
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
            <p className="mt-1.5 text-xs text-muted-foreground">{shot.caption}</p>
          )}
        </li>
      ))}
    </ul>
  );
}

/** One thing a plugin installs, as its row in What it installs. */
interface Part {
  key: string;
  mark: LucideIcon;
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
      mark: AnvilIcon,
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

/** A link out of the app as an icon button: a new tab that keeps no handle on this one. */
function FactLink({ href, label, icon: Icon }: { href: string; label: string; icon: LucideIcon }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={label}
            className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
          />
        }
      >
        <Icon />
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/**
 * The column of facts beside the sections: what the package says of itself — only what it
 * carries. The package name copies; the homepage and repository are icon links opening in a
 * new tab that keeps no handle on this one.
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
      value: <span className="font-mono text-xs">{compatText}</span>,
    });
  }
  facts.push({ label: S.plugins.fact.category, value: head.categoryTitle });
  if (author !== undefined) facts.push({ label: S.plugins.fact.author, value: author });
  if (license !== undefined) facts.push({ label: S.plugins.fact.license, value: license });
  if (packageName !== undefined) {
    facts.push({
      label: S.plugins.fact.package,
      value: (
        <span className="inline-flex min-w-0 items-center justify-end gap-1">
          {/* A long name breaks after its scope (a browser sees no break after a slash), and
              inside a word only when nothing else fits. */}
          <span className="min-w-0 font-mono text-xs [overflow-wrap:anywhere]">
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
                  className="shrink-0"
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
      value: <span className="break-all font-mono text-xs">{linked.linkPath}</span>,
    });
  }
  if (homepage !== undefined || repository !== undefined) {
    facts.push({
      label: S.plugins.fact.links,
      value: (
        <span className="inline-flex items-center gap-1">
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
    <DescriptionList variant="outline" size="sm">
      {facts.map((fact) => (
        <DescriptionListItem key={fact.label}>
          <DescriptionListTerm>{fact.label}</DescriptionListTerm>
          <DescriptionListDetails className="min-w-0 text-end">{fact.value}</DescriptionListDetails>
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

/** The reader's state: its text box, the find over it, and the outline of its headings. */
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
 * The Markdown reader on the kit: the text in its own scroll box, an outline of its headings
 * (h1–h4, read from the rendered text, so the outline is the document's as it is on screen; none
 * with fewer than two) and an in-page find over it. The find opens from its button and from the
 * user's `find.open` binding while the focus is inside the reader; Escape closes it and goes no
 * further, so inside a dialog the first Escape closes the find and the second the dialog. A
 * reader whose text changes (another file opened) closes its find. The host draws the controls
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

/** The open find bar. */
function ReaderFind({ reader, className }: { reader: Reader; className?: string }) {
  return (
    <FindBar
      {...reader.find}
      onClose={() => reader.setFindOpen(false)}
      className={cn("w-56 max-w-full", className)}
    >
      <FindBarInput autoFocus placeholder={S.find.documentPlaceholder} />
      <FindBarControls />
    </FindBar>
  );
}

/**
 * The reader's controls for the host's title row: the outline (a popover listing the headings;
 * a row scrolls the reader's own box, and nothing around it, to its heading) and the find — its
 * button, or the open bar in its place on a wide screen (the host draws it under the row on a
 * phone).
 */
function ReaderControls({ reader }: { reader: Reader }) {
  const [outlineOpen, setOutlineOpen] = useState(false);
  const goTo = (heading: Heading): void => {
    const box = reader.box.current;
    if (box === null) return;
    const top =
      heading.el.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
    box.scrollTo({ top });
    setOutlineOpen(false);
  };
  const findName =
    reader.findShortcut !== null
      ? `${S.find.inDocument} (${reader.findShortcut})`
      : S.find.inDocument;
  return (
    <>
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
          <PopoverContent align="end" className="max-h-80 w-64 overflow-y-auto p-1">
            <nav aria-label={S.find.outline}>
              <ul className="flex flex-col">
                {reader.headings.map((heading, i) => (
                  <li key={i}>
                    <button
                      type="button"
                      onClick={() => goTo(heading)}
                      className="w-full rounded-md px-2 py-1 text-start text-sm outline-none hover:bg-accent focus-visible:bg-accent"
                      style={{ paddingInlineStart: `${0.5 + (heading.depth - 1) * 0.75}rem` }}
                    >
                      {heading.text}
                    </button>
                  </li>
                ))}
              </ul>
            </nav>
          </PopoverContent>
        </Popover>
      )}
      {reader.findOpen ? (
        <ReaderFind reader={reader} className="max-sm:hidden" />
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
    </>
  );
}

/** The reader's text: Markdown in its own scroll box, which takes the find key while focus is in it. */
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
      className={cn(
        "min-h-0 overflow-y-auto outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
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
  const part = row.module;
  const here = part === undefined || moduleOnThisServer(part);
  const [state, setState] = useState<ReadmeState>(
    here ? { kind: "loading" } : { kind: "after-install" },
  );
  const specifier = part?.specifier;
  const name = row.library?.name;
  useEffect(() => {
    // Installing or removing from the dialog's own footer moves the package on or off this
    // server while the dialog is open.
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
        // A readme that cannot be read is not the dialog's failure: the description stands.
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
  ...extras
}: {
  row: PluginRow;
  head: PluginDetailHead;
  /** The secondary actions (export, delete), in the footer bar; null leaves the dialog without one. */
  footer: ReactNode;
  onClose: () => void;
  /** The server whose library the README and the files are read from; null (default) for this server. */
  machineId?: string | null;
  /** A section of the caller's own, between About and what the package ships. */
  afterAbout?: ReactNode;
} & PluginDetailExtras) {
  const { locale } = useLocale();
  const readme = usePluginReadme(row, machineId);
  const closeRef = useRef<HTMLButtonElement>(null);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        initialFocus={closeRef}
        className="h-dvh max-h-dvh max-w-none gap-0 overflow-hidden rounded-none p-0 after:hidden sm:h-[min(54rem,calc(100dvh-4rem))] sm:max-w-5xl sm:rounded-xl"
      >
        <DialogTitle className="sr-only">{rowTitle(row, locale)}</DialogTitle>
        {/* On a phone the cover leads, so the scroller starts below the cross. */}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-12 pb-10 sm:px-8 sm:pt-8">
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
            {...extras}
          />
        </div>
        {footer !== null && (
          <DialogFooter className="m-0 rounded-none px-5 py-3 sm:px-8">{footer}</DialogFooter>
        )}
        {/* At the dialog's corner, over the scroller, on its own fill so it reads over a cover;
            opening the dialog hands focus here rather than to an action. Later in the markup than
            the scroller, so it paints over it without a stacking order of its own. */}
        <DialogClose
          ref={closeRef}
          render={
            <Button
              variant="secondary"
              size="icon-sm"
              className="absolute end-2 top-2 rounded-full shadow-sm"
            />
          }
        >
          <XIcon />
          <span className="sr-only">{S.common.close}</span>
        </DialogClose>
      </DialogContent>
    </Dialog>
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

/** Text that is not Markdown, through the code block, highlighted for its language. */
function SourcePreview({ name, text }: { name: string; text: string }) {
  const lines = useHighlightedCode(text, languageOf(name));
  return (
    <CodeBlock className="min-h-full rounded-none border-0">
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
      <TreeItemLabel>
        <FileIcon name={node.name} type={node.kind === "dir" ? "folder" : "file"} />
        <span className="min-w-0 truncate">{node.name}</span>
      </TreeItemLabel>
      {node.kind === "dir" && node.children.length > 0 && (
        <TreeGroup>{treeItems(node.children)}</TreeGroup>
      )}
    </TreeItem>
  ));
}

/**
 * The browser over what a library plugin installs, read from the library of the server
 * `machineId` names: tree left, preview right (stacked on narrow screens). A Markdown file reads
 * in the reader, with its outline and find in the preview's header; SKILL.md shows its body,
 * with the frontmatter the header already states dropped. Anything else is source.
 */
function PluginFiles({ plugin, machineId }: { plugin: PluginItem; machineId: string | null }) {
  const [files, setFiles] = useState<Record<string, string> | null>(null);
  const [error, setError] = useState<Failure | null>(null);
  /** Collapsed directories: every one starts open, so the whole plugin is in view at once. */
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [selected, setSelected] = useState<string | null>(null);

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

  return (
    <div className="grid overflow-hidden rounded-lg border border-border md:grid-cols-[14rem_minmax(0,1fr)]">
      <div className="max-h-[50vh] min-w-0 overflow-y-auto border-b border-border p-1 md:border-e md:border-b-0">
        {error !== null ? (
          <p className="p-2 text-sm text-destructive">
            <FailureText failure={error} />
          </p>
        ) : files === null ? (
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
            onExpandedChange={(open) =>
              setCollapsed(new Set(dirs.filter((d) => !open.includes(d))))
            }
          >
            {treeItems(tree)}
          </Tree>
        )}
      </div>
      <div className="flex h-[50vh] min-w-0 flex-col">
        <div className="flex min-h-10 items-center gap-2 border-b border-border px-3 py-1">
          {reader.findOpen && isMarkdown ? (
            <ReaderFind reader={reader} className="w-full" />
          ) : (
            <>
              <p className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">
                {current ?? name}
              </p>
              {isMarkdown && shown !== null && (
                <div className="flex shrink-0 items-center gap-1">
                  <ReaderControls reader={reader} />
                </div>
              )}
            </>
          )}
        </div>
        {shown === null ? (
          <p className="p-4 text-sm text-muted-foreground">{error?.text ?? S.common.none}</p>
        ) : isMarkdown ? (
          <ReaderText reader={reader} text={shown} className="flex-1 p-4" />
        ) : (
          <div className="min-h-0 flex-1 overflow-auto">
            <SourcePreview name={name} text={shown} />
          </div>
        )}
      </div>
    </div>
  );
}
