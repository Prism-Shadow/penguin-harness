/**
 * Home: one live walkthrough, then what the headline's RSI is (the five steps of an RSI Loop) and
 * the modes a conversation can turn on, then the three questions a visitor brings — many Agent apps
 * on one computer (the Harness OS), an Agent that isn't good enough (the RSI algorithms, and
 * recorded runs of one), an Agent app of your own (one-sentence apps that hot-reload) — then how a
 * round of self-evolution runs, what PenguinHarness is made of, why it is open, what is already
 * built around the agent, the cost comparison, customer scenarios, the latest posts, how to
 * install, and the close.
 */
import { Hero } from "../sections/hero";
import { SelfImprove } from "../sections/self-improve";
import { Cases } from "../sections/cases";
import { Modes } from "../sections/modes";
import { HarnessOs } from "../sections/harness-os";
import { RsiLoop } from "../sections/rsi-loop";
import { RsiInterface } from "../sections/rsi-interface";
import { EvolutionCases } from "../sections/evolution-cases";
import { Pillars } from "../sections/pillars";
import { Open } from "../sections/open";
import { Compare } from "../sections/compare";
import { Benchmark } from "../sections/benchmark";
import { Scenarios } from "../sections/scenarios";
import { Updates } from "../sections/updates";
import { Quickstart } from "../sections/quickstart";
import { Cta } from "../sections/cta";
import { Community } from "../sections/community";
import { SiteScrollTop } from "@prismshadow/penguin-ui/site";
import { S } from "../lib/strings";

export function HomePage() {
  return (
    <>
      <Hero />
      <RsiLoop />
      <Modes />
      <HarnessOs />
      <RsiInterface />
      <EvolutionCases />
      <Cases />
      <SelfImprove />
      <Pillars />
      <Open />
      <Compare />
      <Benchmark />
      <Scenarios />
      <Updates />
      <Quickstart />
      <Cta />
      <Community />
      <SiteScrollTop label={S.backToTop} targetId="home-top" />
    </>
  );
}
