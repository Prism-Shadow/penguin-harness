// Observers and listeners are called in the order they were made. A line decides by the width that
// its text publishes, so the texts' observer is made first, whichever of the two is needed first.
let watchTexts: () => void

export function textsAreWatchedBy(watch: () => void) {
  watchTexts = watch
}

export function measureTextsFirst() {
  watchTexts()
}
