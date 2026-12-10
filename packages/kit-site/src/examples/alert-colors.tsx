import { AlertTriangleIcon } from "lucide-react"

import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@prismshadow/penguin-kit"

import { usd, weeklyBudget, weeklyBudgetPercent } from "../blocks/demo-data"

export default function AlertColors() {
  return (
    <Alert variant="warning" className="max-w-md">
      <AlertTriangleIcon />
      <AlertTitle>{`Budget ${weeklyBudgetPercent}% used`}</AlertTitle>
      <AlertDescription>
        {`${usd(weeklyBudget.spent)} of $${weeklyBudget.limit} this week. Sessions stop at the limit.`}
      </AlertDescription>
    </Alert>
  )
}
