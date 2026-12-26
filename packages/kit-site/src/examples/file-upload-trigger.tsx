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
