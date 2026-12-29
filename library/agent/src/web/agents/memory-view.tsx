/** A memory in full, or a file one keeps as code, each with what can be done with it. */

import type {
  MemoryFileInfo,
  MemoryFolderFile,
  MemoryScopeInfo,
} from "@prismshadow/penguin-library-agent/types";
import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@prismshadow/penguin-kit";
import { ArrowLeftIcon } from "lucide-react";

import { S, useLocale } from "@prismshadow/penguin-web/internal";
import type { MemoryPlace, MemoryThing } from "./memory-actions";
import { memoryDate } from "./memory-date";
import { MemoryDetail, MemoryFileCode } from "./memory-parts";
import { memorySentence } from "./memory-text";
import { scopeTitle } from "./memory-group";

/** What the dialog shows: a memory, or a file one keeps (`topic` null for a folder no memory keeps). */
export type Opened = { scope: MemoryScopeInfo; content: string } & (
  | { kind: "topic"; file: MemoryFileInfo }
  | { kind: "file"; file: MemoryFolderFile; topic: MemoryFileInfo | null }
);

/** As tall as what it shows; a long memory or file scrolls under its title and buttons. */
export function MemoryView({
  open,
  onOpenChange,
  viewing,
  memoryDir,
  placeOf,
  onOpen,
  onOpenFile,
  onEdit,
  onDelete,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  viewing: Opened | null;
  memoryDir: string;
  placeOf: (scope: MemoryScopeInfo) => MemoryPlace;
  onOpen: (scope: MemoryScopeInfo, file: MemoryFileInfo) => void;
  onOpenFile: (scope: MemoryScopeInfo, file: MemoryFolderFile, topic: MemoryFileInfo) => void;
  onEdit: (scope: MemoryScopeInfo, file: MemoryFileInfo) => void;
  onDelete: (thing: MemoryThing) => void;
}) {
  const { locale } = useLocale();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={viewing?.kind === "file" ? "sm:max-w-2xl" : "sm:max-w-lg"}>
        <DialogHeader>
          <DialogTitle className="wrap-break-word">
            {viewing === null
              ? ""
              : viewing.kind === "topic"
                ? memorySentence(viewing.file)
                : viewing.file.path}
          </DialogTitle>
        </DialogHeader>
        {viewing && (
          <DialogBody className="flex flex-col gap-3">
            {viewing.kind === "topic" ? (
              <MemoryDetail
                titled={false}
                memory={viewing.file}
                content={viewing.content}
                facts={[scopeTitle(viewing.scope), memoryDate(viewing.file, locale)]}
                locale={locale}
                onOpenFile={(file) => onOpenFile(viewing.scope, file, viewing.file)}
              />
            ) : (
              <>
                <p className="font-mono text-xs break-all text-muted-foreground">
                  {`${memoryDir}/${viewing.scope.scopeKey}/${viewing.file.path}`}
                </p>
                <MemoryFileCode path={viewing.file.path} code={viewing.content} />
              </>
            )}
          </DialogBody>
        )}
        {viewing && (
          <DialogFooter>
            <Button
              variant="destructive"
              className="sm:me-auto"
              onClick={() =>
                onDelete(
                  viewing.kind === "topic"
                    ? { kind: "topic", place: placeOf(viewing.scope), file: viewing.file }
                    : { kind: "file", place: placeOf(viewing.scope), path: viewing.file.path },
                )
              }
            >
              {S.memory.delete}
            </Button>
            {viewing.kind === "topic" ? (
              <Button variant="outline" onClick={() => onEdit(viewing.scope, viewing.file)}>
                {S.memory.edit}
              </Button>
            ) : (
              viewing.topic && (
                <Button
                  variant="outline"
                  onClick={() => viewing.topic && onOpen(viewing.scope, viewing.topic)}
                >
                  <ArrowLeftIcon data-icon="inline-start" aria-hidden />
                  {S.memory.backToMemory(memorySentence(viewing.topic))}
                </Button>
              )
            )}
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
