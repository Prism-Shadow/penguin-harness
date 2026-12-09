"use client"

import * as React from "react"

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
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@prismshadow/penguin-kit"

const spacingOptions = [
  {
    className: "[--card-spacing:--spacing(4)]",
    label: "16px",
    value: "4",
  },
  {
    className: "[--card-spacing:--spacing(5)]",
    label: "20px",
    value: "5",
  },
  {
    className: "[--card-spacing:--spacing(6)]",
    label: "24px",
    value: "6",
  },
  {
    className: "[--card-spacing:--spacing(8)]",
    label: "32px",
    value: "8",
  },
]

export function CardSpacing() {
  const [spacing, setSpacing] = React.useState("4")
  const selectedSpacing = spacingOptions.find(
    (option) => option.value === spacing
  )

  return (
    <div className="mx-auto grid w-full max-w-sm gap-4">
      <ToggleGroup
        value={[spacing]}
        onValueChange={(value) => {
          if (value[0]) {
            setSpacing(value[0])
          }
        }}
        variant="outline"
        size="sm"
        className="justify-center"
      >
        {spacingOptions.map((option) => (
          <ToggleGroupItem key={option.value} value={option.value}>
            {option.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <Card className={selectedSpacing?.className}>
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
                <Label htmlFor="machine-name-spacing">Machine name</Label>
                <Input id="machine-name-spacing" placeholder="build-box-03" required />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="machine-address-spacing">Address</Label>
                <Input
                  id="machine-address-spacing"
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
    </div>
  )
}
