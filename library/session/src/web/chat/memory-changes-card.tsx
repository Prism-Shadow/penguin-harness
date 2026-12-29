/**
 * The memories that a Task changed through the file tools, under its files. A press opens one in
 * the Memory panel. One that was deleted since is left out.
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
  Icon,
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
              <Icon
                icon={row.op === "write" ? FilePlusIcon : PenLineIcon}
                size="sm"
                aria-label={op}
                className="text-muted-foreground"
              />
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
