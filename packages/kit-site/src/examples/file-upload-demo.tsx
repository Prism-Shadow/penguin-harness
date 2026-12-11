"use client"

import * as React from "react"
import { FileTextIcon, XIcon } from "lucide-react"

import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  AttachmentTitle,
  FileUpload,
  FileUploadDropzone,
  toast,
} from "@prismshadow/penguin-kit"

import { uploadLimits } from "../blocks/demo-data"

function size(bytes: number) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

export default function FileUploadDemo() {
  const [files, setFiles] = React.useState<File[]>([])
  return (
    <FileUpload
      multiple
      maxFiles={uploadLimits.files}
      maxSize={uploadLimits.mb * 1024 * 1024}
      value={files}
      onValueChange={setFiles}
      onFileReject={(file, reason) =>
        toast.error(`${file.name} was not added`, {
          description: reason === "size" ? `Files can be up to ${uploadLimits.mb} MB.` : `You can add up to ${uploadLimits.files} files.`,
        })
      }
      className="w-full max-w-md gap-3"
    >
      <FileUploadDropzone />
      {files.length > 0 ? (
        <div className="flex flex-col gap-2">
          {files.map((file) => (
            <Attachment key={file.name + file.lastModified} size="sm">
              <AttachmentMedia>
                <FileTextIcon />
              </AttachmentMedia>
              <AttachmentContent>
                <AttachmentTitle>{file.name}</AttachmentTitle>
                <AttachmentDescription>{size(file.size)}</AttachmentDescription>
              </AttachmentContent>
              <AttachmentActions>
                <AttachmentAction aria-label={`Remove ${file.name}`} onClick={() => setFiles(files.filter((f) => f !== file))}>
                  <XIcon />
                </AttachmentAction>
              </AttachmentActions>
            </Attachment>
          ))}
        </div>
      ) : null}
    </FileUpload>
  )
}
