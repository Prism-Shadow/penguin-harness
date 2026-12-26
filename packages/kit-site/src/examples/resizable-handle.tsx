import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@prismshadow/penguin-kit"

export default function ResizableHandleDemo() {
  return (
    <ResizablePanelGroup orientation="horizontal">
      <ResizablePanel defaultSize="35%" className="flex items-center justify-center text-sm">
        Sidebar
      </ResizablePanel>
      <ResizableHandle withHandle />
      <ResizablePanel defaultSize="65%" className="flex items-center justify-center text-sm">
        Content
      </ResizablePanel>
    </ResizablePanelGroup>
  )
}
