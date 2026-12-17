import {
  Citation,
  CitationContent,
  CitationDescription,
  CitationSource,
  CitationTitle,
  CitationTrigger,
} from "@prismshadow/penguin-kit"

export function CitationDemo() {
  return (
    <p className="max-w-md text-sm leading-6">
      Emperor penguins breed in the coldest months, and the males keep the egg warm on their feet
      for about two months<Citation index={1} href="https://en.wikipedia.org/wiki/Emperor_penguin">
        <CitationTrigger />
        <CitationContent>
          <CitationSource />
          <CitationTitle>Emperor penguin</CitationTitle>
          <CitationDescription>
            The male incubates the egg for around 65 to 75 days, balancing it on his feet under a
            fold of skin, and eats nothing in that time.
          </CitationDescription>
        </CitationContent>
      </Citation>
      {". Colonies huddle together"}<Citation index={2} href="https://www.antarctica.gov.au/about-antarctica/animals/penguins/">
        <CitationTrigger />
        <CitationContent>
          <CitationSource>Australian Antarctic Program</CitationSource>
          <CitationTitle>Penguins</CitationTitle>
        </CitationContent>
      </Citation>
      {" to save heat."}
    </p>
  )
}
