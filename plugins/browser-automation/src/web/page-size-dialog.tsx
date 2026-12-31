/**
 * Custom page size: a width and a height in CSS px for the tab on screen. Apply (or Enter) is live
 * once both fields hold a size the server takes (page-size.ts's bounds); it asks the server and
 * closes once the page took the size, and stays open with the entry when the request fails.
 *
 * Mounted for one opening at a time (the menu renders it only while it is open), so every opening
 * starts from the tab's fixed size, or the common laptop size while it fits the panel.
 */
import { useId, useState, type FormEvent } from "react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  Input,
  Spinner,
} from "@prismshadow/penguin-kit";
import type { Size } from "./geometry";
import { PAGE_SIZE_PRESETS, pageEdge, resizeTab } from "./page-size";
import { S } from "./strings";

export function PageSizeDialog({
  tabId,
  initial,
  onClose,
}: {
  tabId: number;
  /** The tab's fixed size; null while it fits the panel. */
  initial: Size | null;
  onClose: () => void;
}) {
  const id = useId();
  const start = initial ?? PAGE_SIZE_PRESETS[0]!;
  const [width, setWidth] = useState(String(start.width));
  const [height, setHeight] = useState(String(start.height));
  const [saving, setSaving] = useState(false);
  const w = pageEdge(width);
  const h = pageEdge(height);
  const size = w === null || h === null ? null : { width: w, height: h };

  const apply = async (event?: FormEvent) => {
    event?.preventDefault();
    if (saving || size === null) return;
    setSaving(true);
    if (await resizeTab(tabId, size)) onClose();
    else setSaving(false);
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
    >
      <DialogContent className="sm:max-w-sm">
        <form onSubmit={(event) => void apply(event)} className="contents">
          <DialogHeader>
            <DialogTitle>{S.builtinBrowser.customSizeTitle}</DialogTitle>
            <DialogDescription>{S.builtinBrowser.customSizeIntro}</DialogDescription>
          </DialogHeader>
          <FieldGroup className="grid grid-cols-2 gap-3">
            <Field data-invalid={w === null || undefined}>
              <FieldLabel htmlFor={`${id}-w`}>{S.builtinBrowser.sizeWidth}</FieldLabel>
              <Input
                id={`${id}-w`}
                autoFocus
                inputMode="numeric"
                data-testid="builtin-browser-size-width"
                aria-invalid={w === null || undefined}
                aria-describedby={`${id}-hint`}
                value={width}
                disabled={saving}
                onChange={(e) => setWidth(e.target.value)}
                onFocus={(e) => e.target.select()}
              />
            </Field>
            <Field data-invalid={h === null || undefined}>
              <FieldLabel htmlFor={`${id}-h`}>{S.builtinBrowser.sizeHeight}</FieldLabel>
              <Input
                id={`${id}-h`}
                inputMode="numeric"
                data-testid="builtin-browser-size-height"
                aria-invalid={h === null || undefined}
                aria-describedby={`${id}-hint`}
                value={height}
                disabled={saving}
                onChange={(e) => setHeight(e.target.value)}
                onFocus={(e) => e.target.select()}
              />
            </Field>
            {/* One rule for both edges, under the pair. */}
            <FieldDescription id={`${id}-hint`} className="col-span-2">
              {S.builtinBrowser.sizeHint}
            </FieldDescription>
          </FieldGroup>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
              {S.common.cancel}
            </Button>
            <Button type="submit" disabled={saving || size === null}>
              {saving && <Spinner />}
              {S.builtinBrowser.sizeApply}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
