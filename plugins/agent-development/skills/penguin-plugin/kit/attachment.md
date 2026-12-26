# Attachment

A file on a message, during upload and after, with its preview, size and actions.

Import from `@prismshadow/penguin-kit`: `Attachment`, `AttachmentGroup`, `AttachmentMedia`, `AttachmentContent`, `AttachmentProgress`, `AttachmentTitle`, `AttachmentDescription`, `AttachmentActions`, `AttachmentAction`, `AttachmentTrigger`, `attachmentVariants`, `attachmentMediaVariants`.

## Props

- **Attachment** `size?: "default" | "sm" | "xs"`, `orientation?: "horizontal" | "vertical"`, `state?: "done" | "error" | "idle" | "processing" | "uploading"`
- **AttachmentGroup** `showNewest?: boolean`
- **AttachmentMedia** `variant?: "icon" | "image"`
- **AttachmentProgress** `value?: number`, `label: string`
- **AttachmentAction** `focusableWhenDisabled?: boolean`, `variant?: "default" | "destructive" | "field" | "ghost" | "link" | "outline" | "secondary"`, `size?: "default" | "icon" | "icon-lg" | "icon-sm" | "icon-xs" | "lg" | "sm" | "xs"`, `shape?: "cell" | "default" | "pill"`, `align?: "center" | "start"`, `touch?: boolean`, `unchanged?: boolean`, `corner?: boolean`

## Usage

```tsx
import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  AttachmentTitle,
  AttachmentTrigger,
  Dialog,
  DialogContent,
  DialogTrigger,
} from "@prismshadow/penguin-kit"
```

```tsx
<Attachment>
  <AttachmentMedia>
    <FileCodeIcon />
  </AttachmentMedia>
  <AttachmentContent>
    <AttachmentTitle>upload.spec.ts</AttachmentTitle>
    <AttachmentDescription>TypeScript · 2 KB</AttachmentDescription>
  </AttachmentContent>
  <AttachmentActions>
    <AttachmentAction aria-label="Remove upload.spec.ts">
      <XIcon />
    </AttachmentAction>
  </AttachmentActions>
</Attachment>
```

## Composition

Use the following composition to build an attachment:

```text
Attachment
├── AttachmentMedia
├── AttachmentContent
│   ├── AttachmentTitle
│   └── AttachmentDescription
├── AttachmentActions
│   └── AttachmentAction
└── AttachmentTrigger
```

Use `AttachmentGroup` to lay out multiple attachments in a scrollable row:

```text
AttachmentGroup
├── Attachment
└── Attachment
```
