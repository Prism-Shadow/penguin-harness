import { Link } from "@prismshadow/penguin-kit"

export default function LinkTone() {
  return (
    <p className="max-w-sm text-sm text-muted-foreground">
      The server hit an internal error.{" "}
      <Link tone="destructive" render={<button type="button" />}>
        Report
      </Link>
    </p>
  )
}
