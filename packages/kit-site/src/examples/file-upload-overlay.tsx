import { PaperclipIcon } from "lucide-react"

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  FileUpload,
  FileUploadOverlay,
} from "@prismshadow/penguin-kit"

export default function FileUploadOverlayDemo() {
  return (
    <div className="grid w-full max-w-2xl gap-4 sm:grid-cols-2">
      <FileUpload multiple>
        <Card className="h-48">
          <CardHeader>
            <CardTitle>Fix flaky e2e in session list</CardTitle>
            <CardDescription>Why does the session list test fail on CI?</CardDescription>
          </CardHeader>
        </Card>
        <FileUploadOverlay open icon={<PaperclipIcon />} title="Attach to message" description="Images, PDFs and text files" />
      </FileUpload>
      <FileUpload multiple>
        <Card className="h-48">
          <CardHeader>
            <CardTitle>Files</CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground">
            <ul>
              <li>src/</li>
              <li>package.json</li>
              <li>README.md</li>
            </ul>
          </CardContent>
        </Card>
        <FileUploadOverlay open variant="frame" title="Upload to src/" />
      </FileUpload>
    </div>
  )
}
