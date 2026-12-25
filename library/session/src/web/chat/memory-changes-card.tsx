/**
 * Memory-change summary card, rendered right below the file-summary card at the end of a
 * root Task (the same card, the UI package's ChangesCard): one row per memory file the Task
 * changed through the structured file tools — a topic, or a file a topic keeps in its folder,
 * shown by its path right under that topic when both changed — derived by the stream model
 * (TaskStatsItem.memoryChanges — see lib/amsp/memory-changes.ts for what qualifies and what is
 * filtered).
 *
 * Clicking a row opens the Memory side panel directly on that memory's content; the header's
 * "Open memory list" text action opens the panel on its list. The action is words, in the rows'
 * own "View content" hint style: a brain glyph there would only repeat the card's own mark beside
 * it, and say nothing of where it leads. A changed file that was deleted in a later turn is
 * filtered out (deletedKeys) — the row disappears here just as it does from the panel's list;
 * the whole card hides when nothing survives.
 */
import { useEffect, useRef, useState } from "react";
import {
  Button,
  Changes,
  ChangesAction,
  ChangesHeader,
  ChangesItem,
  ChangesItemHint,
  ChangesItemIcon,
  ChangesList,
  ChangesPath,
  ChangesTitle,
} from "@prismshadow/penguin-kit";
import { BrainIcon, FilePlusIcon, FolderIcon, PenLineIcon, UserIcon } from "lucide-react";
import { S, memoryRowKey, orderUnderTopics } from "@prismshadow/penguin-web/internal";
import type { MemoryChangeRow } from "@prismshadow/penguin-web/internal";

import { scopeTitle } from "./memory-view";
import { readRowDisclosure, useSessionUiContext, writeRowDisclosure } from "./session-ui-state";
import { whenOffScreen } from "./when-off-screen";

/** A memory's scope as its mark, named (the person's own, or a Workspace's). */
function ScopeMark({ scope, scopeKey }: { scope: "user" | "workspace"; scopeKey?: string }) {
  const title = scopeTitle(scope, scopeKey);
  return (
    <ChangesItemIcon role="img" aria-label={title}>
      {scope === "user" ? <UserIcon /> : <FolderIcon />}
    </ChangesItemIcon>
  );
}

export function MemoryChangesCard({
  rows,
  deletedKeys,
  onLocateChange,
  onOpenPanel,
  persistKey,
}: {
  rows: MemoryChangeRow[];
  /** Keys (memoryRowKey) of changed files that no longer exist: those rows are filtered out. Absent = the listing hasn't loaded, which must not read as deleted — everything shows. */
  deletedKeys?: ReadonlySet<string>;
  /** Row click: open the Memory panel on this row's content; rows render as plain rows if this isn't wired up. */
  onLocateChange?: (row: MemoryChangeRow) => void;
  /** Header text action: open the Memory panel on its list; the action doesn't render if this isn't wired up. */
  onOpenPanel?: () => void;
  persistKey?: string;
}) {
  const uiCtx = useSessionUiContext();
  const [initialExpanded] = useState(() => readRowDisclosure(uiCtx, persistKey) ?? false);
  const [expanded, setExpanded] = useState(initialExpanded);
  // The rows left out. What a later listing says takes its place once the card is off the screen,
  // so the text around it never moves under the reader.
  const [gone, setGone] = useState(deletedKeys);
  const placeRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!deletedKeys) return;
    const keys = rows.map(memoryRowKey);
    if (keys.every((key) => deletedKeys.has(key) === (gone?.has(key) ?? false))) return;
    return whenOffScreen(placeRef.current, () => setGone(deletedKeys));
  }, [rows, deletedKeys, gone]);
  const alive = orderUnderTopics(gone ? rows.filter((row) => !gone.has(memoryRowKey(row))) : rows);
  if (alive.length === 0) return null;

  return (
    <Changes ref={placeRef} className="my-3">
      <ChangesHeader>
        <BrainIcon />
        <ChangesTitle>{S.chat.memoryChangesTitle(alive.length)}</ChangesTitle>
        {onOpenPanel && (
          <ChangesAction>
            <Button type="button" variant="ghost" size="xs" onClick={onOpenPanel}>
              {S.chat.memoryOpenList}
            </Button>
          </ChangesAction>
        )}
      </ChangesHeader>
      <ChangesList
        foldAt={3}
        defaultOpen={initialExpanded}
        onClickCapture={(e) => {
          if ((e.target as Element | null)?.closest('[data-slot="changes-toggle"]')) {
            const next = !expanded;
            setExpanded(next);
            writeRowDisclosure(uiCtx, persistKey, next);
          }
        }}
      >
        {alive.map((row) => {
          const op = row.op === "write" ? S.chat.memoryOpWrite : S.chat.memoryOpEdit;
          const parts = (
            <>
              <ScopeMark
                scope={row.scope}
                {...(row.scopeKey !== undefined ? { scopeKey: row.scopeKey } : {})}
              />
              <ChangesPath path={row.file} />
              <span
                role="img"
                aria-label={op}
                className="flex shrink-0 text-muted-foreground [&_svg]:size-3.5"
              >
                {row.op === "write" ? <FilePlusIcon /> : <PenLineIcon />}
              </span>
              {onLocateChange && <ChangesItemHint>{S.chat.memoryRowOpen}</ChangesItemHint>}
            </>
          );
          if (!onLocateChange) return <ChangesItem key={memoryRowKey(row)}>{parts}</ChangesItem>;
          // The path's own title gives its full text; the row opens it in the Memory panel.
          return (
            <ChangesItem
              key={memoryRowKey(row)}
              render={<button type="button" onClick={() => onLocateChange(row)} />}
            >
              {parts}
            </ChangesItem>
          );
        })}
      </ChangesList>
    </Changes>
  );
}
