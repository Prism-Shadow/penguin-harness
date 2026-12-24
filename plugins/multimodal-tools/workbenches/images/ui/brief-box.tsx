/**
 * The message box a picture is described in: the words, the ratio, the reference images and the
 * Project's image model. It is mounted anew for each brief that is opened, with that brief in it.
 */
import { useEffect, useImperativeHandle, useRef, useState } from "react";
import type { Ref } from "react";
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
import { AlertCircleIcon, ImagePlusIcon, TriangleAlertIcon } from "lucide-react";
import { Told, readFile, words } from "./api.js";
import type { ImageModel, Ratio } from "./api.js";
import { S } from "./strings.js";

const RATIOS: readonly Ratio[] = ["1:1", "16:9", "9:16", "4:3", "3:4"];
const TYPES = "image/png,image/jpeg,image/gif,image/webp";
const MAX_REFERENCES = 8;
const MAX_BYTES = 20 * 1024 * 1024;
const MAX_ALL_BYTES = 36 * 1024 * 1024;

/** The box is this form: a button elsewhere on the page can send it. */
export const BRIEF_FORM = "brief";

/** What the box holds. `files` is null while its reference images are the brief's own, unchanged. */
export type Draft = { prompt: string; ratio: Ratio; files: readonly File[] | null };
export type Sent = { prompt: string; ratio: Ratio; files: readonly File[] };
/** Takes one more picture as a reference image, beside those that are there. */
export type References = { add: (url: string) => Promise<void> };

export function BriefBox({
  ref,
  draft,
  onChange,
  given,
  original,
  model,
  takesReferences,
  working,
  onSend,
  onStop,
  onModel,
}: {
  ref: Ref<References>;
  draft: Draft;
  onChange: (changed: Partial<Draft>) => void;
  /** The brief's own reference images, on the server. */
  given: readonly string[];
  /** The brief as it was drawn: while nothing differs from it, a working brief can only be stopped. */
  original: Pick<Draft, "prompt" | "ratio"> | null;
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
  const [restored] = useState(draft.files);
  const [loaded, setLoaded] = useState(restored !== null || given.length === 0);
  // The files of the brief as it was drawn, to tell when a person changed them; null: they had.
  const [drawn, setDrawn] = useState<readonly File[] | null>(restored === null ? [] : null);
  const blocked = model === null || !loaded || draft.prompt.trim() === "";

  return (
    <div className="flex flex-col gap-2">
      {problem !== "" && (
        <Alert variant="destructive">
          <AlertCircleIcon />
          <AlertTitle>{problem}</AlertTitle>
        </Alert>
      )}
      <PromptInput
        id={BRIEF_FORM}
        variant="raised"
        globalDrop
        accept={TYPES}
        maxFiles={MAX_REFERENCES}
        defaultFiles={restored === null ? [] : [...restored]}
        defaultHasText={draft.prompt !== ""}
        onFilesRejected={(files) =>
          setProblem(
            files.some((f) => !TYPES.split(",").includes(f.type))
              ? S.referenceType
              : S.referenceCount,
          )
        }
        // Always false: the box goes on holding the brief whose picture stands over it.
        onSubmit={async ({ text, files }) => {
          if (blocked || sending) return false;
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
            setDrawn(files);
          } catch (error) {
            setProblem(words(error));
          } finally {
            setSending(false);
          }
          return false;
        }}
      >
        <Staged
          ref={ref}
          given={loaded ? [] : given}
          onGiven={(files) => {
            setLoaded(true);
            setDrawn(files);
            if (files.length < given.length) setProblem(S.referenceMissing);
          }}
          drawn={loaded ? drawn : undefined}
          onFiles={(files) => onChange({ files })}
          onProblem={(error) => setProblem(words(error))}
        />
        <PromptInputHeader>
          <PromptInputAttachments />
        </PromptInputHeader>
        <PromptInputBody>
          <PromptInputTextarea
            aria-label={S.prompt}
            placeholder={S.placeholder}
            maxLength={6000}
            value={draft.prompt}
            onChange={(event) => onChange({ prompt: event.target.value })}
          />
        </PromptInputBody>
        <PromptInputFooter>
          {/* Where there is little room the model's name is cut short, never the ratio. */}
          <PromptInputTools className="shrink-0 basis-auto">
            <AddReference allowed={takesReferences} />
            <PromptInputSelect
              items={RATIOS.map((value) => ({ value, label: value }))}
              value={draft.ratio}
              onValueChange={(ratio) => onChange({ ratio: ratio as Ratio })}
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
            <PromptInputButton
              size="sm"
              title={S.model}
              className="min-w-0 shrink"
              onClick={onModel}
            >
              <ModelSelectorLogo provider={model.provider} mark={model.mark} />
              <ModelSelectorName>{model.label}</ModelSelectorName>
            </PromptInputButton>
          )}
          <Submit
            stoppable={working}
            changed={(files) =>
              original === null ||
              draft.prompt.trim() !== original.prompt ||
              draft.ratio !== original.ratio ||
              !same(files, drawn)
            }
            sending={sending}
            blocked={blocked}
            onStop={onStop}
          />
        </PromptInputFooter>
      </PromptInput>
    </div>
  );
}

const same = (files: readonly File[], drawn: readonly File[] | null) =>
  drawn !== null &&
  files.length === drawn.length &&
  files.every((file, index) => file === drawn[index]);

/** The staged files: stages the brief's own, takes one more, and says when a person changed them. */
function Staged({
  ref,
  given,
  onGiven,
  drawn,
  onFiles,
  onProblem,
}: {
  ref: Ref<References>;
  given: readonly string[];
  /** Those of the brief's own that could be read. */
  onGiven: (files: readonly File[]) => void;
  /** The brief's own files; undefined until they are read. */
  drawn: readonly File[] | null | undefined;
  onFiles: (files: readonly File[] | null) => void;
  onProblem: (error: unknown) => void;
}) {
  const { files, addFiles } = usePromptInput();
  const now = useRef({ files, addFiles, onGiven, onFiles, onProblem });
  useEffect(() => {
    now.current = { files, addFiles, onGiven, onFiles, onProblem };
  });
  useImperativeHandle(ref, () => ({
    add: async (url) => {
      try {
        now.current.addFiles([await readFile(url, now.current.files.length)]);
      } catch (error) {
        now.current.onProblem(error);
      }
    },
  }));
  const start = useRef(given);
  useEffect(() => {
    if (start.current.length === 0) return;
    let over = false;
    void Promise.all(
      start.current.map((url, index) => readFile(url, index).catch(() => null)),
    ).then((read) => {
      if (over) return;
      const own = read.filter((file) => file !== null);
      if (own.length) now.current.addFiles(own);
      now.current.onGiven(own);
    });
    return () => {
      over = true;
    };
  }, []);
  useEffect(() => {
    if (drawn === undefined) return;
    const staged = files.map(({ file }) => file);
    now.current.onFiles(same(staged, drawn) ? null : staged);
  }, [files, drawn]);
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
