import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@prismshadow/penguin-kit"

export function ResizableVertical() {
  return (
    <ResizablePanelGroup orientation="vertical">
      <ResizablePanel defaultSize="25%" className="flex items-center justify-center text-sm">
        Header
      </ResizablePanel>
      <ResizableHandle />
      <ResizablePanel defaultSize="75%" className="flex items-center justify-center text-sm">
        Content
      </ResizablePanel>
    </ResizablePanelGroup>
  )
}
