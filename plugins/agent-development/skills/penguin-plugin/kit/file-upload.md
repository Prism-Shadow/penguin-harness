# File Upload

Picks files by browsing or by dropping them, with checks on type, size and count.

Import from `@prismshadow/penguin-kit`: `FileUpload`, `FileUploadDropzone`, `FileUploadOverlay`, `FileUploadTrigger`, `acceptsFile`, `fileUploadOverlayVariants`, `useFileUpload`.

## Props

- **FileUpload** `value?: File[]`, `defaultValue?: File[]`, `onValueChange?: (files: File[]) => void`, `onFileReject?: (file: File, reason: FileRejectReason) => void`, `accept?: string`, `multiple?: boolean`, `maxSize?: number`, `maxFiles?: number`, `disabled?: boolean`, `name?: string`
- **FileUploadOverlay** `variant?: "frame" | "veil"`, `icon?`, `title?`, `description?`, `open?: boolean`

## Usage

```tsx
import { FileUpload, FileUploadDropzone } from "@prismshadow/penguin-kit"
```

```tsx
<FileUpload multiple accept="image/*,.pdf" maxSize={10 * 1024 * 1024} onValueChange={(files) => console.log(files)}>
  <FileUploadDropzone />
</FileUpload>
```

Files that pass `accept`, `maxSize` and `maxFiles` become the value. Refused files go to `onFileReject` with the reason, for a toast or a `FieldError`. Without `multiple`, a new file replaces the old one.

`FileUpload` only picks files; you upload them. Show them with [Attachment](attachment.md). Inside `FileUpload`, `useFileUpload()` returns the files and `open()`, `remove(file)` and `clear()`.

## Composition

```text
FileUpload
├── FileUploadDropzone
├── FileUploadTrigger
└── FileUploadOverlay
```

## A whole example

```tsx
import { UploadIcon } from "lucide-react"

import { Button, FileUpload, FileUploadTrigger } from "@prismshadow/penguin-kit"

export default function FileUploadTriggerDemo() {
  return (
    <FileUpload accept="image/*" onValueChange={(files) => console.log(files)}>
      <FileUploadTrigger render={<Button variant="outline" />}>
        <UploadIcon data-icon="inline-start" />
        Upload avatar
      </FileUploadTrigger>
    </FileUpload>
  )
}
```
