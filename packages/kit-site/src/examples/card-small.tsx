
import { Button } from "@prismshadow/penguin-kit"
import {
  Card,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@prismshadow/penguin-kit"

import { machines, sessionClock, sessions } from "../blocks/demo-data"

export function CardSmall() {
  const featureName = "Nightly dependency audit"
  const audit = sessions.dependencyAudit

  return (
    <Card size="sm" className="mx-auto w-full max-w-xs">
      <CardHeader>
        <CardTitle>{featureName}</CardTitle>
        <CardDescription>{`Every night at ${sessionClock(audit, "en")} on ${machines.buildBox.name}`}</CardDescription>
      </CardHeader>
      <CardFooter className="flex-col gap-2">
        <Button size="sm" className="w-full">
          Edit schedule
        </Button>
      </CardFooter>
    </Card>
  )
}
