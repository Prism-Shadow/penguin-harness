/**
 * The message box a picture is described in: the words, the ratio, the reference images and the
 * Project's image model. It is mounted anew for each brief that is opened, with that brief in it.
 */
import { useEffect, useRef, useState } from "react";
import {
  Alert,
  AlertAction,
  AlertTitle,
  Button,
  ModelSelectorLogo,
  ModelSelectorName,
  PromptInput,
  PromptInputAttachments,
  PromptInputBody,
  PromptInputButton,
  PromptInputFooter,
  PromptInputHeader,
  PromptInputSelect,
  PromptInputSelectContent,
  PromptInputSelectItem,
  PromptInputSelectTrigger,
  PromptInputSelectValue,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
  usePromptInput,
} from "@prismshadow/penguin-kit";
import { ImagePlusIcon, TriangleAlertIcon } from "lucide-react";
import { Told, readFile, words } from "./api.js";
import type { ImageModel, Ratio } from "./api.js";
import { S } from "./strings.js";

const RATIOS: readonly Ratio[] = ["1:1", "16:9", "9:16", "4:3", "3:4"];
const TYPES = "image/png,image/jpeg,image/gif,image/webp";
const MAX_REFERENCES = 8;
const MAX_BYTES = 20 * 1024 * 1024;
const MAX_ALL_BYTES = 36 * 1024 * 1024;

export type Draft = { prompt: string; ratio: Ratio };
export type Sent = Draft & { files: File[] };

export function BriefBox({
  draft,
  onDraft,
  references,
  original,
  placeholder,
  model,
  takesReferences,
  working,
  onSend,
  onStop,
  onModel,
}: {
  draft: Draft;
  onDraft: (draft: Draft) => void;
  /** Pictures the server has that the box starts with. */
  references: readonly string[];
  /** The brief as it was drawn: while nothing differs from it, a working brief can only be stopped. */
  original: Draft | null;
  placeholder: string;
  /** Null while the Project has none: then nothing can be sent. */
  model: ImageModel | null;
  takesReferences: boolean;
  working: boolean;
  onSend: (brief: Sent) => Promise<void>;
  onStop: () => void;
  onModel: () => void;
}) {
  const [problem, setProblem] = useState("");
  const [sending, setSending] = useState(false);
  const [loaded, setLoaded] = useState(references.length === 0);
  // The files the box started with, to tell them from those a person added.
  const given = useRef(new WeakSet<File>());

  return (
    <div className="flex flex-col gap-2">
      {problem !== "" && (
        <Alert variant="destructive">
          <AlertTitle>{problem}</AlertTitle>
        </Alert>
      )}
      <PromptInput
        variant="raised"
        globalDrop
        accept={TYPES}
        maxFiles={MAX_REFERENCES}
        defaultHasText={draft.prompt !== ""}
        onFilesRejected={(files) =>
          setProblem(
            files.some((f) => !TYPES.split(",").includes(f.type))
              ? S.referenceType
              : S.referenceCount,
          )
        }
        onSubmit={async ({ text, files }) => {
          setProblem("");
          setSending(true);
          try {
            if (files.length > 0 && !takesReferences) throw new Told(S.referenceUnsupported);
            if (
              files.some((f) => f.size > MAX_BYTES) ||
              files.reduce((sum, f) => sum + f.size, 0) > MAX_ALL_BYTES
            )
              throw new Told(S.referenceSize);
            await onSend({ prompt: text.trim(), ratio: draft.ratio, files });
            return true;
          } catch (error) {
            setProblem(words(error));
            // The words and the reference images stay for another try.
            return false;
          } finally {
            setSending(false);
          }
        }}
      >
        <Given
          urls={references}
          given={given.current}
          onDone={(whole) => {
            setLoaded(true);
            if (!whole) setProblem(S.referenceMissing);
          }}
        />
        <PromptInputHeader>
          <PromptInputAttachments />
        </PromptInputHeader>
        <PromptInputBody>
          <PromptInputTextarea
            aria-label={S.prompt}
            placeholder={placeholder}
            maxLength={6000}
            value={draft.prompt}
            onChange={(event) => onDraft({ ...draft, prompt: event.target.value })}
          />
        </PromptInputBody>
        <PromptInputFooter>
          <PromptInputTools>
            <AddReference allowed={takesReferences} />
            <PromptInputSelect
              items={RATIOS.map((value) => ({ value, label: value }))}
              value={draft.ratio}
              onValueChange={(ratio) => onDraft({ ...draft, ratio: ratio as Ratio })}
            >
              <PromptInputSelectTrigger aria-label={S.ratio}>
                <PromptInputSelectValue />
              </PromptInputSelectTrigger>
              <PromptInputSelectContent>
                {RATIOS.map((ratio) => (
                  <PromptInputSelectItem key={ratio} value={ratio}>
                    {ratio} {S.ratios[ratio]}
                  </PromptInputSelectItem>
                ))}
              </PromptInputSelectContent>
            </PromptInputSelect>
          </PromptInputTools>
          {model && (
            <PromptInputButton size="sm" title={S.model} onClick={onModel}>
              <ModelSelectorLogo provider={model.provider}>
                {model.mark && (
                  <svg viewBox="0 0 24 24" fill={model.mark.color ?? "currentColor"}>
                    <path d={model.mark.path} />
                  </svg>
                )}
              </ModelSelectorLogo>
              <ModelSelectorName>{model.label}</ModelSelectorName>
            </PromptInputButton>
          )}
          <Submit
            stoppable={working}
            changed={(files) =>
              original === null ||
              draft.prompt.trim() !== original.prompt ||
              draft.ratio !== original.ratio ||
              files.length !== references.length ||
              files.some((file) => !given.current.has(file))
            }
            sending={sending}
            blocked={model === null || !loaded || draft.prompt.trim() === ""}
            onStop={onStop}
          />
        </PromptInputFooter>
      </PromptInput>
    </div>
  );
}

/** Reads the pictures the box starts with from the server and stages them. */
function Given({
  urls,
  given,
  onDone,
}: {
  urls: readonly string[];
  given: WeakSet<File>;
  onDone: (whole: boolean) => void;
}) {
  const { addFiles } = usePromptInput();
  const add = useRef(addFiles);
  const done = useRef(onDone);
  useEffect(() => {
    add.current = addFiles;
    done.current = onDone;
  });
  const start = useRef(urls);
  useEffect(() => {
    if (start.current.length === 0) return;
    let over = false;
    void Promise.all(
      start.current.map((url, index) => readFile(url, index).catch(() => null)),
    ).then((read) => {
      if (over) return;
      const files = read.filter((file) => file !== null);
      for (const file of files) given.add(file);
      if (files.length) add.current(files);
      done.current(files.length === read.length);
    });
    return () => {
      over = true;
    };
  }, [given]);
  return null;
}

function AddReference({ allowed }: { allowed: boolean }) {
  const { openFileDialog, files } = usePromptInput();
  return (
    <PromptInputButton
      aria-label={S.addReference}
      title={allowed ? S.addReference : S.referenceUnsupported}
      disabled={!allowed || files.length >= MAX_REFERENCES}
      onClick={openFileDialog}
    >
      <ImagePlusIcon />
    </PromptInputButton>
  );
}

/** Sends the brief; while the open one is being drawn and nothing in it differs, stops it. */
function Submit({
  stoppable,
  changed,
  sending,
  blocked,
  onStop,
}: {
  stoppable: boolean;
  changed: (files: File[]) => boolean;
  sending: boolean;
  blocked: boolean;
  onStop: () => void;
}) {
  const { files } = usePromptInput();
  if (stoppable && !changed(files.map(({ file }) => file)))
    return (
      <PromptInputSubmit status="streaming" aria-label={S.stop} title={S.stop} onStop={onStop} />
    );
  return (
    <PromptInputSubmit
      status={sending ? "submitted" : "ready"}
      aria-label={S.generate}
      title={S.generate}
      disabled={blocked || sending}
    />
  );
}

/** What stands over the box while the Project cannot make images: the fact, and the way out. */
export function SetupNotice({ text, label, go }: { text: string; label: string; go: () => void }) {
  return (
    <Alert variant="warning">
      <TriangleAlertIcon />
      <AlertTitle>{text}</AlertTitle>
      <AlertAction>
        <Button size="sm" onClick={go}>
          {label}
        </Button>
      </AlertAction>
    </Alert>
  );
}
