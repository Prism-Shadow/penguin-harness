import { CopyIcon, FileImageIcon, XIcon } from "lucide-react"

import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  AttachmentTitle,
  AttachmentTrigger,
} from "@prismshadow/penguin-kit"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@prismshadow/penguin-kit"

import { uploadStory } from "../blocks/demo-data"

// The upload story (sessions.uploadTest, on This Mac): its spec and the screenshot it left.
const spec = uploadStory.spec.split("/").pop()!
const screenshot = spec.replace(".spec.ts", "-failure.png")

export function AttachmentTriggerDemo() {
  return (
    <div className="mx-auto w-full max-w-sm py-12">
      <Dialog>
        <Attachment className="w-full">
          <AttachmentMedia>
            <FileImageIcon />
          </AttachmentMedia>
          <AttachmentContent>
            <AttachmentTitle>{screenshot}</AttachmentTitle>
            <AttachmentDescription>PNG · 240 KB</AttachmentDescription>
          </AttachmentContent>
          <AttachmentActions>
            <AttachmentAction aria-label="Copy link">
              <CopyIcon />
            </AttachmentAction>
            <AttachmentAction aria-label={`Remove ${screenshot}`}>
              <XIcon />
            </AttachmentAction>
          </AttachmentActions>
          <DialogTrigger
            render={
              <AttachmentTrigger aria-label={`Preview ${screenshot}`} />
            }
          />
        </Attachment>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{screenshot}</DialogTitle>
            <DialogDescription>
              <code className="font-mono text-xs">{spec}</code> failed on This Mac with
              this page on screen.
            </DialogDescription>
          </DialogHeader>
          <img
            src={`${import.meta.env.BASE_URL}images/login-error.svg`}
            alt="The upload page when the test failed"
            className="aspect-video w-full rounded-md border object-cover"
          />
        </DialogContent>
      </Dialog>
    </div>
  )
}
