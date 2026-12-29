import { type FormEvent, type ReactNode, useEffect, useId, useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
  Input,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
} from "@prismshadow/penguin-kit";
import { getJson } from "./api.js";
import { type OpenDeck, createDeck, page, removeDeck, renameDeck, restore } from "./deck.js";
import { answerConfirm, useConfirm } from "./models.js";
import { SlidePicture } from "./slide-picture.js";
import { blankDeck } from "./starters.js";
import type { Starter } from "./start-page.js";
import { S, locale } from "./strings.js";
import { deckTemplates, templateDeck } from "./templates.js";
import type { DeckRow, Version } from "./types.js";

/** A dialog that saves one thing: it stays open, with why, when that fails. */
function FormDialog({
  title,
  action,
  onSave,
  onClose,
  children,
  id,
}: {
  title: string;
  action: string;
  /** Answers what went wrong, or nothing. */
  onSave: () => Promise<string | void>;
  onClose: () => void;
  children: (state: { busy: boolean; error: string }) => ReactNode;
  id: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    const problem = await onSave();
    if (!problem) return onClose();
    setBusy(false);
    setError(problem);
  }
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent>
        <form id={id} className="contents" onSubmit={(event) => void submit(event)}>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
          </DialogHeader>
          <FieldGroup>{children({ busy, error })}</FieldGroup>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" disabled={busy} />}>
              {S.cancel}
            </DialogClose>
            <Button type="submit" disabled={busy}>
              {busy && <Spinner />}
              {action}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function CreateDialog({ from, onClose }: { from: Starter; onClose: () => void }) {
  const layouts = [
    { id: "blank" as const, label: S.blankDeck, title: "" },
    ...deckTemplates(locale),
  ];
  const titleOf = (id: Starter) => layouts.find((one) => one.id === id)?.title || S.untitled;
  const [layout, setLayout] = useState<Starter>(from);
  const [name, setName] = useState(titleOf(from));
  const [index, setIndex] = useState(0);
  const fields = useId();
  const title = name.trim() || titleOf(layout);
  const doc = layout === "blank" ? blankDeck(title) : templateDeck(locale, layout, title);
  return (
    <FormDialog
      id="create-form"
      title={S.newTitle}
      action={S.create}
      onClose={onClose}
      onSave={() => createDeck(title, doc).catch(() => S.createFailed)}
    >
      {({ busy, error }) => (
        <>
          <Field>
            <FieldLabel htmlFor="create-name">{S.deckName}</FieldLabel>
            <Input
              id="create-name"
              value={name}
              maxLength={160}
              disabled={busy}
              onFocus={(event) => event.target.select()}
              onChange={(event) => setName(event.target.value)}
            />
            <FieldError>{error}</FieldError>
          </Field>
          <Field>
            <FieldLabel htmlFor={fields}>{S.layout}</FieldLabel>
            <Select
              items={layouts.map(({ id, label }) => ({ value: id, label }))}
              value={layout}
              disabled={busy}
              onValueChange={(next) => {
                if (next === null) return;
                // A name of the person's own stays; the layout's own goes with it.
                if (!name.trim() || name === titleOf(layout)) setName(titleOf(next));
                setLayout(next);
                setIndex(0);
              }}
            >
              <SelectTrigger id={fields}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {layouts.map(({ id, label }) => (
                  <SelectItem key={id} value={id}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <div id="preview-sheet" className="flex flex-col gap-2">
            <SlidePicture cover={{ size: doc.size, theme: doc.theme, slide: doc.slides[index]! }} />
            {doc.slides.length > 1 && (
              <div className="flex items-center gap-1">
                <span className="flex-1 text-muted-foreground tabular-nums">
                  {S.contextSlide(index + 1, doc.slides.length)}
                </span>
                <Button
                  id="preview-prev"
                  size="sm"
                  variant="ghost"
                  disabled={index === 0}
                  onClick={() => setIndex(index - 1)}
                >
                  {S.previousSlide}
                </Button>
                <Button
                  id="preview-next"
                  size="sm"
                  variant="ghost"
                  disabled={index === doc.slides.length - 1}
                  onClick={() => setIndex(index + 1)}
                >
                  {S.nextSlide}
                </Button>
              </div>
            )}
          </div>
        </>
      )}
    </FormDialog>
  );
}

export function RenameDialog({ deck, onClose }: { deck: DeckRow; onClose: () => void }) {
  const [name, setName] = useState(deck.title);
  return (
    <FormDialog
      id="rename-form"
      title={S.renameTitle}
      action={S.saveName}
      onClose={onClose}
      onSave={async () => {
        const title = name.trim();
        if (!title || title === deck.title) return;
        try {
          await renameDeck(deck, title);
        } catch (error) {
          return (error as { status?: number }).status === 409 ? S.renameConflict : S.renameFailed;
        }
      }}
    >
      {({ busy, error }) => (
        <Field>
          <FieldLabel htmlFor="rename-title">{S.deckName}</FieldLabel>
          <Input
            id="rename-title"
            value={name}
            maxLength={160}
            disabled={busy}
            onFocus={(event) => event.target.select()}
            onChange={(event) => setName(event.target.value)}
          />
          <FieldError>{error}</FieldError>
        </Field>
      )}
    </FormDialog>
  );
}

export function RemoveDialog({ deck, onClose }: { deck: DeckRow; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function remove() {
    setBusy(true);
    setError("");
    try {
      await removeDeck(deck.id);
      onClose();
    } catch {
      setError(S.removeFailed);
      setBusy(false);
    }
  }
  return (
    <AlertDialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{S.removeTitle(deck.title)}</AlertDialogTitle>
          <AlertDialogDescription>{S.removeBody}</AlertDialogDescription>
        </AlertDialogHeader>
        <FieldError>{error}</FieldError>
        <AlertDialogFooter>
          <AlertDialogCancel variant="outline" disabled={busy}>
            {S.cancel}
          </AlertDialogCancel>
          <AlertDialogAction variant="destructive" disabled={busy} onClick={() => void remove()}>
            {busy && <Spinner />}
            {S.removeDeck}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

const when = new Intl.DateTimeFormat(locale === "zh" ? "zh-CN" : "en", {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export function HistoryDialog({ deck, onClose }: { deck: OpenDeck; onClose: () => void }) {
  const [versions, setVersions] = useState<Version[] | "loading" | "failed">("loading");
  useEffect(() => {
    getJson<{ versions: Version[] }>(`/decks/${deck.id}/history`).then(
      (result) => setVersions(result.versions),
      () => setVersions("failed"),
    );
  }, [deck.id]);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{S.history}</DialogTitle>
        </DialogHeader>
        <DialogBody>
          {versions === "loading" ? (
            <p className="flex items-center gap-2 text-muted-foreground">
              <Spinner />
              {S.historyLoading}
            </p>
          ) : versions === "failed" || versions.length === 0 ? (
            <p className="text-muted-foreground">
              {versions === "failed" ? S.historyFailed : S.historyEmpty}
            </p>
          ) : (
            <ItemGroup id="history-menu">
              {versions.map((version) => (
                <Item key={version.name} size="sm" className="px-0">
                  <ItemContent>
                    <ItemTitle>{S.versionBy[version.by]}</ItemTitle>
                    <ItemDescription>{when.format(version.at)}</ItemDescription>
                  </ItemContent>
                  <ItemActions>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        onClose();
                        void restore(deck, version.name);
                      }}
                    >
                      {S.restoreVersion}
                    </Button>
                  </ItemActions>
                </Item>
              ))}
            </ItemGroup>
          )}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

/** A model or a thinking level that costs something: asked before it is taken. */
export function ChoiceDialog() {
  const confirm = useConfirm();
  if (!confirm) return null;
  return (
    <AlertDialog open onOpenChange={(open) => !open && answerConfirm(false)}>
      <AlertDialogContent id="choice-confirm">
        <AlertDialogHeader>
          <AlertDialogTitle>{confirm.title}</AlertDialogTitle>
          <AlertDialogDescription>{confirm.text}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel variant="outline">{S.choiceCancel}</AlertDialogCancel>
          <AlertDialogAction onClick={() => answerConfirm(true)}>{S.choiceApply}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Before the edits to a deck whose file was removed are given up. */
export function LeaveDialog() {
  const answer = page.use((s) => s.leaving);
  if (!answer) return null;
  return (
    <AlertDialog open onOpenChange={(open) => !open && answer(null)}>
      <AlertDialogContent id="leave-confirm">
        <AlertDialogHeader>
          <AlertDialogTitle>{S.leaveTitle}</AlertDialogTitle>
          <AlertDialogDescription>{S.leaveBody}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel variant="outline">{S.cancel}</AlertDialogCancel>
          <AlertDialogAction variant="outline" onClick={() => answer("drop")}>
            {S.leaveDrop}
          </AlertDialogAction>
          <AlertDialogAction onClick={() => answer("keep")}>{S.leaveKeep}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
