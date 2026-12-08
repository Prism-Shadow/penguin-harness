import * as React from "react"
import { cn, Tabs, TabsContent, TabsList, TabsTrigger, Toaster } from "@prismshadow/penguin-kit"

import { CodeView } from "./code"
import { usePrefs } from "./prefs"
import { loadExample, loadExampleSource } from "./registry"
import { strings } from "./strings"

function useExample(name: string) {
  const [state, setState] = React.useState<{ Comp: React.ComponentType | null; source: string | null } | null>(
    null
  )
  React.useEffect(() => {
    let live = true
    Promise.all([loadExample(name), loadExampleSource(name)]).then(([Comp, source]) => {
      if (live) setState({ Comp, source })
    })
    return () => {
      live = false
    }
  }, [name])
  return state
}

class DemoBoundary extends React.Component<{ name: string; children: React.ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  render() {
    if (this.state.error) {
      return (
        <p className="text-destructive text-sm" data-demo-error={this.props.name}>
          {this.props.name}: {this.state.error.message}
        </p>
      )
    }
    return this.props.children
  }
}

/** Renders one demo alone, used by the preview box and by the bare `/view/:name` route. */
export function ExampleView({ name }: { name: string }) {
  const { lang } = usePrefs()
  const example = useExample(name)
  if (!example) return null
  const { Comp } = example
  if (!Comp) {
    return (
      <p className="text-muted-foreground text-sm" data-demo-missing={name}>
        {strings[lang].pendingDemo}
      </p>
    )
  }
  return (
    <DemoBoundary name={name}>
      <Comp />
    </DemoBoundary>
  )
}

export function ComponentPreview({
  name,
  className,
  previewClassName,
  align = "center",
}: {
  name: string
  className?: string
  previewClassName?: string
  align?: "center" | "start" | "end"
  hideCode?: boolean
  description?: string
}) {
  const { lang } = usePrefs()
  const t = strings[lang]
  const example = useExample(name)

  return (
    <Tabs defaultValue="preview" className={cn("kit-preview my-6 gap-3", className)} data-preview={name}>
      <TabsList variant="line">
        <TabsTrigger value="preview">{t.preview}</TabsTrigger>
        <TabsTrigger value="code">{t.code}</TabsTrigger>
      </TabsList>
      <TabsContent value="preview">
        <div
          className={cn(
            "kit-preview-stage flex min-h-[22rem] w-full justify-center p-6 sm:p-10",
            align === "start" ? "items-start" : align === "end" ? "items-end" : "items-center",
            previewClassName
          )}
        >
          <ExampleView name={name} />
        </div>
      </TabsContent>
      <TabsContent value="code">
        {example?.source ? <CodeView code={example.source} /> : null}
      </TabsContent>
    </Tabs>
  )
}

export function SiteToaster() {
  return <Toaster />
}
