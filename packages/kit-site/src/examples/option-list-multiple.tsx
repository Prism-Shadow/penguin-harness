import {
  Button,
  Card,
  CardFooter,
  CardHeader,
  CardTitle,
  OptionList,
  OptionListDescription,
  OptionListItem,
  OptionListTitle,
} from "@prismshadow/penguin-kit"

export function OptionListMultiple() {
  return (
    <Card size="sm" className="w-full max-w-md">
      <CardHeader>
        <CardTitle id="clean-question">Which folders should be cleaned?</CardTitle>
      </CardHeader>
      <OptionList multiple aria-labelledby="clean-question" defaultValue={["cache"]}>
        <OptionListItem value="cache">
          <OptionListTitle>Build cache</OptionListTitle>
          <OptionListDescription>1.2 GB, made again by the next build.</OptionListDescription>
        </OptionListItem>
        <OptionListItem value="logs">
          <OptionListTitle>Old logs</OptionListTitle>
          <OptionListDescription>340 MB, the oldest from March.</OptionListDescription>
        </OptionListItem>
      </OptionList>
      <CardFooter>
        <Button size="sm">Use these</Button>
      </CardFooter>
    </Card>
  )
}
