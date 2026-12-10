import { Button } from "@prismshadow/penguin-kit"
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@prismshadow/penguin-kit"

export function CardEdgeToEdge() {
  return (
    <Card className="mx-auto w-full max-w-sm">
      <CardHeader>
        <CardTitle>Run this plan?</CardTitle>
      </CardHeader>
      <CardContent className="-mb-(--card-spacing)">
        <div
          tabIndex={0}
          role="region"
          aria-label="Plan"
          className="-mx-(--card-spacing) max-h-72 scroll-fade-y [--scroll-fade-size:--spacing(8)] sm:max-h-48 space-y-4 overflow-y-auto border-t bg-muted/50 px-(--card-spacing) py-4 text-sm leading-relaxed"
        >
          <p>
            1. Reproduce the failure: run the upload test 20 times on
            build-box-02.
          </p>
          <p>
            2. Wait for the file input to attach before clicking Upload.
          </p>
          <p>
            3. Run the full test suite and compare the timings with main.
          </p>
          <p>
            4. Open a PR with the fix and the test results. Nothing is merged
            without your review.
          </p>
        </div>
      </CardContent>
      <CardFooter className="justify-end gap-2">
        <Button variant="outline">Edit plan</Button>
        <Button>Run plan</Button>
      </CardFooter>
    </Card>
  )
}
