/**
 * A memory, drawn the same wherever it is listed or opened (the Memory panel beside a
 * conversation, the Agent's page): its row goes by the sentence it says, never by its file name;
 * opened, that sentence is the title, the reason and the use stand under it apart, then the files
 * it keeps. Editing and deleting are `useMemoryActions`.
 */
import { type ReactElement, type ReactNode } from "react";
import {
  CodeBlock,
  CodeBlockContent,
  CodeBlockLine,
  DescriptionList,
  DescriptionListDetails,
  DescriptionListItem,
  DescriptionListTerm,
  Heading,
  InsetGroup,
  InsetGroupContent,
  InsetGroupLabel,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
  Markdown,
  MetaLine,
  MetaLineItem,
  useHighlightedCode,
} from "@prismshadow/penguin-kit";
import {
  S,
  ThingMenu,
  deleteEntry,
  editEntry,
  formatBytes,
  type Locale,
} from "@prismshadow/penguin-web/internal";
import type { MemoryFileInfo, MemoryFolderFile } from "../../types";
import { Tip } from "./kit-parts";
import { memoryDate, memoryDateInFull } from "./memory-date";
import { memoryParts, memorySentence } from "./memory-text";

/** A row of a list of memories, for an InsetGroupContent: a press opens it, a right-click has the rest. */
export function MemoryRow({
  title,
  note,
  date,
  dateInFull,
  onOpen,
  onEdit,
  onDelete,
}: {
  /** The memory's sentence (`memorySentence`), or a kept file's path. */
  title: string;
  /** What sets this one apart, on a line of its own: changed in this conversation, keeps files. */
  note?: ReactNode;
  date: string | null;
  /** The date in full, as the hint on it. */
  dateInFull?: string | undefined;
  onOpen: () => void;
  /** Absent for a reader who may not, and for a kept file, which is the Agent's own code. */
  onEdit?: () => void;
  onDelete?: () => void;
}): ReactElement {
  return (
    <ThingMenu
      getItems={() => [
        ...(onEdit ? [editEntry(onEdit, S.memory.edit)] : []),
        ...(onDelete ? [deleteEntry(onDelete, S.memory.delete)] : []),
      ]}
      render={<Item size="sm" render={<button type="button" onClick={onOpen} />} />}
    >
      <ItemContent>
        {/* The sentence is all there is to choose by. */}
        <ItemTitle lines={2}>{title}</ItemTitle>
        {note !== undefined && <ItemDescription>{note}</ItemDescription>}
      </ItemContent>
      {date !== null && (
        <ItemActions beside className="text-xs text-muted-foreground tabular-nums">
          <Tip label={dateInFull}>
            <span>{date}</span>
          </Tip>
        </ItemActions>
      )}
    </ThingMenu>
  );
}

/** An opened memory: everything it says, in reading order. */
export function MemoryDetail({
  memory,
  content,
  facts,
  onOpenFile,
  locale,
  titled = true,
}: {
  memory: Pick<MemoryFileInfo, "name" | "title" | "description" | "files">;
  /** The file as read, frontmatter included. */
  content: string;
  /** Short facts beside its date: whose memory it is. */
  facts: readonly (string | null)[];
  onOpenFile: (file: MemoryFolderFile) => void;
  locale: Locale;
  /** Off where the surface's own title is the sentence (a dialog). */
  titled?: boolean;
}): ReactElement {
  const sentence = memorySentence(memory);
  const parts = memoryParts(content, sentence);
  const labels = { why: S.memory.why, apply: S.memory.howToApply };
  const labelled = parts.flatMap((p) => (p.label === undefined ? [] : [{ ...p, label: p.label }]));
  return (
    <article className="flex flex-col gap-4">
      <header className="flex flex-col gap-1">
        {titled && <Heading level={4}>{sentence}</Heading>}
        <MetaLine className="text-xs text-muted-foreground">
          {[...facts, memory.name]
            .filter((fact) => fact !== null)
            .map((fact) => (
              <MetaLineItem key={fact}>{fact}</MetaLineItem>
            ))}
        </MetaLine>
      </header>
      {parts
        .filter((p) => p.label === undefined)
        .map((p) => (
          <Markdown key={p.text}>{p.text}</Markdown>
        ))}
      {labelled.length > 0 && (
        <DescriptionList orientation="vertical">
          {labelled.map((p, i) => (
            <DescriptionListItem key={i}>
              <DescriptionListTerm>{labels[p.label]}</DescriptionListTerm>
              <DescriptionListDetails>
                <Markdown>{p.text}</Markdown>
              </DescriptionListDetails>
            </DescriptionListItem>
          ))}
        </DescriptionList>
      )}
      {memory.files.length > 0 && (
        <InsetGroup>
          <InsetGroupLabel>{S.memory.keptFiles}</InsetGroupLabel>
          <InsetGroupContent>
            {memory.files.map((file) => (
              <MemoryRow
                key={file.path}
                title={file.path.slice(file.path.indexOf("/") + 1)}
                note={formatBytes(file.size)}
                date={memoryDate(file, locale)}
                dateInFull={memoryDateInFull(file, locale)}
                onOpen={() => onOpenFile(file)}
              />
            ))}
          </InsetGroupContent>
        </InsetGroup>
      )}
    </article>
  );
}

/** A kept file as read-only code: highlighted by its extension, numbered, wrapped. */
export function MemoryFileCode({ path, code }: { path: string; code: string }): ReactElement {
  const base = path.slice(path.lastIndexOf("/") + 1);
  const dot = base.lastIndexOf(".");
  const lines = useHighlightedCode(code, dot >= 0 ? base.slice(dot + 1) : base);
  return (
    <CodeBlock size="sm">
      <CodeBlockContent wrap lineNumbers>
        {lines.map((line, index) => (
          <CodeBlockLine key={index}>{line}</CodeBlockLine>
        ))}
      </CodeBlockContent>
    </CodeBlock>
  );
}
