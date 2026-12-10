import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Stat,
  StatDescription,
  StatGroup,
  StatLabel,
  StatValue,
} from "@prismshadow/penguin-kit"

import { sessionList, waitingSessions, week } from "../blocks/demo-data"

const failed = sessionList.filter((s) => s.status === "failed").length

export function StatCard() {
  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <CardTitle>This week</CardTitle>
      </CardHeader>
      <CardContent>
        <StatGroup>
          <Stat>
            <StatLabel>Sessions</StatLabel>
            <StatValue>{week.sessions}</StatValue>
            <StatDescription>{`${waitingSessions.length} waiting for you`}</StatDescription>
          </Stat>
          <Stat>
            <StatLabel>Failed runs</StatLabel>
            <StatValue className="text-destructive">{failed}</StatValue>
            <StatDescription>Bump Base UI to 1.6 failed yesterday</StatDescription>
          </Stat>
        </StatGroup>
      </CardContent>
    </Card>
  )
}
