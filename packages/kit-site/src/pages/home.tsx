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
        lead={t.heroLead}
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
      {/* Full width with a 24px gutter. The wall stops at 80rem and fades out over its last 18%, as
          ui.shadcn.com's does: the fade lands below the first rows, never across a card's footer
          buttons (a half-faded Allow once reads disabled). On a phone that is the first few cards
          of the one column. */}
      <section className="max-h-[80rem] w-full overflow-hidden px-6 [mask-image:linear-gradient(to_bottom,black_82%,transparent)]">
        <HomeCards />
      </section>
    </div>
  )
}
