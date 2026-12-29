/** One group of an Agent's memories: a card with its memories as rows and what can be done with it. */
import { useState } from "react";

import type {
  MemoryFileInfo,
  MemoryFolderFile,
  MemoryScopeInfo,
} from "@prismshadow/penguin-library-agent/types";
import {
  Button,
  FileUpload,
  FileUploadOverlay,
  toast,
  useFileUpload,
} from "@prismshadow/penguin-kit";
import { PlusIcon } from "lucide-react";

import { S, formatBytes, useLocale, ReadFailed } from "@prismshadow/penguin-web/internal";
import {
  SettingsBlock,
  SettingsCard,
  SettingsRow,
} from "@prismshadow/penguin-library-setting/web/settings-kit";
import type { MemoryPlace, MemoryThing } from "./memory-actions";
import { memoryDate, memoryDateInFull } from "./memory-date";
import { MemoryRow } from "./memory-parts";
import { memorySentence } from "./memory-text";

/** One scope group as the tab renders it: the overview entry plus its listed files. */
export interface ScopeGroup {
  scope: MemoryScopeInfo;
  files: MemoryFileInfo[];
  /** Files in folders no memory keeps. */
  orphanFiles: MemoryFolderFile[];
  /** Its newest listing failed: the files are the ones listed before, if any. */
  failed?: { cause: unknown };
}

/** The rows of a group that has many, before "show all". */
const FIRST = 6;

export const scopeTitle = (scope: MemoryScopeInfo): string =>
  scope.kind === "user"
    ? S.memory.userScope
    : (scope.workspacePath?.split(/[\\/]/).filter(Boolean).at(-1) ?? scope.scopeKey);

export function MemoryGroup({
  group: { scope, files, orphanFiles, failed },
  place,
  isOwner,
  onAdd,
  onExport,
  onImport,
  onRetry,
  onOpen,
  onOpenFile,
  onEdit,
  onDelete,
}: {
  group: ScopeGroup;
  place: MemoryPlace;
  isOwner: boolean;
  onAdd: () => void;
  onExport: () => void;
  onImport: (file: File) => void;
  onRetry: () => Promise<void>;
  onOpen: (file: MemoryFileInfo) => void;
  /** A file in a folder no memory keeps. */
  onOpenFile: (file: MemoryFolderFile) => void;
  onEdit: (file: MemoryFileInfo) => void;
  onDelete: (thing: MemoryThing) => void;
}) {
  const { locale } = useLocale();
  const title = scopeTitle(scope);
  const none = files.length === 0 && orphanFiles.length === 0;
  const [whole, setWhole] = useState(false);
  const all = whole || files.length <= FIRST;
  const card = (
    <SettingsCard
      title={title}
      action={
        <>
          <Button
            size="sm"
            variant="ghost"
            aria-label={S.memory.exportScopeLabel(title)}
            onClick={onExport}
          >
            {S.memory.exportScope}
          </Button>
          {isOwner && <ImportButton label={S.memory.importScopeLabel(title)} />}
          <Button
            size="sm"
            variant="outline"
            aria-label={S.memory.addScopeLabel(title)}
            onClick={onAdd}
          >
            <PlusIcon data-icon="inline-start" aria-hidden />
            {S.memory.add}
          </Button>
        </>
      }
      {...(scope.workspacePath !== undefined
        ? {
            description: <span className="font-mono break-all">{scope.workspacePath}</span>,
          }
        : {})}
    >
      {failed && (
        <SettingsBlock>
          <ReadFailed
            title={S.readFailed.memoryScope}
            cause={failed.cause}
            context={{ what: "a group of an Agent's memories could not be read" }}
            onRetry={onRetry}
          />
        </SettingsBlock>
      )}
      {none && !failed && (
        <SettingsRow
          label={scope.kind === "user" ? S.memory.emptyUserScope : S.memory.emptyScope}
        />
      )}
      {(all ? files : files.slice(0, FIRST)).map((file) => (
        <MemoryRow
          key={file.name}
          title={memorySentence(file)}
          {...(file.files.length > 0 ? { note: S.memory.fileCount(file.files.length) } : {})}
          date={memoryDate(file, locale)}
          dateInFull={memoryDateInFull(file, locale)}
          onOpen={() => onOpen(file)}
          onEdit={() => onEdit(file)}
          onDelete={() => onDelete({ kind: "topic", place, file })}
        />
      ))}
      {orphanFiles.length > 0 && (
        <SettingsRow label={S.memory.orphanFiles} description={S.memory.orphanFilesHint} />
      )}
      {orphanFiles.map((file) => (
        <MemoryRow
          key={file.path}
          title={file.path}
          note={formatBytes(file.size)}
          date={memoryDate(file, locale)}
          dateInFull={memoryDateInFull(file, locale)}
          onOpen={() => onOpenFile(file)}
          onDelete={() => onDelete({ kind: "file", place, path: file.path })}
        />
      ))}
      {files.length > FIRST && (
        <SettingsBlock>
          <Button
            size="sm"
            variant="ghost"
            aria-expanded={all}
            onClick={() => setWhole((prev) => !prev)}
          >
            {all ? S.agent.home.showFewer : S.agent.home.showAll(files.length)}
          </Button>
        </SettingsBlock>
      )}
    </SettingsCard>
  );
  // The owner may drop an exported zip on the group to import it; its Import browses for one.
  // Either way the import dialog asks what to do with names the group already has.
  return isOwner ? (
    <FileUpload
      accept=".zip,application/zip,.json,application/json"
      value={[]}
      onValueChange={(picked) => {
        const file = picked[0];
        if (file !== undefined) onImport(file);
      }}
      onFileReject={() => toast.error(S.memory.importInvalidFile)}
    >
      {card}
      <FileUploadOverlay variant="frame" title={S.memory.importScopeLabel(title)} />
    </FileUpload>
  ) : (
    card
  );
}

/** A group's Import: browses for an exported file through the FileUpload around the group. */
function ImportButton({ label }: { label: string }) {
  const upload = useFileUpload();
  return (
    <Button size="sm" variant="ghost" aria-label={label} onClick={upload.open}>
      {S.memory.importScope}
    </Button>
  );
}
