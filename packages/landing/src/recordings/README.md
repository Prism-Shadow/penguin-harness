# Recorded runs

One file per case and language, `<case>.<lang>.json`, played by the home page (`src/sections/evolution-cases.tsx`). They come from real runs through `scripts/record-evolution.ts` and are never edited by hand. A run that did not improve belongs here as much as one that did; a run whose final answer was not checked does not. A refund bot has no single right answer: its first finished run is shown, with the number of check conversations the delivered bot passed (`--acceptance`). The conversations stay out of this repository.
