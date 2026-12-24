import { DocumentFrame } from "@prismshadow/penguin-kit"

const page = `<!doctype html><html lang="en"><title>Release report</title><body style="font:16px system-ui;margin:2rem"><h1>Release report</h1><p>42 changes, 3 of them breaking.</p></body></html>`

export function DocumentFrameDemo() {
  return <DocumentFrame variant="page" srcDoc={page} title="report.html" sandbox="" className="max-w-lg" />
}
