import {
  Attachment,
  AttachmentGroup,
  AttachmentMedia,
  AttachmentProgress,
} from "@prismshadow/penguin-kit"

const src = `${import.meta.env.BASE_URL}images/ice-shelf.svg`

export function AttachmentProgressDemo() {
  return (
    <AttachmentGroup className="w-full max-w-sm">
      <Attachment size="sm" state="uploading" className="p-0">
        <AttachmentMedia variant="image">
          <img src={src} alt="ice-shelf.svg" />
        </AttachmentMedia>
        <AttachmentProgress value={40} label="Uploading, 40%" />
      </Attachment>
      <Attachment size="sm" className="p-0">
        <AttachmentMedia variant="image">
          <img src={src} alt="ice-shelf.svg" />
        </AttachmentMedia>
      </Attachment>
    </AttachmentGroup>
  )
}
