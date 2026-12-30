/** Where the kit's source is. The repository's main branch has no kit yet: once it has, `BRANCH` is "main". */
export const REPOSITORY = "https://github.com/mizorewww/penguin-harness"
export const BRANCH = "ui-rewrite"

/** Where one gets PenguinHarness, whose component library this is. */
export const DOWNLOAD = "https://penguin.ooo/download"

export const KIT_SOURCE = `${REPOSITORY}/tree/${BRANCH}/packages/kit`

/** What the texts of the site leave open: the site's own address and the repository's. */
export const fillIn = (text: string, origin: string) =>
  text.replaceAll("{{origin}}", origin).replaceAll("{{clone}}", `git clone -b ${BRANCH} ${REPOSITORY}.git`)
