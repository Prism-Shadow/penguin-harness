/** The words of the plate reader. */
export const T = {
  kinds: { day: "Day", night: "Night", rain: "Rain", dirt: "Dirt" },
  wall: "Synthetic test pictures",
  picture: (kind: string, text: string) =>
    `Synthetic picture: parking lot, ${kind.toLowerCase()}, plate ${text}`,
  own: "Plate",
  ownHint: "7 letters or numbers",
  next: "Next car",
  version: "Model version",
  versions: ["Trained by day only", "Adds night, rain and dirt"],
  right: "All correct",
  wrong: (n: number) => `${n} wrong`,
  reading: "Reading",
  broken: "The model did not load",
  took: (ms: number) => `${ms} ms on this device`,
  accuracy: "Plates read in full",
  tested: (n: number) => `${n.toLocaleString("en")} synthetic pictures it never saw`,
  curve: "Training",
  pictures: (n: number) => (n ? `${n / 1000}k synthetic pictures` : "0"),
  weights: "Model size",
  size: (from: number, to: number) => [`FP32 ${from} KB`, `INT8 ${to} KB`],
};
