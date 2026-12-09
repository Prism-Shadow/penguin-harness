import { Badge } from "@prismshadow/penguin-kit"
import { Button } from "@prismshadow/penguin-kit"
import {
  Card,
  CardAction,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@prismshadow/penguin-kit"

export function CardImage() {
  return (
    <Card className="relative mx-auto w-full max-w-sm pt-0">
      <div className="absolute inset-0 z-30 aspect-video bg-black/35" />
      <img
        src="https://avatar.vercel.sh/shadcn1"
        alt="Preview of the checkout page"
        className="relative z-20 aspect-video w-full object-cover brightness-60 grayscale dark:brightness-40"
      />
      <CardHeader>
        <CardAction>
          <Badge variant="secondary">Preview</Badge>
        </CardAction>
        <CardTitle>Checkout redesign</CardTitle>
        <CardDescription>Deployed from session #412, 2 hours ago</CardDescription>
      </CardHeader>
      <CardFooter>
        <Button className="w-full">Open preview</Button>
      </CardFooter>
    </Card>
  )
}
