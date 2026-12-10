"use client"

import { DownloadIcon, FileTextIcon } from "lucide-react"

import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  AttachmentTitle,
} from "@prismshadow/penguin-kit"
import { Bubble, BubbleContent } from "@prismshadow/penguin-kit"
import { Message, MessageContent } from "@prismshadow/penguin-kit"

import { loginFix } from "../blocks/demo-data"

export function MessageAttachmentDemo() {
  return (
    <div className="flex w-full max-w-sm flex-col gap-8 py-12">
      <Message align="end">
        <MessageContent>
          <Attachment orientation="vertical">
            <AttachmentMedia variant="image">
              <img
                src="/images/login-error.svg"
                alt={`The login page at ${loginFix.widthPx} pixels wide`}
              />
            </AttachmentMedia>
          </Attachment>
          <Bubble>
            <BubbleContent>
              The login page breaks at this width.
            </BubbleContent>
          </Bubble>
        </MessageContent>
      </Message>
      <Message>
        <MessageContent>
          <Bubble variant="muted">
            <BubbleContent>
              Fixed in <code className="font-mono">{loginFix.file}</code>. Here is
              the diff.
            </BubbleContent>
          </Bubble>
          <Attachment>
            <AttachmentMedia>
              <FileTextIcon />
            </AttachmentMedia>
            <AttachmentContent>
              <AttachmentTitle>{loginFix.diff.name}</AttachmentTitle>
              <AttachmentDescription>{`Diff · ${loginFix.diff.kb} KB`}</AttachmentDescription>
            </AttachmentContent>
            <AttachmentActions>
              <AttachmentAction
                type="button"
                title="Download"
                aria-label="Download"
                size="icon-sm"
                variant="secondary"
              >
                <DownloadIcon />
              </AttachmentAction>
            </AttachmentActions>
          </Attachment>
        </MessageContent>
      </Message>
      <Message align="end">
        <MessageContent>
          <Bubble>
            <BubbleContent>Looks right.</BubbleContent>
          </Bubble>
        </MessageContent>
      </Message>
    </div>
  )
}
