/**
 * Where a plugin comes from, as the install guide says it under the plugin's name (06 「插件库页」
 * 安装导引, 2026-12-09): the kind of source in words and the version, the npm package in its
 * tooltip, and one link — to its repository, else its homepage — when the package or its index
 * entry carries one. Only what the row already holds is said; a source with no link is named
 * without one, and no address is made up.
 *
 * - A link (`penguin plugin link`): the directory it points at.
 * - Built in: the build ships the package.
 * - On the server: an admin installed it (by name, link or zip), so the library holds it.
 * - Not on the server yet: the index that listed it (`listedBy`) — the official market for the
 *   index this release ships with, the build's own index, or another index by its host.
 */
import { Button, Tooltip, TooltipContent, TooltipTrigger } from "@prismshadow/penguin-kit";
import { ExternalLinkIcon } from "lucide-react";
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

/**
 * The guide's source line, one compact row under the plugin's name: the source in words and the
 * version, then one link — the repository, else the homepage — as a small icon that opens outside
 * the app. The npm package rides in the source's tooltip rather than on the line.
 */
export function PluginSourceLine({ source }: { source: PluginSource }) {
  const pkg =
    source.pkg === null
      ? null
      : `${source.pkg}${source.version !== null ? `@${source.version}` : ""}`;
  const link =
    source.repository !== null
      ? { href: source.repository, name: S.plugins.detailRepository }
      : source.homepage !== null
        ? { href: source.homepage, name: S.plugins.detailHomepage }
        : null;
  const where = [source.where, ...(pkg !== null ? [pkg] : [])].join("\n");
  return (
    <p
      className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground"
      data-plugin-source=""
    >
      <Tooltip>
        <TooltipTrigger render={<span className="min-w-0 truncate" aria-description={where} />}>
          {source.where}
        </TooltipTrigger>
        <TooltipContent className="max-w-72 whitespace-pre-line">{where}</TooltipContent>
      </Tooltip>
      {source.version !== null && <span className="shrink-0 font-mono">v{source.version}</span>}
      {link !== null && (
        <Tooltip>
          <TooltipTrigger
            render={
              // A new tab that keeps no handle on this one; the desktop shell opens it outside.
              <Button
                variant="ghost"
                size="icon-xs"
                nativeButton={false}
                aria-label={link.name}
                render={<a href={link.href} target="_blank" rel="noopener noreferrer" />}
              />
            }
          >
            <ExternalLinkIcon />
          </TooltipTrigger>
          <TooltipContent>{link.name}</TooltipContent>
        </Tooltip>
      )}
    </p>
  );
}
