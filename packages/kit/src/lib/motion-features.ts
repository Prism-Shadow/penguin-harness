// The `motion` features MotionList needs, in a module of their own so a bundler splits them into a
// chunk that loads after the first render (LazyMotion's async `features`).
import { domLayout } from "motion/react"

export default domLayout
