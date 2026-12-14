"use client"

import * as React from "react"

import { Button, FileUpload, FileUploadTrigger } from "@prismshadow/penguin-kit"
import {
  Field,
  FieldDescription,
  FieldLabel,
} from "@prismshadow/penguin-kit"

import { uploadLimits } from "../blocks/demo-data"

// A native `<input type="file">` draws the browser's own button, in the browser's language.
// FileUploadTrigger opens the same picker from a kit Button, with the file's name beside it.
export function InputFile() {
  const [files, setFiles] = React.useState<File[]>([])
  return (
    <Field>
      <FieldLabel htmlFor="picture">Picture</FieldLabel>
      <FileUpload
        accept="image/png,image/jpeg"
        maxSize={uploadLimits.avatarMb * 1024 * 1024}
        value={files}
        onValueChange={setFiles}
        className="flex-row items-center gap-3"
      >
        <FileUploadTrigger id="picture" render={<Button variant="outline" />}>
          Choose file
        </FileUploadTrigger>
        <span className="min-w-0 truncate text-sm text-muted-foreground">
          {files[0]?.name ?? "No file chosen"}
        </span>
      </FileUpload>
      <FieldDescription>{`PNG or JPG, up to ${uploadLimits.avatarMb} MB`}</FieldDescription>
    </Field>
  )
}
