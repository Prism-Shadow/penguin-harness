"use client"

import { Badge, Card, CardAction, CardDescription, CardHeader, CardTitle } from "@prismshadow/penguin-kit"

export function DesignWritingUseful() {
  return (
    <div className="grid w-full max-w-md gap-3 sm:grid-cols-2">
      <Card size="sm">
        <CardHeader>
          <CardTitle>Machines</CardTitle>
          <CardDescription>2 offline</CardDescription>
        </CardHeader>
      </Card>
      <Card size="sm">
        <CardHeader>
          <CardTitle>Models</CardTitle>
          <CardAction>
            <Badge variant="secondary">4</Badge>
          </CardAction>
        </CardHeader>
      </Card>
    </div>
  )
}
