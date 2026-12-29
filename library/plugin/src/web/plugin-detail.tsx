/**
 * A plugin's detail: a sheet from the right edge (the whole screen on a phone) beside the market,
 * so the list stays where it was. Its header has the name, what the caller lets it do and where it
 * stands; the Overview tab what it installs, its quick start, pictures, README and package facts;
 * the Files tab (plugin-files.tsx) everything an install writes.
 */
import { Fragment, useState, type ReactNode } from "react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  CopyButton,
  DescriptionList,
  DescriptionListDetails,
  DescriptionListItem,
  DescriptionListTerm,
  Fold,
  FoldContent,
  FoldTrigger,
  IconText,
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
  Link,
  Markdown,
  Section,
  SectionAction,
  SectionContent,
  SectionHeader,
  SectionTitle,
  Sheet,
  SheetBody,
  SheetContent,
  SheetFooter,
  SheetTitle,
  Skeleton,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
} from "@prismshadow/penguin-kit";
import {
  AppWindowIcon,
  BookOpenIcon,
  FishingHookIcon,
  GitBranchIcon,
  GlobeIcon,
  PlugIcon,
  SendIcon,
  TriangleAlertIcon,
  type LucideIcon,
} from "lucide-react";
import type { PluginArt, QuickStartItem } from "@prismshadow/penguin-library-plugin/types";
import {
  S,
  ThingMenuButton,
  type RowActionItem,
  localizedText,
  useLocale,
} from "@prismshadow/penguin-web/internal";
import { TileIcon, type TileIconSource } from "@prismshadow/penguin-web/internal-hub";
import { linkSegments } from "./lib/link-segments";
import { PluginTile } from "./plugin-tile";
import { PluginFiles } from "./plugin-files";
import { PluginMcpSection } from "./plugin-mcp";
import { usePluginReadme, type ReadmeState } from "./plugin-readme";
import { ReaderControls, ReaderText, useReader } from "./plugin-reader";
import { formatCompatibility } from "@prismshadow/penguin-core/plugin-index";
import { rowCompatible, type PluginRow } from "./plugin-groups";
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
  /** What to do with the plugin now, primary first: the header's buttons. */
  actions?: ReactNode;
  /** Everything else that can be done with it: the "…" beside them. */
  more?: () => RowActionItem[];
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
export function PluginDetailSections({
  row,
  head,
  readme,
  files,
  locale,
  afterAbout,
  art,
  actions,
  more,
  quickStart,
  openWorkbench,
  heading = (title) => <h2 className="text-base font-semibold">{title}</h2>,
}: {
  row: PluginRow;
  head: PluginDetailHead;
  readme: ReadmeState;
  /** The Files tab, told whether it has been opened; null for a plugin that installs none. */
  files: ((visited: boolean) => ReactNode) | null;
  locale: "zh" | "en";
  /** A section of the caller's own, between About and what the package ships. */
  afterAbout?: ReactNode;
  /** Draws the name: the sheet passes its title, so the sheet is named after the plugin. */
  heading?: (title: string) => ReactNode;
} & PluginDetailExtras) {
  const title = rowTitle(row, locale);
  const tagline = rowShortDescription(row, locale);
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
        <div className="flex min-w-0 items-center gap-3">
          <PluginTile row={row} art={art} size={48} />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              {heading(title)}
              {head.badge}
            </div>
            {tagline !== "" && <p className="text-sm text-muted-foreground">{tagline}</p>}
          </div>
        </div>
        {(actions !== undefined || (more?.().length ?? 0) > 0) && (
          <div className="flex flex-wrap items-center gap-2">
            {actions}
            {more !== undefined && more().length > 0 && (
              <ThingMenuButton label={S.plugins.moreFor(title)} getItems={more} align="start" />
            )}
          </div>
        )}
        {head.status !== null && <div className="text-sm">{head.status}</div>}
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
          <TabsList variant="line" ruled className="px-4">
            <TabsTrigger value="overview">{S.plugins.detailOverview}</TabsTrigger>
            <TabsTrigger value="files">{S.plugins.detailFiles}</TabsTrigger>
          </TabsList>
          <TabsContent value="overview" className="flex min-h-0 flex-col">
            <SheetBody className="py-4" style={{ contain: "strict" }}>
              {overview}
            </SheetBody>
          </TabsContent>
          {/* Mounted while hidden: the listing is read once, ahead of the first look, and a file
              chosen there is still open on coming back. */}
          <TabsContent value="files" keepMounted className="min-h-0 data-hidden:hidden">
            {files(filesVisited)}
          </TabsContent>
        </Tabs>
      )}
    </>
  );
}

/** The Overview tab: the note, About, the caller's own, the shots, the parts, the details. */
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
  const shots: Shot[] = (art?.screenshots ?? []).map((shot) => {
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

      {shots.length > 0 && (
        <DetailSection title={S.plugins.detailScreenshots}>
          <Gallery shots={shots} label={S.plugins.detailScreenshots} />
        </DetailSection>
      )}

      {afterAbout}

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

      {row.library !== undefined && row.library.mcpServers.length > 0 && (
        <PluginMcpSection servers={row.library.mcpServers} />
      )}

      <DetailSection title={S.plugins.detailDetails}>
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-1.5">
            {pluginTags(row, { categoryTitle: head.categoryTitle })}
          </div>
          <PackageFacts row={row} head={head} />
        </div>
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
 * What a row installs, one part each: its Skills (with their own lines; a shipped Skill has the
 * plugin's, which stands in the detail's head and isn't said again), the hook points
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
  const said = rowShortDescription(row, locale);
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
      ...(description !== "" && description !== said ? { description } : {}),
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
    <IconText icon={<Icon aria-hidden className="text-muted-foreground" />}>
      <Link
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        data-tooltip={href}
        data-tooltip-extra
      >
        {label}
      </Link>
    </IconText>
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

export function PluginDetailModal({
  row,
  head,
  footer = null,
  onClose,
  machineId = null,
  afterAbout,
  open = true,
  onOpenChangeComplete,
  ...extras
}: {
  row: PluginRow;
  head: PluginDetailHead;
  /** The caller's own controls in a footer; without them the sheet has none. */
  footer?: ReactNode;
  onClose: () => void;
  /** The server whose library the README and the files are read from; null (default) for this server. */
  machineId?: string | null;
  /** A section of the caller's own, between About and what the package ships. */
  afterAbout?: ReactNode;
} & PluginDetailExtras &
  DialogPresenceProps) {
  const { locale } = useLocale();
  const readme = usePluginReadme(row, machineId);
  const plugin = row.library;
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
            plugin !== undefined && rowHasFiles(row)
              ? (visited) => <PluginFiles plugin={plugin} machineId={machineId} visited={visited} />
              : null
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
