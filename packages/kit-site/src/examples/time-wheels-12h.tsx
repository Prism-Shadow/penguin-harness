import { TimeWheels } from "@prismshadow/penguin-kit"

export default function TimeWheels12h() {
  return <TimeWheels defaultValue="09:45" hourCycle="h12" minuteStep={15} />
}
