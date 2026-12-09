"use client"

import { Card, CardDescription, CardHeader, CardTitle } from "@prismshadow/penguin-kit"

export function DesignWritingRedundant() {
  return (
    <div className="grid w-full max-w-md gap-3 sm:grid-cols-2">
      <Card size="sm">
        <CardHeader>
          <CardTitle>Machines</CardTitle>
          <CardDescription>Where sessions run.</CardDescription>
        </CardHeader>
      </Card>
      <Card size="sm">
        <CardHeader>
          <CardTitle>Models</CardTitle>
          <CardDescription>The models your agents can use.</CardDescription>
        </CardHeader>
      </Card>
    </div>
  )
}
