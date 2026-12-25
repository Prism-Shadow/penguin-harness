import {
  Badge,
  Button,
  Card,
  CardAction,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@prismshadow/penguin-kit"

export function CardImage() {
  return (
    <Card className="mx-auto w-full max-w-sm">
      <img
        src={`${import.meta.env.BASE_URL}images/ice-shelf.svg`}
        alt="Cover of the post on prompt caching"
        className="aspect-video w-full object-cover brightness-40 grayscale dark:brightness-25"
      />
      <CardHeader>
        <CardAction>
          <Badge variant="secondary">Preview</Badge>
        </CardAction>
        <CardTitle>Prompt caching blog post</CardTitle>
        <CardDescription>Built in docs, 3 hours ago</CardDescription>
      </CardHeader>
      <CardFooter>
        <Button className="w-full">Open preview</Button>
      </CardFooter>
    </Card>
  )
}
