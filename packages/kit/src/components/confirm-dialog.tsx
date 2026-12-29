"use client"

import * as React from "react"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from "./alert-dialog"
import { Button } from "./button"
import { useKitStrings } from "./kit-provider"
import { Spinner } from "./spinner"

/**
 * One question before a step that has a consequence, and its two answers. It never closes itself on
 * its action: the caller closes it once the step is done, or leaves it open on what went wrong.
 * While `busy` the action shows a spinner, the focus stays on it and nothing closes the dialog.
 */
function ConfirmDialog({
  title,
  description,
  icon,
  confirmLabel,
  cancelLabel,
  variant = "default",
  busy = false,
  confirmDisabled = false,
  secondaryAction,
  onConfirm,
  onClose,
  className,
  children,
  ...props
}: Pick<React.ComponentProps<typeof AlertDialog>, "open" | "onOpenChangeComplete"> & {
  /** The question, naming the thing: "Delete “Release notes”?". */
  title: React.ReactNode
  /** What it leads to, in a sentence. */
  description?: React.ReactNode
  /** A mark before the title. */
  icon?: React.ReactNode
  /** What happens: "Delete", never "OK". */
  confirmLabel: React.ReactNode
  /** Default: "Cancel" in the kit's language. */
  cancelLabel?: React.ReactNode
  /** `destructive` for what can't be undone. */
  variant?: "default" | "destructive"
  busy?: boolean
  confirmDisabled?: boolean
  /** A third answer, between the two: "Keep both". */
  secondaryAction?: { label: React.ReactNode; onClick: () => void }
  onConfirm: () => void
  onClose: () => void
  /** On the dialog's box, for its width. */
  className?: string
  /** What the answer depends on, under the sentence: a list, a checkbox, an error. */
  children?: React.ReactNode
}) {
  const t = useKitStrings()
  return (
    <AlertDialog
      onOpenChange={(open) => {
        if (!open && !busy) onClose()
      }}
      {...props}
    >
      <AlertDialogContent className={className}>
        <AlertDialogHeader>
          {icon ? <AlertDialogMedia>{icon}</AlertDialogMedia> : null}
          <AlertDialogTitle>{title}</AlertDialogTitle>
          {description ? (
            // Blocks can't stand in a paragraph.
            <AlertDialogDescription render={typeof description === "string" ? undefined : <div />}>
              {description}
            </AlertDialogDescription>
          ) : null}
        </AlertDialogHeader>
        {children ? (
          <div className="flex min-w-0 flex-col gap-3 empty:hidden text-sm text-pretty text-muted-foreground">{children}</div>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel render={<Button variant="outline" disabled={busy} focusableWhenDisabled />}>{cancelLabel ?? t.cancel}</AlertDialogCancel>
          {secondaryAction ? (
            <Button variant="outline" disabled={busy} focusableWhenDisabled onClick={secondaryAction.onClick}>
              {secondaryAction.label}
            </Button>
          ) : null}
          <AlertDialogAction
            variant={variant}
            disabled={busy || confirmDisabled}
            focusableWhenDisabled={busy}
            onClick={onConfirm}
          >
            {busy ? <Spinner /> : null}
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export { ConfirmDialog }
