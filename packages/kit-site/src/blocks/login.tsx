import {
  Button,
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldSeparator,
  Input,
} from "@prismshadow/penguin-kit"

import type { BlockMeta } from "../site/blocks"

export const meta: BlockMeta = {
  description: {
    en: "A sign-in page with the form on one side and the product on the other",
    zh: "登录页：一侧是表单，一侧是产品",
  },
  category: "auth",
  featured: true,
  height: 680,
  replaces: "LobeHub dashboard: AuthLayout, AuthTools",
}

function GitHubMark() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden fill="currentColor">
      <path d="M12 .3a12 12 0 0 0-3.8 23.38c.6.12.83-.26.83-.57L9 21.07c-3.34.72-4.04-1.61-4.04-1.61-.55-1.39-1.34-1.76-1.34-1.76-1.08-.74.09-.73.09-.73 1.2.09 1.83 1.24 1.83 1.24 1.07 1.83 2.81 1.3 3.5 1 .1-.78.42-1.31.76-1.61-2.67-.3-5.47-1.33-5.47-5.93 0-1.31.47-2.38 1.24-3.22-.14-.3-.54-1.52.1-3.18 0 0 1-.32 3.3 1.23a11.5 11.5 0 0 1 6 0c2.28-1.55 3.29-1.23 3.29-1.23.64 1.66.24 2.88.12 3.18a4.65 4.65 0 0 1 1.23 3.22c0 4.61-2.8 5.63-5.48 5.92.42.36.81 1.1.81 2.22l-.01 3.29c0 .32.21.69.82.57A12 12 0 0 0 12 .3" />
    </svg>
  )
}

export default function LoginBlock() {
  return (
    <main className="grid min-h-svh md:grid-cols-2">
      <div className="flex flex-col gap-4 p-6 md:p-10">
        <a href="#" className="flex items-center gap-2 self-center font-medium md:self-start">
          <img src="/penguin-logo.svg" alt="" className="size-6 rounded-md" />
          PenguinHarness
        </a>
        <div className="flex flex-1 items-center justify-center">
          <form className="w-full max-w-xs" onSubmit={(e) => e.preventDefault()}>
            <FieldGroup>
              <div className="flex flex-col items-center gap-1 text-center">
                <h1 className="font-heading text-2xl font-semibold">Sign in to your workspace</h1>
                <p className="text-muted-foreground text-sm text-balance">
                  Enter your email to reach your sessions and machines.
                </p>
              </div>
              <Field>
                <FieldLabel htmlFor="login-email">Email</FieldLabel>
                <Input id="login-email" type="email" placeholder="you@example.com" required />
              </Field>
              <Field>
                <div className="flex items-center">
                  <FieldLabel htmlFor="login-password">Password</FieldLabel>
                  <a href="#" className="ml-auto text-sm underline-offset-4 hover:underline">
                    Forgot your password?
                  </a>
                </div>
                <Input id="login-password" type="password" required />
              </Field>
              <Field>
                <Button type="submit">Sign in</Button>
              </Field>
              <FieldSeparator>Or continue with</FieldSeparator>
              <Field>
                <Button variant="outline" type="button">
                  <GitHubMark />
                  Continue with GitHub
                </Button>
                <FieldDescription className="text-center">
                  No account yet?{" "}
                  <a href="#" className="underline underline-offset-4">
                    Create one
                  </a>
                </FieldDescription>
              </Field>
            </FieldGroup>
          </form>
        </div>
      </div>
      <aside className="bg-muted hidden flex-col justify-end p-10 md:flex">
        <div className="flex max-w-md flex-col gap-3">
          <p className="font-heading text-2xl font-semibold text-balance">
            See at a glance what your agents are doing, and step in when they need you.
          </p>
          <p className="text-muted-foreground text-sm">Sessions, approvals, machines and models in one place.</p>
        </div>
      </aside>
    </main>
  )
}
