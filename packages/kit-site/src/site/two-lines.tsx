/** A name over a quieter line, beside the avatar of a large menu button. */
export function TwoLines({ title, note }: { title: string; note: string }) {
  return (
    <div className="grid flex-1 text-start text-sm leading-tight">
      <span className="truncate font-medium">{title}</span>
      <span className="text-muted-foreground truncate text-xs">{note}</span>
    </div>
  )
}
