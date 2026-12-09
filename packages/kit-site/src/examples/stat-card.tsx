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

export function StatCard() {
  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <CardTitle>This week</CardTitle>
      </CardHeader>
      <CardContent>
        <StatGroup>
          <Stat>
            <StatLabel>Approvals</StatLabel>
            <StatValue>36</StatValue>
            <StatDescription>3 waiting</StatDescription>
          </Stat>
          <Stat>
            <StatLabel>Failed runs</StatLabel>
            <StatValue className="text-destructive">4</StatValue>
            <StatDescription>Up from 1</StatDescription>
          </Stat>
        </StatGroup>
      </CardContent>
    </Card>
  )
}
