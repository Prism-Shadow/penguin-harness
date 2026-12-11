import { buttonVariants } from "@prismshadow/penguin-kit"

export default function ButtonRender() {
  return (
    <a
      href="#"
      className={buttonVariants({ variant: "secondary", size: "sm" })}
    >
      Sign in
    </a>
  )
}
