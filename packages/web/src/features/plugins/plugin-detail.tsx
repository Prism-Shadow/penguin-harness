/**
 * A plugin's detail dialog — every plugin's, opened by clicking its card (the model library's
 * card-detail pattern); there is no detail page. Its title is the card's (the package's display
 * name, else the plugin's name), and a display name has the package name beneath it. The header
 * names what the card names (icon, version, category, status, "built in", the package specifier
 * of a server module), then what the package says of itself — author · license and links to its
 * homepage and repository — where it says any of it. Below it, in ruled sections:
 *
 * - **About**: the full description (the "no description" placeholder in muted ink when the
 *   package carries none), and the package's own README.md where it ships one (every server
 *   module does), in the Markdown reader with its outline and its find. The README is read from
 *   the package on this server, never fetched from npm: a package this server does not have says
 *   so instead.
 * - Then whatever section the caller adds of its own (`afterAbout`: an Agent's settings say what
 *   of the plugin is on that Agent).
 * - **Workbenches**, for a plugin that ships any: one row each.
 * - **MCP servers**, for a plugin that carries any (plugin-mcp.tsx): one row per server — its
 *   name, transport and target, and marks for the vault keys it needs, the sign-in it needs and,
 *   for a stdio server, the command it runs on this server.
 * - **Files**, for a plugin of Skills, hooks or workbenches: the shared read-only file browser
 *   over everything an install writes — one directory per skill and one for the hook package,
 *   any number open at once, a preview on the right (the first SKILL.md opens on arrival). The
 *   files arrive in one request (GET /api/plugins/:plugin/files), so nothing is fetched per
 *   directory. A plugin of MCP servers alone has no files to browse, and no such section.
 *
 * A plugin that is both shows About, then Files. The footer holds the card's own actions. The
 * README and the files are read from the server the caller names (`machineId`): an Agent on a
 * machine reads its plugin from that machine's library.
 *
 * The header's status mark is the caller's (the Plugins page's status, or an Agent's own): the
 * dialog only places it on the facts line.
 */
import { Fragment, useEffect, useState, type ReactNode } from "react";
import {
  Badge,
  CopyButton,
  FactList,
  FactRow,
  FailureText,
  FileBrowser,
  GlyphAction,
  ICONS,
  MarkdownReader,
  MetaLine,
  Modal,
  ReaderFindBar,
  ReaderTools,
  RuledSection,
  Skeleton,
  useMarkdownReader,
  type Failure,
  type FileBrowserPreview,
  type FileTreeRow,
  type MarkdownReaderState,
  type TreeToggle,
} from "@prismshadow/penguin-ui";
import { S } from "../../lib/strings";
import { linkSegments } from "../../lib/link-segments";
import { baseName } from "../../lib/workspace-tree";
import { useReaderFind } from "../../lib/reader-find";
import { useLocale } from "../../state/locale";
import {
  getLibraryPluginReadme,
  getPluginContents,
  getPluginFiles,
  getPluginReadme,
} from "../../api/endpoints";
import { ApiError } from "../../api/client";
import { SkillTile } from "../skills";
import type { PluginContent, PluginItem } from "@prismshadow/penguin-server/api";
import { PluginMcpSection } from "./plugin-mcp";
import type { ModulePart, PluginRow } from "./plugin-groups";
import {
  PluginTag,
  rowBuiltin,
  rowDetails,
  rowInstalledOnServer,
  rowDescription,
  rowHasDescription,
  rowIcon,
  rowLinked,
  rowTitle,
  rowVersion,
  type PluginDetails,
} from "./plugin-marks";
import { failureOf } from "../../lib/failure";

/** One collapsible group of installable files. */
interface FileGroup {
  id: string;
  label: string;
  /** Paths (the response's keys), SKILL.md first, the rest in name order. */
  paths: string[];
}

/** The preview of one file, whose text the files response already carries. */
function filePreview(path: string, text: string): FileBrowserPreview {
  return {
    path,
    name: baseName(path),
    // Everything a plugin ships is text here — the response is a path-to-content map — so the
    // only question is whether it reads as a document or as source.
    kind: path.endsWith(".md") ? "md" : "text",
    content: text,
  };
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

/** A directory of the tree while it is being built: the files directly in it, and what nests under it. */
interface TreeNode {
  path: string;
  name: string;
  kind: "dir" | "file";
  children: TreeNode[];
}

/**
 * The tree's rows for `groups`: each group is a directory row holding its own files, and a
 * file's remaining path segments nest under it — a skill's `reference/` is a directory of its
 * own rather than a slash inside a name. Order is the group's (SKILL.md leads, the rest by
 * path), with a directory appearing where its first file does. A collapsed directory
 * contributes its row and no children.
 */
export function pluginTreeRows(
  groups: readonly FileGroup[],
  collapsed: ReadonlySet<string>,
): FileTreeRow[] {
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
        // Nothing here is fetched per directory: the whole listing arrived in one response.
        loaded: true,
        empty: node.kind === "dir" && node.children.length === 0,
      });
      if (expanded) walk(node.children, depth + 1);
    }
  };
  walk(roots, 0);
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

/**
 * The dialog's content under its title: the header, About (the description and the README,
 * or why there is none here), and Files — `files`, the browser — for a plugin that installs
 * any. Rendered without the Modal, so it reads the same wherever it is drawn.
 */
export function PluginDetailSections({
  row,
  head,
  readme,
  files,
  locale,
  afterAbout,
}: {
  row: PluginRow;
  head: PluginDetailHead;
  readme: ReadmeState;
  files: ReactNode;
  locale: "zh" | "en";
  /** A section of the caller's own, between About and what the package ships. */
  afterAbout?: ReactNode;
}) {
  const version = rowVersion(row);
  // The README's reader: its outline and find buttons sit in the section's title row.
  const readmeReader = useMarkdownReader(useReaderFind());
  // Under a display name, the package it names: a server module's specifier line below says
  // the same, so it stands in for this one.
  const packageName =
    row.module === undefined && rowTitle(row, locale) !== row.name
      ? row.library?.package
      : undefined;
  return (
    <>
      <div className="flex items-start gap-3">
        <SkillTile
          icon={rowIcon(row)}
          name={row.name}
          fallback={ICONS.puzzle}
          size={40}
          glyph={22}
        />
        <div className="min-w-0 flex-1">
          {packageName !== undefined && (
            <p className="mb-1 truncate font-mono text-xs text-fg-muted">{packageName}</p>
          )}
          <MetaLine>
            {version !== undefined && <span className="shrink-0 font-mono">v{version}</span>}
            {head.status}
            {head.usedBy !== null && (
              <span className="min-w-0 truncate">{S.plugins.usedByAgents(head.usedBy)}</span>
            )}
          </MetaLine>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <PluginTag>{head.categoryTitle}</PluginTag>
            {rowBuiltin(row) && (
              <PluginTag
                title={
                  row.library !== undefined ? S.plugins.libraryBuiltinHint : S.plugins.builtinHint
                }
              >
                {S.plugins.builtin}
              </PluginTag>
            )}
            {rowInstalledOnServer(row) && (
              <PluginTag title={S.plugins.installedOnServerHint}>
                {S.plugins.installedOnServer}
              </PluginTag>
            )}
            {rowLinked(row) !== null && (
              <PluginTag title={S.plugins.linkedHint(rowLinked(row)!.linkPath)}>
                {S.plugins.linkedTag}
              </PluginTag>
            )}
            {/* The hook points the package answers at: bare point names (`stop`, `user_prompt`) — identifiers, not copy. */}
            {(row.library?.hooks ?? []).map((event) => (
              <Badge key={event} variant="outline">
                {event}
              </Badge>
            ))}
          </div>
          {row.module !== undefined && (
            <div className="mt-2 flex min-w-0 items-center gap-1 text-xs text-fg-muted">
              <span
                className="min-w-0 truncate font-mono"
                data-tooltip={S.pluginRegistry.specifierHint}
                data-tooltip-content="text"
              >
                {row.module.specifier}
              </span>
              <CopyButton
                text={row.module.specifier}
                label={S.pluginRegistry.copySpecifier}
                size="sm"
              />
            </div>
          )}
          {row.module?.shared === true && (
            <PluginTag title={S.plugins.sharedHint}>{S.plugins.sharedTag}</PluginTag>
          )}
          {rowLinked(row) !== null && (
            <div className="mt-2 flex min-w-0 items-center gap-1 text-xs text-fg-muted">
              <span className="shrink-0">{S.plugins.linkedDirectory}</span>
              <span className="min-w-0 truncate font-mono">{rowLinked(row)!.linkPath}</span>
            </div>
          )}
          <PackageDetailsLine details={rowDetails(row)} />
        </div>
      </div>

      <RuledSection
        title={S.plugins.detailDescription}
        level={3}
        className="mt-5"
        actions={
          readme.kind === "text" ? (
            <>
              <ReaderFindBar reader={readmeReader} className="w-56 max-w-[50vw]" />
              <ReaderTools reader={readmeReader} />
            </>
          ) : undefined
        }
      >
        <p
          className={`text-sm leading-relaxed ${rowHasDescription(row, locale) ? "" : "text-fg-muted"}`}
        >
          <LinkedText text={rowDescription(row, locale)} />
        </p>
        {readme.kind === "loading" && <Skeleton className="mt-4 h-24 w-full" />}
        {readme.kind === "text" && <ReadmeReader text={readme.text} reader={readmeReader} />}
        {readme.kind === "after-install" && (
          <p className="mt-2 text-xs text-fg-muted">{S.plugins.readmeAfterInstall}</p>
        )}
      </RuledSection>

      {row.module !== undefined && <PluginContents name={row.module.specifier} />}
      {afterAbout}

      {(row.library?.workbenches?.length ?? 0) > 0 && (
        <RuledSection title={S.plugins.detailWorkbenches} level={3} className="mt-5">
          <FactList>
            {row.library!.workbenches!.map((w) => (
              <FactRow key={w.name} glyph={ICONS.anvil} name={w.name} mono />
            ))}
          </FactList>
        </RuledSection>
      )}
      {row.library !== undefined && row.library.mcpServers.length > 0 && (
        <PluginMcpSection servers={row.library.mcpServers} />
      )}

      {files !== null && (
        <RuledSection title={S.plugins.detailFiles} level={3} className="mt-6">
          {files}
        </RuledSection>
      )}
    </>
  );
}

/**
 * The README in the Markdown reader: its own scroll box, capped so the sections under it stay in
 * reach. Its outline and find (on the user's `find.open` binding) are drawn by the section's
 * title row from the same `reader`.
 */
function ReadmeReader({ text, reader }: { text: string; reader: MarkdownReaderState }) {
  return (
    <MarkdownReader
      reader={reader}
      text={text}
      className="mt-4 max-h-[60vh] overflow-hidden rounded-md border border-line"
    />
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
            className="break-all text-link underline-offset-2 transition-colors duration-150 hover:text-link-hover hover:underline"
          >
            {segment.href}
          </a>
        ),
      )}
    </>
  );
}

/**
 * What the package says of itself, under the header's tags: author · license, then a link each
 * to its homepage and its repository (flat glyph links, opening in a new tab that keeps no handle
 * on this one); nothing at all when it carries none of them. The links sit beside the meta line
 * rather than in it, whose overflow clip would cut their focus ring.
 */
function PackageDetailsLine({ details }: { details: PluginDetails }) {
  const { author, license, homepage, repository } = details;
  const words = author !== undefined || license !== undefined;
  const links = homepage !== undefined || repository !== undefined;
  if (!words && !links) return null;
  return (
    <div className="mt-2 flex min-w-0 items-center gap-1.5 text-xs text-fg-muted">
      {words && (
        <MetaLine>
          {author !== undefined && <span className="min-w-0 truncate">{author}</span>}
          {license !== undefined && <span className="shrink-0">{license}</span>}
        </MetaLine>
      )}
      {words && links && (
        <span aria-hidden className="shrink-0">
          ·
        </span>
      )}
      {homepage !== undefined && (
        <GlyphAction href={homepage} glyph={ICONS.globe} label={S.plugins.detailHomepage} />
      )}
      {repository !== undefined && (
        <GlyphAction href={repository} glyph={ICONS.gitBranch} label={S.plugins.detailRepository} />
      )}
    </div>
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
        ? getPluginReadme(specifier).then((res) => res.readme)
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
}: {
  row: PluginRow;
  head: PluginDetailHead;
  /** The card's own actions, as footer buttons; null leaves the dialog without a footer. */
  footer: ReactNode;
  onClose: () => void;
  /** The server whose library the README and the files are read from; null (default) for this server. */
  machineId?: string | null;
  /** A section of the caller's own, between About and what the package ships. */
  afterAbout?: ReactNode;
}) {
  const { locale } = useLocale();
  const readme = usePluginReadme(row, machineId);
  return (
    <Modal
      open
      title={rowTitle(row, locale)}
      onClose={onClose}
      widthClass="sm:max-w-4xl"
      {...(footer !== null ? { footer } : {})}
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
      />
    </Modal>
  );
}

/**
 * The browser over what a library plugin installs, read from the library of the server
 * `machineId` names: tree left, preview right (stacked on narrow screens) — the same one the
 * Benchmark case dialog draws. SKILL.md shows its body, with the frontmatter the header already
 * states dropped.
 */
function PluginFiles({ plugin, machineId }: { plugin: PluginItem; machineId: string | null }) {
  const [files, setFiles] = useState<Record<string, string> | null>(null);
  const [error, setError] = useState<Failure | null>(null);
  /** Collapsed directories: every one starts open, so the whole plugin is in view at once. */
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [selected, setSelected] = useState<string | null>(null);
  /** The directory whose subtree the tree should animate — the one just clicked. */
  const [toggled, setToggled] = useState<TreeToggle | null>(null);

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
  const rows = pluginTreeRows(groups, collapsed);
  // The first file of the first group opens on arrival (the benchmark browser's readme
  // auto-preview), so the pane is never empty while there is something to read.
  const current = selected ?? groups[0]?.paths[0] ?? null;
  const text = current !== null && files !== null ? files[current] : undefined;
  const preview = current !== null && text !== undefined ? filePreview(current, text) : null;

  const readerFind = useReaderFind();

  const toggleDir = (dir: string): void => {
    const open = collapsed.has(dir);
    // The serial makes toggling the same directory again a new event for the tree to animate.
    setToggled((last) => ({ dir, open, serial: (last?.serial ?? 0) + 1 }));
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (open) next.delete(dir);
      else next.add(dir);
      return next;
    });
  };

  return (
    <FileBrowser
      rows={rows}
      treeLabel={S.files.treeLabel}
      selectedPath={current}
      toggled={toggled}
      treeLoading={files === null}
      treeError={error === null ? null : <FailureText failure={error} />}
      headerFallback={plugin.name}
      preview={preview}
      emptyPreview={error?.text ?? S.common.none}
      emptyDirLabel={S.files.empty}
      truncatedLabel={S.files.previewTruncated}
      unsupportedLabel={S.files.previewUnsupported}
      downloadLabel={S.files.download}
      stripFrontmatter
      isFindKey={readerFind.isFindKey}
      findShortcut={readerFind.findShortcut}
      onToggleDir={toggleDir}
      onOpenFile={setSelected}
    />
  );
}

/** Contents are independent of the README and files: a failed lookup hides only this section. */
function PluginContents({ name }: { name: string }) {
  const [contents, setContents] = useState<PluginContent[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    setContents(null);
    getPluginContents(name).then(
      (res) => {
        if (!cancelled) setContents(res.contents);
      },
      () => {},
    );
    return () => {
      cancelled = true;
    };
  }, [name]);
  return contents !== null && contents.length > 0 ? <Contents contents={contents} /> : null;
}

function integrityKey(integrity: string): string | null {
  const b64 = /^sha512-([A-Za-z0-9+/]{86}==)$/.exec(integrity)?.[1];
  if (b64 === undefined) return null;
  const bytes = atob(b64).slice(0, 8);
  return Array.from(bytes, (ch) => ch.charCodeAt(0).toString(16).padStart(2, "0")).join("");
}

function Contents({ contents }: { contents: PluginContent[] }) {
  const mark = (on: boolean) => (on ? S.pluginRegistry.yes : "—");
  return (
    <section className="mt-6 border-t border-gray-200 pt-5 dark:border-gray-800">
      <h2 className="text-sm font-semibold">{S.pluginRegistry.contents}</h2>
      <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
        {S.pluginRegistry.contentsHint}
      </p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="text-gray-400 dark:text-gray-500">
            <tr>
              <th className="py-1 pr-4 font-normal">{S.pluginRegistry.contentVersion}</th>
              <th className="py-1 pr-4 font-normal">{S.pluginRegistry.contentIntegrity}</th>
              <th className="py-1 pr-4 font-normal">{S.pluginRegistry.contentStored}</th>
              <th className="py-1 font-normal">{S.pluginRegistry.contentLinked}</th>
            </tr>
          </thead>
          <tbody className="text-gray-600 dark:text-gray-300">
            {contents.map((c, i) => (
              <tr key={`${c.version}#${c.integrity ?? i}`}>
                <td className="py-1 pr-4 font-mono">{c.version}</td>
                <td className="py-1 pr-4 font-mono">
                  {(c.integrity !== undefined ? integrityKey(c.integrity) : null) ??
                    S.pluginRegistry.contentNoIntegrity}
                </td>
                <td className="py-1 pr-4">{mark(c.stored)}</td>
                <td className="py-1">{mark(c.linked)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
