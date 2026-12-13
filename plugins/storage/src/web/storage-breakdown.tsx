/**
 * The Storage page's two breakdowns (Settings › Storage):
 *
 * - By Project: one row per Project — its name, a thin usage bar by category and its size —
 *   largest first, each a Fold opening onto its Agents in rows of the same shape. On a phone the
 *   name and the size share the first line and the bar takes the second, so a name is never
 *   squeezed by the bar. Every bar in the
 *   section is drawn on one scale, the largest Project's, so the rows compare at a glance. An
 *   admin also gets one muted row for the Projects of other users: how many and their size,
 *   never their names, and nothing to open.
 * - By folder: the data root for an admin, each Project's folder for a member — the path in the
 *   code face on one line, cut in the middle so its last folder always shows (the whole path is in
 *   the DOM and its title, and a copy button takes it), a copy button, the size, and in
 *   the desktop shell's own window a button that shows the folder in the file manager. An admin
 *   also gets a Fold over the data root's top-level entries that are not Projects, largest first.
 */
import { useState } from "react";
import {
  CopyButton,
  Fold,
  FoldContent,
  FoldTrigger,
  Item,
  ItemActions,
  ItemContent,
  ItemGroup,
  Section,
  SectionContent,
  SectionHeader,
  SectionTitle,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  Truncate,
  Button,
  UsageBar,
} from "@prismshadow/penguin-kit";
import { FolderOpenIcon } from "lucide-react";
import type { StorageRevealRequest, StorageServerEntry, StorageUsage } from "../types";
import { categorySegments, formatSize } from "./storage-format";
import { S } from "./strings";

/**
 * A breakdown row's columns. From `sm` up: the name, the bar and the size on one line, the name
 * keeping a floor. Below it: the name and the size on the first line, the bar under them.
 */
const ROW =
  "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 py-1.5 text-sm sm:grid-cols-[minmax(8rem,1fr)_minmax(4rem,12rem)_4.5rem]";
/** The bar's cell: its own line on a phone, the middle column from `sm` up. */
const BAR = "order-last col-span-2 sm:order-none sm:col-span-1";
const SIZE = "text-end tabular-nums";

/** Largest first, then by name, so rows of one size keep their place across reads. */
const bySize = <T extends { bytes: number; name: string }>(a: T, b: T) =>
  b.bytes - a.bytes || a.name.localeCompare(b.name);

export function ProjectBreakdown({ usage }: { usage: StorageUsage }) {
  const projects = [...usage.projects].sort(bySize);
  const others = usage.server?.otherProjects;
  const scale = Math.max(0, ...projects.map((p) => p.bytes));
  return (
    <Section>
      <SectionHeader>
        <SectionTitle render={<h3 />}>{S.storage.byProject}</SectionTitle>
      </SectionHeader>
      <SectionContent className="flex flex-col">
        {projects.length === 0 && (others?.count ?? 0) === 0 && (
          <p className="py-2 text-sm text-muted-foreground">{S.storage.noProjects}</p>
        )}
        {projects.map((project) => {
          const bar = (
            <UsageBar
              items={categorySegments(project.categories)}
              size="sm"
              max={scale}
              label={project.name}
              className={BAR}
            />
          );
          const size = <span className={SIZE}>{formatSize(project.bytes)}</span>;
          if (project.agents.length === 0) {
            return (
              <div key={project.projectId} className={ROW}>
                <Truncate className="min-w-0 ps-6 font-medium">{project.name}</Truncate>
                {bar}
                {size}
              </div>
            );
          }
          return (
            <Fold key={project.projectId}>
              <div className={ROW}>
                <FoldTrigger className="min-w-0 justify-start">
                  <Truncate className="min-w-0">{project.name}</Truncate>
                </FoldTrigger>
                {bar}
                {size}
              </div>
              <FoldContent>
                {[...project.agents].sort(bySize).map((agent) => (
                  <div key={agent.agentId} className={`${ROW} text-muted-foreground`}>
                    <Truncate className="min-w-0 ps-6">{agent.name}</Truncate>
                    <UsageBar
                      items={categorySegments(agent.categories)}
                      size="sm"
                      max={scale}
                      label={agent.name}
                      className={BAR}
                    />
                    <span className={SIZE}>{formatSize(agent.bytes)}</span>
                  </div>
                ))}
              </FoldContent>
            </Fold>
          );
        })}
        {others !== undefined && others.count > 0 && (
          <div className={`${ROW} text-muted-foreground`}>
            <Truncate className="min-w-0 ps-6">{S.storage.otherProjects(others.count)}</Truncate>
            <span aria-hidden className={BAR} />
            <span className={SIZE}>{formatSize(others.bytes)}</span>
          </div>
        )}
      </SectionContent>
    </Section>
  );
}

export function FolderBreakdown({
  usage,
  canReveal,
  onReveal,
}: {
  usage: StorageUsage;
  /** The page is in the desktop shell's own window, whose file manager can show a folder. */
  canReveal: boolean;
  onReveal: (body: StorageRevealRequest) => void;
}) {
  const server = usage.server;
  const folders: { key: string; path: string; bytes: number; reveal: StorageRevealRequest }[] =
    server !== undefined
      ? [{ key: "root", path: server.root, bytes: server.bytes, reveal: {} }]
      : [...usage.projects].sort(bySize).map((project) => ({
          key: project.projectId,
          path: project.path,
          bytes: project.bytes,
          reveal: { projectId: project.projectId },
        }));
  return (
    <Section>
      <SectionHeader>
        <SectionTitle render={<h3 />}>{S.storage.byFolder}</SectionTitle>
      </SectionHeader>
      <SectionContent className="flex flex-col">
        <ItemGroup>
          {folders.map((folder) => (
            <Item key={folder.key} size="xs" className="px-0">
              <ItemContent className="min-w-0">
                <Truncate position="middle" className="min-w-0 font-mono text-sm">
                  {folder.path}
                </Truncate>
              </ItemContent>
              <ItemActions>
                <CopyButton value={folder.path} aria-label={S.storage.copyPath} />
                <span className="w-18 text-end text-sm tabular-nums">
                  {formatSize(folder.bytes)}
                </span>
                {canReveal && (
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label={S.storage.reveal}
                          onClick={() => onReveal(folder.reveal)}
                        />
                      }
                    >
                      <FolderOpenIcon />
                    </TooltipTrigger>
                    <TooltipContent>{S.storage.reveal}</TooltipContent>
                  </Tooltip>
                )}
              </ItemActions>
            </Item>
          ))}
        </ItemGroup>
        {server !== undefined && server.entries.length > 0 && (
          <ServerFiles entries={server.entries} />
        )}
      </SectionContent>
    </Section>
  );
}

/** An admin's fold over the data root's top-level entries that are not Projects. */
function ServerFiles({ entries }: { entries: readonly StorageServerEntry[] }) {
  const sorted = [...entries].sort(bySize);
  return (
    <Fold>
      <FoldTrigger className="self-start">
        {S.storage.serverFiles}
        <span className="text-muted-foreground tabular-nums">{S.storage.count(sorted.length)}</span>
      </FoldTrigger>
      <FoldContent>
        <ul className="flex flex-col">
          {sorted.map((entry) => (
            <li key={entry.name} className="flex min-w-0 items-center gap-3 py-1 ps-6 text-sm">
              <Truncate className="min-w-0 flex-1 font-mono">{entry.name}</Truncate>
              <span className="shrink-0 text-muted-foreground tabular-nums">
                {formatSize(entry.bytes)}
              </span>
            </li>
          ))}
        </ul>
      </FoldContent>
    </Fold>
  );
}
