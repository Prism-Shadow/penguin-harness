import { ShimmerText } from "@prismshadow/penguin-kit";

export function ShimmerDuration() {
  return (
    <div className="mx-auto grid w-full max-w-lg grid-flow-col grid-rows-2 gap-x-6 gap-y-3 text-center text-sm text-muted-foreground">
      <p className="shimmer">
        <ShimmerText>Generating response&hellip;</ShimmerText>
      </p>
      <p className="font-mono text-xs">shimmer</p>
      <p className="shimmer shimmer-duration-1000">
        <ShimmerText>Generating response&hellip;</ShimmerText>
      </p>
      <p className="font-mono text-xs">shimmer-duration-1000</p>
    </div>
  );
}
