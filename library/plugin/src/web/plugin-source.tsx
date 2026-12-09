/**
 * Where a plugin comes from, as the install guide says it under the plugin's name (06 「插件库页」
 * 安装导引, 2026-12-09): the kind of source in words, the npm package and version, and links to
 * its repository and homepage when the package or its index entry carries them. Only what the
 * row already holds is said; a source with no link is named without one, and no address is made
 * up.
 *
 * - A link (`penguin plugin link`): the directory it points at.
 * - Built in: the build ships the package.
 * - On the server: an admin installed it (by name, link or zip), so the library holds it.
 * - Not on the server yet: the index that listed it (`listedBy`) — the official market for the
 *   index this release ships with, the build's own index, or another index by its host.
 */
import type { ReactNode } from "react";
import { S } from "@prismshadow/penguin-web/internal";
import { OFFICIAL_INDEX_URL } from "./official-index";
import type { PluginRow } from "./plugin-groups";
import { rowBuiltin, rowDetails, rowLinked, rowVersion } from "./plugin-marks";
import { rowPackage } from "./plugin-market";

/** A row's source, as the guide's line says it. */
export interface PluginSource {
  /** The kind of source, in words. */
  where: string;
  /** The npm package and its version, when known. */
  pkg: string | null;
  version: string | null;
  repository: string | null;
  homepage: string | null;
}

/** The host of an index address, for an index that is not the official one; the address when it will not parse. */
function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export function pluginSource(row: PluginRow): PluginSource {
  const words = S.plugins.source;
  const linked = rowLinked(row);
  const listedBy = row.module?.entry?.listedBy;
  const where =
    linked !== null
      ? words.link(linked.linkPath)
      : rowBuiltin(row)
        ? words.builtin
        : row.library?.source === "installed"
          ? words.server
          : listedBy === undefined
            ? words.market
            : listedBy === OFFICIAL_INDEX_URL
              ? words.official
              : listedBy === "builtin"
                ? words.buildIndex
                : words.index(hostOf(listedBy));
  const details = rowDetails(row);
  return {
    where,
    pkg: rowPackage(row) ?? null,
    version: rowVersion(row) ?? null,
    repository: details.repository ?? null,
    homepage: details.homepage ?? null,
  };
}

/** One external link of the line: a new tab that keeps no handle on this one (the shell opens it outside). */
function SourceLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="text-fg-muted underline decoration-line-emphasis underline-offset-2 hover:text-fg"
    >
      {children}
    </a>
  );
}

/** The guide's source line: one compact row under the plugin's name. */
export function PluginSourceLine({ source }: { source: PluginSource }) {
  const words = S.plugins.source;
  return (
    <p
      className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs text-fg-muted"
      data-plugin-source=""
    >
      <span className="shrink-0">{words.label}</span>
      <span className="min-w-0 break-words text-fg">{source.where}</span>
      {source.pkg !== null && (
        <span className="min-w-0 font-mono [overflow-wrap:anywhere]">
          {source.pkg}
          {source.version !== null && `@${source.version}`}
        </span>
      )}
      {source.repository !== null && (
        <SourceLink href={source.repository}>{S.plugins.detailRepository}</SourceLink>
      )}
      {source.homepage !== null && source.homepage !== source.repository && (
        <SourceLink href={source.homepage}>{S.plugins.detailHomepage}</SourceLink>
      )}
    </p>
  );
}
