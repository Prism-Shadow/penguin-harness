/** User voices: public posts about PenguinHarness as their authors wrote them (posts.ts). */
import type { CSSProperties } from "react";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import { S } from "../../lib/strings";
import { formatPostDate } from "../../lib/blog";
import { Card } from "../../components/card";
import { ExternalLink } from "../../components/external-link";
import { ArrowUpRightIcon } from "../../components/icons";
import { ListingBadges } from "../../components/listing-badges";
import { Section } from "../../components/section";
import { Slider } from "../../components/slider/slider";
import { VOICES } from "./posts";
import type { Voice } from "./posts";

function VoiceCard({ voice }: { voice: Voice }) {
  const T = S.voices;
  const { locale } = useSiteLocale();
  const translation = locale === voice.lang ? undefined : voice.translation?.[locale];
  return (
    <Card className="flex flex-col p-5">
      <p className="flex items-center gap-3">
        {voice.portrait && (
          <img src={voice.portrait} alt="" loading="lazy" className="h-10 w-10 rounded-full" />
        )}
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold">{voice.author}</span>
          {voice.handle && <span className="look-note block truncate">{voice.handle}</span>}
        </span>
      </p>
      <blockquote
        lang={voice.lang}
        cite={voice.url}
        className="mt-4 text-base leading-7 whitespace-pre-line"
      >
        {voice.text}
      </blockquote>
      {translation && (
        <p className="look-note mt-3">
          {T.translated}
          {translation}
        </p>
      )}
      <p className="look-note mt-auto flex items-center justify-between pt-5">
        <time dateTime={voice.date}>{formatPostDate(voice.date, locale)}</time>
        <ExternalLink
          href={voice.url}
          className="inline-flex min-h-11 items-center gap-1 hover:text-(--look-accent)"
        >
          {T.original}
          <ArrowUpRightIcon className="h-3.5 w-3.5" />
        </ExternalLink>
      </p>
    </Card>
  );
}

export function Voices({ voices = VOICES }: { voices?: readonly Voice[] }) {
  const T = S.voices;
  if (voices.length === 0) return null;
  return (
    <Section id="voices" title={T.title} lead={T.lead}>
      <ListingBadges className="mb-8 max-w-[360px]" />
      <Slider label={T.title} style={{ "--slider-card": "min(86vw, 22rem)" } as CSSProperties}>
        {voices.map((voice) => (
          <VoiceCard key={voice.url} voice={voice} />
        ))}
      </Slider>
    </Section>
  );
}
