import { PaperclipIcon } from "lucide-react"

import { FileUpload, FileUploadOverlay } from "@prismshadow/penguin-kit"

export default function FileUploadOverlayDemo() {
  return (
    <div className="grid w-full max-w-2xl gap-4 sm:grid-cols-2">
      <FileUpload multiple className="bg-card h-48 rounded-xl border p-4 text-sm">
        <p className="font-medium">Fix flaky e2e in session list</p>
        <p className="text-muted-foreground">Why does the session list test fail on CI?</p>
        <FileUploadOverlay open icon={<PaperclipIcon />} title="Attach to message" description="Images, PDFs and text files" />
      </FileUpload>
      <FileUpload multiple className="bg-card h-48 rounded-xl border p-4 text-sm">
        <p className="font-medium">Files</p>
        <ul className="text-muted-foreground font-mono text-xs leading-6">
          <li>src/</li>
          <li>package.json</li>
          <li>README.md</li>
        </ul>
        <FileUploadOverlay open variant="frame" title="Upload to src/" />
      </FileUpload>
    </div>
  )
}
