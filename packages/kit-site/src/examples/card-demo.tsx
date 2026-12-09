import { Button } from "@prismshadow/penguin-kit"
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@prismshadow/penguin-kit"
import { Input } from "@prismshadow/penguin-kit"
import { Label } from "@prismshadow/penguin-kit"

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
                placeholder="10.0.4.12:7391"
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
