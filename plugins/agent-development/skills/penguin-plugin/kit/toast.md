# Toast

A short message about something that just happened, which goes away on its own.

Import from `@prismshadow/penguin-kit`: `Toaster`, `Toast`, `ToastAction`, `ToastClose`, `ToastContent`, `ToastDescription`, `ToastPortal`, `ToastProvider`, `ToastTitle`, `ToastViewport`, `createToastManager`, `toast`, `useToastManager`, `PROGRESS_REVEAL_MS`, `PROGRESS_DONE_STAY_MS`, `startProgress`.

**On an app's page the server has set up `KitProvider`, `TooltipProvider` and `Toaster` already.** Leave them out of yours.

## Props

- **Toaster** `timeout?: number`, `limit?: number`, `toastManager?: ToastManager<any>`, `position?: "bottom-center" | "bottom-left" | "bottom-right" | "top-center" | "top-left" | "top-right"`, `closeButton?: boolean`, `duration?: number`
- **Toast** `toast: ToastRootToastObject<any>`, `swipeDirection?: "down" | "left" | "right" | "up" | ("left" | "right" | "up" | "down")[]`
- **ToastPortal** `container?: HTMLElement | RefObject<HTMLElement | ShadowRoot | null> | ShadowRoot`
- **ToastProvider** `timeout?: number`, `limit?: number`, `toastManager?: ToastManager<any>`
- **ToastViewport** `position?: "bottom-center" | "bottom-left" | "bottom-right" | "top-center" | "top-left" | "top-right"`

## Usage

Mount one `<Toaster />` near the root, inside `KitProvider` so its strings follow the app’s language:

```tsx title="app.tsx"
import { KitProvider, Toaster } from "@prismshadow/penguin-kit"

export function App({ children }: { children: React.ReactNode }) {
  return (
    <KitProvider locale="en">
      {children}
      <Toaster />
    </KitProvider>
  )
}
```

Then call `toast` from anywhere:

```tsx
import { toast } from "@prismshadow/penguin-kit"
```

```tsx
toast.add({
  title: "Session finished",
  description: "Draft release notes for 0.3",
})
```

## How Long It Stays

A toast closes after five seconds. **This differs from shadcn/ui:** an error, and a toast with an action, stays until it is closed. Pass `duration` to change that, such as `10000` for Undo. Pressing the action closes the toast, unless `onClick` calls `event.preventDefault()`.

The same error raised again while it is on screen stays one toast. Close an error yourself once its cause is over: keep the id and call `toast.dismiss(id)`.

## Long Text

**This differs from shadcn/ui.** A title stops at 3 lines and a description at 4. Keep toast text short and put long detail behind an action, such as “Details” opening a dialog.

Pass `finalFocus` to `DialogContent` with a ref to the button that raised the toast. Without it, closing the dialog sends focus to the top of the page, because the toast is gone.

## A whole example

```tsx
import { Button, toast } from "@prismshadow/penguin-kit"

export function ToastDemo() {
  function showToast() {
    const id = toast.add({
      title: "Archived “Audit theme-pack importer”",
      actionProps: {
        children: "Undo",
        onClick() {
          toast.close(id)
        },
      },
    })
  }

  return (
    <Button variant="outline" onClick={showToast}>
      Show toast
    </Button>
  )
}
```
