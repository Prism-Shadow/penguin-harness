import { Link } from "react-router"
import { buttonVariants } from "@prismshadow/penguin-kit"

import { HomeCards } from "../cards"
import { PageHero } from "../site/page-hero"
import { usePrefs } from "../site/prefs"
import { strings } from "../site/strings"

export function HomePage() {
  const { lang } = usePrefs()
  const t = strings[lang]
  return (
    <div className="flex flex-1 flex-col">
      <PageHero
        title={t.heroTitle}
        actions={
          <>
            <Link to="/docs" className={buttonVariants({ size: "lg" })}>
              {t.heroPrimary}
            </Link>
            <Link to="/docs/components" className={buttonVariants({ variant: "secondary", size: "lg" })}>
              {t.heroSecondary}
            </Link>
          </>
        }
      />
      {/* Full width with a 24px gutter. The wall stops at 52rem and fades out at its foot, as
          ui.shadcn.com's does (on a phone that shows the first few cards of the one column). */}
      <section className="max-h-[52rem] w-full overflow-hidden px-6 [mask-image:linear-gradient(to_bottom,black_75%,transparent)]">
        <HomeCards />
      </section>
    </div>
  )
}
