/**
 * Home: one live walkthrough and the App Center that builds a self-evolving Harness OS, then the
 * promotional film's story one beat per section — why it has to be an operating system, the
 * scheduler, apps wired into workflows and sharing memory, Vibe Coding and the personal OS it
 * builds, Vibe Finetuning, Harnesses evolving together, the classic-OS architecture, what is
 * already built, the app market — then the evidence (benchmarks, customer scenarios), the latest
 * posts, how to install, the film's end card and the community.
 */
import { Hero } from "../sections/hero";
import { Cases } from "../sections/cases";
import { HarnessOs } from "../sections/harness-os";
import { Scheduler } from "../sections/scheduler";
import { Workflows } from "../sections/workflows";
import { SharedMemory } from "../sections/shared-memory";
import { VibeCoding } from "../sections/vibe-coding";
import { PersonalOs } from "../sections/personal-os";
import { SelfImprove } from "../sections/self-improve";
import { RsiInterface } from "../sections/rsi-interface";
import { Architecture } from "../sections/architecture";
import { Compare } from "../sections/compare";
import { Market } from "../sections/market";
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
      <Scheduler />
      <Workflows />
      <SharedMemory />
      <VibeCoding />
      <PersonalOs />
      <SelfImprove />
      <RsiInterface />
      <Architecture />
      <Compare />
      <Market />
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
