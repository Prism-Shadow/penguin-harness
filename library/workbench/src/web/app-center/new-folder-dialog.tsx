/**
 * Making a folder from a dialog — the way to one that needs no drag, from the page header, the
 * grid's empty space, or a tile's "Move to…". It holds a name and the apps to put in the folder:
 *
 * - The name starts as "New folder", selected, so typing replaces it.
 * - The list is every app of the grid in its order, each with its icon and name. An app already
 *   in a folder names that folder; picking it takes it out of there.
 * - Create is live once two apps are picked and the name, trimmed, is 1 to 40 characters. The one
 *   field means Enter creates. The folder is made at the place of the first picked app
 *   (arrangement.ts `groupApps`).
 * - Closing after a change asks before it is thrown away (the settings commit model).
 *
 * The form is mounted only while the dialog is open, so it always starts afresh, with the app it
 * was opened for already picked when it came from a tile's menu.
 */
import { useId, useRef } from "react";
import type { AppCenterShortcut } from "@prismshadow/penguin-library-workbench";
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
  Input,
} from "@prismshadow/penguin-kit";
import { useFormDraft, useGuardedClose } from "@prismshadow/penguin-ui";
import { S } from "@prismshadow/penguin-web/internal";
import { TileIcon } from "./app-tile";
import type { GridApp, GridFolder, GridItem } from "./arrangement";
import { FOLDER_NAME_MAX } from "./folder-name-dialog";

interface Draft {
  name: string;
  /** The picked apps' keys. */
  apps: string[];
}

export function NewFolderDialog({
  picked,
  grid,
  titleOf,
  onCreate,
  onClose,
}: {
  /** The apps picked when it opens; null while the dialog is closed. */
  picked: readonly string[] | null;
  grid: readonly GridItem[];
  titleOf: (shortcut: AppCenterShortcut) => string;
  /** Makes the folder: its trimmed name and the picked apps. */
  onCreate: (name: string, apps: string[]) => void;
  onClose: () => void;
}) {
  return picked === null ? null : (
    <NewFolderForm
      picked={picked}
      grid={grid}
      titleOf={titleOf}
      onCreate={onCreate}
      onClose={onClose}
    />
  );
}

function NewFolderForm({
  picked,
  grid,
  titleOf,
  onCreate,
  onClose,
}: {
  picked: readonly string[];
  grid: readonly GridItem[];
  titleOf: (shortcut: AppCenterShortcut) => string;
  onCreate: (name: string, apps: string[]) => void;
  onClose: () => void;
}) {
  const form = useFormDraft<Draft>(
    { name: S.appCenter.newFolder, apps: [...picked] },
    { normalize: (draft) => ({ name: draft.name.trim(), apps: [...draft.apps].sort() }) },
  );
  const requestClose = useGuardedClose(onClose, form.scope);
  /** The starting name is selected once, when the field first takes focus. */
  const unselected = useRef(true);
  const name = form.draft.name.trim();
  const valid = name !== "" && [...name].length <= FOLDER_NAME_MAX && form.draft.apps.length >= 2;
  /** Every app in the grid's order, with the folder it sits in. */
  const rows = grid.flatMap<{ app: GridApp; folder: GridFolder | null }>((item) =>
    item.type === "app"
      ? [{ app: item, folder: null }]
      : item.apps.map((app) => ({ app, folder: item })),
  );
  const toggle = (id: string, on: boolean) =>
    form.setDraft((draft) => ({
      ...draft,
      apps: on ? [...draft.apps, id] : draft.apps.filter((app) => app !== id),
    }));
  const submit = () => {
    if (!valid) return;
    onCreate(name, form.draft.apps);
    onClose();
  };
  const id = useId();
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) requestClose();
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{S.appCenter.newFolderTitle}</DialogTitle>
        </DialogHeader>
        {/* One field: Enter creates, as Create does. */}
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          className="flex min-h-0 flex-col gap-6"
        >
          <Field>
            <FieldLabel htmlFor={id}>{S.appCenter.folderNameLabel}</FieldLabel>
            <Input
              id={id}
              value={form.draft.name}
              maxLength={FOLDER_NAME_MAX * 2}
              autoFocus
              aria-describedby={`${id}-hint`}
              onFocus={(e) => {
                if (!unselected.current) return;
                unselected.current = false;
                e.currentTarget.select();
              }}
              onChange={(e) => {
                const value = e.target.value;
                form.setDraft((draft) => ({ ...draft, name: value }));
              }}
            />
            <FieldDescription id={`${id}-hint`}>{S.appCenter.folderNameHint}</FieldDescription>
          </Field>
          <FieldSet className="min-w-0">
            <FieldLegend variant="label">{S.appCenter.newFolderApps}</FieldLegend>
            <FieldGroup className="max-h-64 gap-3 overflow-y-auto py-1">
              {rows.map(({ app, folder }) => {
                const title = titleOf(app.shortcut);
                const box = `${id}-${app.id}`;
                return (
                  <Field key={app.id} orientation="horizontal">
                    <Checkbox
                      id={box}
                      checked={form.draft.apps.includes(app.id)}
                      onCheckedChange={(on) => toggle(app.id, on === true)}
                    />
                    <FieldContent className="min-w-0">
                      <FieldLabel htmlFor={box} className="min-w-0 font-normal">
                        <TileIcon shortcut={app.shortcut} title={title} size={20} />
                        <span className="min-w-0 break-words">{title}</span>
                      </FieldLabel>
                      {folder !== null && (
                        <FieldDescription>
                          {S.appCenter.newFolderInFolder(folder.name)}
                        </FieldDescription>
                      )}
                    </FieldContent>
                  </Field>
                );
              })}
            </FieldGroup>
          </FieldSet>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={requestClose}>
              {S.common.cancel}
            </Button>
            <Button type="submit" disabled={!valid}>
              {S.appCenter.newFolderCreate}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
