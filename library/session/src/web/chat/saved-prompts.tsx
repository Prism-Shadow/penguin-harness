/** Account shortcuts sit beside suggestions. The editor saves their title and prompt together. */
import { useEffect, useState, type ReactNode } from "react";
import { ICONS, PlusIcon } from "@prismshadow/penguin-ui";
import { PencilIcon, Trash2Icon } from "@prismshadow/penguin-ui/icons";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogBody,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogTitle,
  ICON_SIZE,
  IconButton,
} from "@prismshadow/penguin-ui/primitives";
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

import { PromptButton, shortPromptTitle, type PromptAction } from "./prompt-action-row";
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
  const [deleting, setDeleting] = useState<UserShortcut | null>(null);

  useEffect(() => {
    let cancelled = false;
    void api
      .getPrefs()
      .then((res) => {
        if (!cancelled) {
          setShortcuts(normalizeShortcuts(res.prefs.draftShortcuts));
          setLoaded(true);
        }
      })
      .catch(() => {
        if (!cancelled) setReadFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [readAttempt]);

  const [deletePending, setDeletePending] = useState(false);
  const confirmDelete = async () => {
    if (deleting === null || deletePending) return;
    const next = removeShortcut(shortcuts, deleting.id);
    setDeletePending(true);
    try {
      await api.putPrefs({ draftShortcuts: next });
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
    glyph: shortcut.prompt === exampleText ? ICONS.check : ICONS.zap,
    run: () => onFill(shortcut.prompt),
  }));
  let manage: PromptAction | undefined;
  if (readFailed) {
    manage = {
      id: "retry",
      label: S.chat.shortcuts.retry,
      glyph: ICONS.refresh,
      run: () => {
        setReadFailed(false);
        setReadAttempt((attempt) => attempt + 1);
      },
    };
  } else if (loaded) {
    manage = {
      id: "manage",
      label: shortcuts.length ? S.chat.shortcuts.manage : S.chat.shortcuts.new,
      glyph: shortcuts.length ? ICONS.pencil : ICONS.plus,
      run: () => (shortcuts.length ? setManaging(true) : startCreate()),
    };
  }
  return (
    <>
      {renderActions
        ? renderActions(actions, manage)
        : [...actions, ...(manage ? [manage] : [])].map((action) => (
            <PromptButton key={action.id} action={action} />
          ))}
      <Dialog open={managing} onClose={() => setManaging(false)}>
        <DialogContent widthClass="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{S.chat.shortcuts.manage}</DialogTitle>
          </DialogHeader>
          <DialogBody>
            <ul>
              {shortcuts.map((shortcut) => (
                <li key={shortcut.id} className="flex items-center gap-2 py-1">
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{shortcut.title}</span>
                  <IconButton
                    label={S.common.edit}
                    variant="ghost"
                    onClick={() => {
                      setManaging(false);
                      setDraft({ ...shortcut });
                    }}
                  >
                    <PencilIcon size={ICON_SIZE.rowLead} />
                  </IconButton>
                  <IconButton
                    label={S.common.delete}
                    variant="ghost"
                    onClick={() => {
                      setManaging(false);
                      setDeleting(shortcut);
                    }}
                  >
                    <Trash2Icon size={ICON_SIZE.rowLead} />
                  </IconButton>
                </li>
              ))}
            </ul>
            {canAddShortcut(shortcuts) && (
              <Button
                className="mt-2"
                size="sm"
                leading={<PlusIcon size={ICON_SIZE.inlineGlyph} />}
                onClick={() => {
                  setManaging(false);
                  startCreate();
                }}
              >
                {S.chat.shortcuts.new}
              </Button>
            )}
          </DialogBody>
        </DialogContent>
      </Dialog>
      {/* Create and edit share one dialog — the fields and the rules are identical, and only the
          dialog's name says which one is happening (the same Dialog + Input idiom as the sidebar's
          rename dialogs). Mounted per opening, so it starts from what it was opened with. */}
      {draft !== null && (
        <ShortcutDialog opening={draft} onClose={() => setDraft(null)} onSave={saveDraft} />
      )}

      <AlertDialog
        open={deleting !== null}
        onClose={() => {
          if (!deletePending) setDeleting(null);
        }}
      >
        <AlertDialogContent title={S.chat.shortcuts.deleteTitle}>
          <AlertDialogBody>
            <p className="text-sm text-fg-muted">
              {deleting !== null ? S.chat.shortcuts.deleteConfirm(deleting.title) : ""}
            </p>
          </AlertDialogBody>
          <AlertDialogFooter>
            <AlertDialogCancel
              onClick={() => {
                if (!deletePending) setDeleting(null);
              }}
              disabled={deletePending}
            >
              {S.common.cancel}
            </AlertDialogCancel>
            <AlertDialogAction onClick={() => void confirmDelete()} disabled={deletePending}>
              {S.common.delete}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
