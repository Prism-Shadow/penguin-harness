/** Account shortcuts sit beside suggestions. The editor saves their title and prompt together. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { CheckIcon, PencilIcon, PlusIcon, RefreshCwIcon, Trash2Icon, ZapIcon } from "lucide-react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  Spinner,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { S, api, toastApiError } from "@prismshadow/penguin-web/internal";

import {
  canAddShortcut,
  defaultShortcutTitle,
  normalizeShortcuts,
  removeShortcut,
  upsertShortcut,
  type ShortcutDraft,
  type UserShortcut,
} from "./user-shortcuts";

import {
  ManageButton,
  PromptButton,
  shortPromptTitle,
  type PromptAction,
} from "./prompt-action-row";
import { ShortcutDialog } from "./shortcut-dialog";

export function SavedPrompts({
  exampleText,
  readComposerText,
  onFill,
  renderActions,
  locale,
}: {
  locale: string;
  renderActions?: (actions: PromptAction[], manage?: PromptAction) => ReactNode;
  exampleText?: string | null;
  /** The composer's current text, read at click time — a new shortcut starts from what was typed. */
  readComposerText: () => string;
  /** Hand the saved prompt to the composer. Pins no Skills; see user-shortcuts.ts. */
  onFill: (prompt: string) => void;
}) {
  const [shortcuts, setShortcuts] = useState<UserShortcut[]>([]);
  /** Until the stored list has arrived the body stays blank: the empty state must not flash first. */
  const [loaded, setLoaded] = useState(false);
  const [readFailed, setReadFailed] = useState(false);
  const [readAttempt, setReadAttempt] = useState(0);
  const [managing, setManaging] = useState(false);
  const [draft, setDraft] = useState<ShortcutDraft | null>(null);
  // The dialog stays mounted on the draft it last opened with until its close animation ends;
  // each opening is a new mount (`seq`), so it starts from what it was opened with.
  const [shown, setShown] = useState<{ draft: ShortcutDraft; seq: number } | null>(null);
  if (draft !== null && shown?.draft !== draft) setShown({ draft, seq: (shown?.seq ?? 0) + 1 });
  const [deleting, setDeleting] = useState<UserShortcut | null>(null);

  /**
   * Reads asked and writes landed so far. New chat stays mounted and reads again on return: the
   * list from before a write would be written back whole with the next one.
   */
  const asked = useRef(0);
  useEffect(() => {
    const ask = ++asked.current;
    void api
      .getPrefs()
      .then((res) => {
        if (ask !== asked.current) return;
        setShortcuts(normalizeShortcuts(res.prefs.draftShortcuts));
        setLoaded(true);
      })
      .catch(() => {
        if (ask === asked.current) setReadFailed(true);
      });
    return () => {
      asked.current++;
    };
  }, [readAttempt]);

  const [deletePending, setDeletePending] = useState(false);
  const confirmDelete = async () => {
    if (deleting === null || deletePending) return;
    const next = removeShortcut(shortcuts, deleting.id);
    setDeletePending(true);
    try {
      await api.putPrefs({ draftShortcuts: next });
      asked.current++;
      setShortcuts(next);
      setDeleting(null);
    } catch (error) {
      toastApiError(error);
    } finally {
      setDeletePending(false);
    }
  };

  const startCreate = () => {
    // The high-value path: whatever is already in the composer becomes the body of the new
    // shortcut, with its first line suggested as the name. Both fields stay editable.
    const text = readComposerText().trim();
    setDraft({ id: null, title: defaultShortcutTitle(text), prompt: text });
  };

  /** The dialog's write: resolves with whether it landed; the list changes only once it has. */
  const saveDraft = async (next: ShortcutDraft): Promise<boolean> => {
    const list = upsertShortcut(shortcuts, next);
    try {
      await api.putPrefs({ draftShortcuts: list });
    } catch (e) {
      toastApiError(e);
      return false;
    }
    asked.current++;
    setShortcuts(list);
    setDraft(null);
    return true;
  };

  const actions: PromptAction[] = shortcuts.map((shortcut) => ({
    id: "saved/" + shortcut.id,
    label: shortcut.title,
    preview: shortPromptTitle(shortcut.title, locale),
    hint: shortcut.title,
    slot: "saved-prompt",
    current: shortcut.prompt === exampleText,
    glyph: shortcut.prompt === exampleText ? <CheckIcon /> : <ZapIcon />,
    run: () => onFill(shortcut.prompt),
  }));
  let manage: PromptAction | undefined;
  if (readFailed) {
    manage = {
      id: "retry",
      label: S.chat.shortcuts.retry,
      glyph: <RefreshCwIcon />,
      run: () => {
        setReadFailed(false);
        setReadAttempt((attempt) => attempt + 1);
      },
    };
  } else if (loaded) {
    manage = {
      id: "manage",
      label: shortcuts.length ? S.chat.shortcuts.manage : S.chat.shortcuts.new,
      glyph: shortcuts.length ? <PencilIcon /> : <PlusIcon />,
      run: () => (shortcuts.length ? setManaging(true) : startCreate()),
    };
  }
  return (
    <>
      {renderActions ? (
        renderActions(actions, manage)
      ) : (
        <>
          {actions.map((action) => (
            <PromptButton key={action.id} action={action} />
          ))}
          {manage && <ManageButton action={manage} />}
        </>
      )}
      <Dialog open={managing} onOpenChange={setManaging}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{S.chat.shortcuts.manage}</DialogTitle>
          </DialogHeader>
          <ul className="flex flex-col gap-1">
            {shortcuts.map((shortcut) => (
              <li key={shortcut.id} className="flex items-center gap-2 text-sm">
                <span className="min-w-0 flex-1 wrap-break-word">{shortcut.title}</span>
                <RowAction
                  label={S.common.edit}
                  onClick={() => {
                    setManaging(false);
                    setDraft({ ...shortcut });
                  }}
                >
                  <PencilIcon />
                </RowAction>
                <RowAction
                  label={S.common.delete}
                  onClick={() => {
                    setManaging(false);
                    setDeleting(shortcut);
                  }}
                >
                  <Trash2Icon />
                </RowAction>
              </li>
            ))}
          </ul>
          {canAddShortcut(shortcuts) && (
            <div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setManaging(false);
                  startCreate();
                }}
              >
                <PlusIcon />
                {S.chat.shortcuts.new}
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
      {/* Create and edit share one dialog — the fields and the rules are identical, and only the
          dialog's name says which one is happening. Mounted per opening, so it starts from what
          it was opened with, and kept until its close animation ends. */}
      {shown !== null && (
        <ShortcutDialog
          key={shown.seq}
          open={draft === shown.draft}
          opening={shown.draft}
          onClose={() => setDraft(null)}
          onClosed={() => setShown((current) => (current === shown ? null : current))}
          onSave={saveDraft}
        />
      )}

      <AlertDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open && !deletePending) setDeleting(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{S.chat.shortcuts.deleteTitle}</AlertDialogTitle>
            <AlertDialogDescription>
              {deleting !== null ? S.chat.shortcuts.deleteConfirm(deleting.title) : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletePending}>{S.common.cancel}</AlertDialogCancel>
            {/* Not an AlertDialogAction that closes on press: the row goes only once the write lands. */}
            <Button
              variant="destructive"
              disabled={deletePending}
              onClick={() => void confirmDelete()}
            >
              {deletePending && <Spinner />}
              {S.common.delete}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

/** An icon-only row action in the manage list, named by its tooltip. */
function RowAction({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={<Button variant="ghost" size="icon-sm" aria-label={label} onClick={onClick} />}
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
