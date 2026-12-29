# Copy Button

A button that copies text to the clipboard and confirms it in place.

Import from `@prismshadow/penguin-kit`: `CopyButton`, `useCopyToClipboard`, `writeClipboard`.

## Props

- **CopyButton** `variant?: "default" | "destructive" | "field" | "ghost" | "link" | "outline" | "secondary"`, `size?: "default" | "icon" | "icon-lg" | "icon-sm" | "icon-xs" | "lg" | "sm" | "xs"`, `shape?: "cell" | "default" | "pill"`, `align?: "center" | "start"`, `touch?: boolean`, `unchanged?: boolean`, `value: () => string | string`, `timeout?: number`, `onCopy?`, `onCopyError?: (text: string) => void`, `focusableWhenDisabled?: boolean`

## Usage

```tsx
import { CopyButton } from "@prismshadow/penguin-kit"
```

```tsx
<CopyButton value="pnpm add @prismshadow/penguin-kit" />
```

The icon turns into a check once the text is on the clipboard. If the browser refuses, nothing changes and `onCopyError` runs. Screen readers hear “Copied”.

By default it is an icon button named “Copy”. Wrap it in a `Tooltip` that says “Copy”, as the demo does.

For a button with words, give it the words alone: it brings its own icon.
