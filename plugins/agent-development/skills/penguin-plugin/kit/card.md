# Card

Groups one subject: a header, content and actions.

Import from `@prismshadow/penguin-kit`: `Card`, `CardHeader`, `CardFooter`, `CardTitle`, `CardAction`, `CardDescription`, `CardContent`.

## Props

- **Card** `size?: "default" | "sm"`, `variant?: "default" | "floating"`, `interactive?: boolean`, `flush?: boolean`

## Usage

```tsx
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@prismshadow/penguin-kit"
```

```tsx
<Card>
  <CardHeader>
    <CardTitle>Card Title</CardTitle>
    <CardDescription>Card Description</CardDescription>
    <CardAction>Card Action</CardAction>
  </CardHeader>
  <CardContent>
    <p>Card Content</p>
  </CardContent>
  <CardFooter>
    <p>Card Footer</p>
  </CardFooter>
</Card>
```

## Composition

Use the following composition to build a `Card`:

```text
Card
├── CardHeader
│   ├── CardTitle
│   ├── CardDescription
│   └── CardAction
├── CardContent
└── CardFooter
```

## Flush

Use `flush` for a list or a table that reaches the card’s edges. This differs from shadcn/ui: the card keeps no room around it and cuts it at its own corner, so what lies inside needs no corner of its own. A `CardHeader` keeps its room and gets a line under it.

```tsx
<Card flush>…</Card>
```

## A whole example

```tsx
import {
  Button,
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Input,
  Label,
} from "@prismshadow/penguin-kit"

export default function CardDemo() {
  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle>Connect a machine</CardTitle>
        <CardDescription>Agents run commands on it after you approve them.</CardDescription>
        <CardAction>
          <Button variant="link">View guide</Button>
        </CardAction>
      </CardHeader>
      <CardContent>
        <form>
          <div className="flex flex-col gap-6">
            <div className="grid gap-2">
              <Label htmlFor="machine-name">Machine name</Label>
              <Input id="machine-name" placeholder="build-box-03" required />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="machine-address">Address</Label>
              <Input
                id="machine-address"
                className="font-mono"
                placeholder="10.0.4.12"
                required
              />
            </div>
          </div>
        </form>
      </CardContent>
      <CardFooter className="flex-col gap-2">
        <Button type="submit" className="w-full">
          Connect
        </Button>
        <Button variant="outline" className="w-full">
          Cancel
        </Button>
      </CardFooter>
    </Card>
  )
}
```
