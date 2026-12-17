import { FileCodeIcon } from "lucide-react"

import {
  Attachment,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  AttachmentTitle,
} from "@prismshadow/penguin-kit"

import { uploadStory } from "../blocks/demo-data"

// The upload story's spec, by name.
const spec = uploadStory.spec.split("/").pop()!

export function AttachmentSizes() {
  return (
    <div className="mx-auto flex w-full max-w-sm flex-col gap-3 py-12">
      <Attachment size="default" className="w-full">
        <AttachmentMedia>
          <FileCodeIcon />
        </AttachmentMedia>
        <AttachmentContent>
          <AttachmentTitle>{spec}</AttachmentTitle>
          <AttachmentDescription>TypeScript · 2 KB</AttachmentDescription>
        </AttachmentContent>
      </Attachment>
      <Attachment size="sm" className="w-full">
        <AttachmentMedia>
          <FileCodeIcon />
        </AttachmentMedia>
        <AttachmentContent>
          <AttachmentTitle>{spec}</AttachmentTitle>
          <AttachmentDescription>TypeScript · 2 KB</AttachmentDescription>
        </AttachmentContent>
      </Attachment>
      <Attachment size="xs" className="w-full">
        <AttachmentMedia>
          <FileCodeIcon />
        </AttachmentMedia>
        <AttachmentContent>
          <AttachmentTitle>{spec}</AttachmentTitle>
        </AttachmentContent>
      </Attachment>
    </div>
  )
}
