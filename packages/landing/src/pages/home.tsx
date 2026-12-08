/**
 * Home: one live walkthrough, the one-sentence case, the Harness OS that schedules every app,
 * the self-evolution loop with its demo and the RSI algorithms every app evolves through, what
 * PenguinHarness is made of, what is already built around the agent, the cost comparison,
 * customer scenarios, the latest posts, how to install, and the close.
 */
import { Hero } from "../sections/hero";
import { SelfImprove } from "../sections/self-improve";
import { Cases } from "../sections/cases";
import { HarnessOs } from "../sections/harness-os";
import { RsiInterface } from "../sections/rsi-interface";
import { Pillars } from "../sections/pillars";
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
      <Cases />
      <HarnessOs />
      <SelfImprove />
      <RsiInterface />
      <Pillars />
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
